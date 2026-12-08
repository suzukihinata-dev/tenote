import type { TenoteDocument } from "../../src/contracts/document.ts";
import { isDocument } from "../../src/core/validate-document.ts";
import { cloneDocument } from "../../src/core/clone-document.ts";

type Row = Record<string, unknown>;
export type DocumentQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;
export interface VersionedDocument { document: TenoteDocument; version: string }

// A version is returned as text so that PostgreSQL bigint values never lose precision in JavaScript.
const maxVersion = 9223372036854775807n;
function versionValid(value: unknown, increment: boolean): value is string {
  return typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) &&
    BigInt(value) <= maxVersion - (increment ? 1n : 0n);
}
function identifierValid(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && !value.includes("\0");
}
const fields = `id, title, text_body, spans, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at, version::text AS version`;
function readRow(row: Row, expectedId?: string): VersionedDocument {
  const document = { id: row.id, title: row.title, text: row.text_body, spans: row.spans, updatedAt: row.updated_at };
  if (!isDocument(document) || (expectedId !== undefined && document.id !== expectedId) || !versionValid(row.version, false)) {
    throw new Error("保存された文書が不正です");
  }
  return { document: cloneDocument(document), version: row.version };
}
function one(rows: Row[], id: string, expectedVersion?: string): VersionedDocument | null {
  if (rows.length === 0) return null;
  if (rows.length !== 1) throw new Error("文書の保存結果が不正です");
  const result = readRow(rows[0], id);
  if (expectedVersion !== undefined && result.version !== expectedVersion) throw new Error("文書の版が不正です");
  return result;
}

/**
 * PostgreSQL 用のサーバー側部品。初期版の本番スキーマは 2026-12-08 に適用済み。ownerId は検証済みセッションから渡す。
 * null は不存在、権限不一致、削除済み、または競合を表す。
 * DB や認証 HTTP への接続、削除済み一覧、保持期限の運用は他の部品が担当する。
 */
export function createPostgresDocumentRepository(query: DocumentQuery) {
  return {
    async list(ownerId: string): Promise<VersionedDocument[]> {
      if (!identifierValid(ownerId)) throw new Error("所有者が不正です");
      const rows = await query(`SELECT ${fields} FROM tenote_documents WHERE owner_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC, id`, [ownerId]);
      return rows.map(row => readRow(row));
    },
    async get(ownerId: string, id: string): Promise<VersionedDocument | null> {
      if (!identifierValid(ownerId) || !identifierValid(id)) return null;
      return one(await query(`SELECT ${fields} FROM tenote_documents WHERE owner_id = $1 AND id = $2 AND deleted_at IS NULL`, [ownerId, id]), id);
    },
    async create(ownerId: string, document: TenoteDocument): Promise<VersionedDocument | null> {
      if (!identifierValid(ownerId) || !isDocument(document) || !identifierValid(document.id)) return null;
      const snapshot = cloneDocument(document);
      return one(await query(`INSERT INTO tenote_documents (owner_id, id, title, text_body, spans, updated_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz) ON CONFLICT (id) DO NOTHING RETURNING ${fields}`,
        [ownerId, snapshot.id, snapshot.title, snapshot.text, JSON.stringify(snapshot.spans), snapshot.updatedAt]), snapshot.id, "0");
    },
    async update(ownerId: string, document: TenoteDocument, expectedVersion: string): Promise<VersionedDocument | null> {
      if (!identifierValid(ownerId) || !isDocument(document) || !identifierValid(document.id) || !versionValid(expectedVersion, true)) return null;
      const snapshot = cloneDocument(document);
      return one(await query(`UPDATE tenote_documents SET title = $3, text_body = $4, spans = $5::jsonb, updated_at = $6::timestamptz, version = version + 1 WHERE owner_id = $1 AND id = $2 AND version = $7::bigint AND deleted_at IS NULL RETURNING ${fields}`,
        [ownerId, snapshot.id, snapshot.title, snapshot.text, JSON.stringify(snapshot.spans), snapshot.updatedAt, expectedVersion]), snapshot.id, String(BigInt(expectedVersion) + 1n));
    },
  };
}
