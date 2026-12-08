import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ShareMode, SharedDocument } from "../../src/core/shared-document.ts";
import { isDocument } from "../../src/core/validate-document.ts";

type Row = Record<string, unknown>;
export type ShareQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;
export interface ShareSummary { id: string; mode: ShareMode; createdAt: string; revoked: boolean }
function validId(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 256 && !value.includes("\0"); }
function validShareId(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value); }
function hash(token: string): string { return createHash("sha256").update(token, "utf8").digest("hex"); }
function summary(row: Row): ShareSummary {
  if (!validShareId(row.id) || (row.mode !== "snapshot" && row.mode !== "latest") || typeof row.created_at !== "string" ||
      !Number.isFinite(Date.parse(row.created_at)) || typeof row.revoked !== "boolean") throw new Error("共有情報が不正です");
  return { id: row.id, mode: row.mode, createdAt: row.created_at, revoked: row.revoked };
}
function content(value: unknown): SharedDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("共有文書が不正です");
  const item = value as Record<string, unknown>;
  const document = { id: "shared", title: item.title, text: item.text, spans: item.spans, updatedAt: "2026-01-01T00:00:00.000Z" };
  if (!isDocument(document)) throw new Error("共有文書が不正です");
  return { title: document.title, text: document.text, spans: document.spans.map(span => ({ ...span })) };
}
const metadata = `id::text AS id, mode, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at, (revoked_at IS NOT NULL) AS revoked`;

/** 共有用の PostgreSQL 部品。本番スキーマは 2026-12-08 に適用済み。ownerId は認証済みセッションから取得する。 */
export function createPostgresShareRepository(query: ShareQuery) {
  return {
    async create(ownerId: string, documentId: string, mode: ShareMode): Promise<{ token: string; share: ShareSummary } | null> {
      if (!validId(ownerId) || !validId(documentId) || (mode !== "snapshot" && mode !== "latest")) return null;
      const id = randomUUID();
      const token = randomBytes(32).toString("base64url");
      const rows = await query(`INSERT INTO tenote_shares (id, owner_id, document_id, token_hash, mode, snapshot) SELECT $1::uuid, d.owner_id, d.id, $2, $3, CASE WHEN $3 = 'snapshot' THEN jsonb_build_object('title', d.title, 'text', d.text_body, 'spans', d.spans) ELSE NULL END FROM tenote_documents d WHERE d.owner_id = $4 AND d.id = $5 AND d.deleted_at IS NULL RETURNING ${metadata}`, [id, hash(token), mode, ownerId, documentId]);
      if (rows.length === 0) return null;
      if (rows.length !== 1) throw new Error("共有の作成結果が不正です");
      const share = summary(rows[0]);
      if (share.id !== id || share.mode !== mode || share.revoked) throw new Error("共有の作成結果が不正です");
      return { token, share };
    },
    async list(ownerId: string, documentId: string): Promise<ShareSummary[]> {
      if (!validId(ownerId) || !validId(documentId)) return [];
      return (await query(`SELECT ${metadata} FROM tenote_shares WHERE owner_id = $1 AND document_id = $2 ORDER BY created_at DESC, id`, [ownerId, documentId])).map(summary);
    },
    async revoke(ownerId: string, shareId: string): Promise<boolean> {
      if (!validId(ownerId) || !validShareId(shareId)) return false;
      const rows = await query("UPDATE tenote_shares SET revoked_at = clock_timestamp() WHERE owner_id = $1 AND id = $2::uuid AND revoked_at IS NULL RETURNING id::text AS id", [ownerId, shareId]);
      if (!rows.length) return false;
      if (rows.length !== 1 || rows[0].id !== shareId) throw new Error("共有の停止結果が不正です");
      return true;
    },
    async resolve(token: string): Promise<SharedDocument | null> {
      if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, "base64url").toString("base64url") !== token) return null;
      const rows = await query(`SELECT CASE WHEN s.mode = 'snapshot' THEN s.snapshot ELSE jsonb_build_object('title', d.title, 'text', d.text_body, 'spans', d.spans) END AS content FROM tenote_shares s JOIN tenote_documents d ON d.id = s.document_id AND d.owner_id = s.owner_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND d.deleted_at IS NULL`, [hash(token)]);
      if (!rows.length) return null;
      if (rows.length !== 1) throw new Error("共有文書が不正です");
      return content(rows[0].content);
    },
  };
}
