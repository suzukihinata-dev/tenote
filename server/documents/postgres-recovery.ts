/**
 * 削除・復旧用の PostgreSQL 部品。結果は成功時の版番号か null。本番スキーマは 2026-12-08 に適用済み。
 * ownerId はサーバーで検証済みの主体から取得し、リクエストの値を直接信用しない。
 * 保存側を含む全ての更新が同一の version による競合制御を守る必要がある。
 */
import type { DeletedDocument } from "../../src/contracts/recovery.ts";
type Row = Record<string, unknown>;
export type RecoveryQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;

const maxPreviousVersion = 9223372036854775806n;
function validArguments(ownerId: string, documentId: string, version: string): boolean {
  return Boolean(ownerId && documentId && /^(0|[1-9]\d{0,18})$/.test(version) && BigInt(version) <= maxPreviousVersion);
}

function resultVersion(rows: Row[], previousVersion: string): string | null {
  if (rows.length === 0) return null;
  if (rows.length !== 1 || typeof rows[0].version !== "string" || !/^[1-9]\d{0,18}$/.test(rows[0].version) ||
      BigInt(rows[0].version) !== BigInt(previousVersion) + 1n) {
    throw new Error("文書の保存結果が不正です");
  }
  return rows[0].version;
}

export function createPostgresRecoveryRepository(query: RecoveryQuery): {
  listDeleted(ownerId: string): Promise<DeletedDocument[]>;
  markDeleted(ownerId: string, documentId: string, expectedVersion: string): Promise<string | null>;
  restore(ownerId: string, documentId: string, expectedVersion: string): Promise<string | null>;
} {
  return {
    async listDeleted(ownerId) {
      if (typeof ownerId !== "string" || !ownerId || ownerId.length > 256 || ownerId.includes("\0")) throw new Error("所有者が不正です");
      const rows = await query(
        `SELECT id, title, version::text AS version, to_char(deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS deleted_at, to_char((deleted_at + interval '720 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at FROM tenote_documents WHERE owner_id = $1 AND deleted_at IS NOT NULL AND clock_timestamp() >= deleted_at AND clock_timestamp() < deleted_at + interval '720 hours' ORDER BY deleted_at DESC, id`,
        [ownerId],
      );
      return rows.map(row => {
        if (typeof row.id !== "string" || !row.id || typeof row.title !== "string" || typeof row.version !== "string" ||
            !/^(0|[1-9]\d{0,18})$/.test(row.version) || BigInt(row.version) > 9223372036854775807n ||
            typeof row.deleted_at !== "string" || typeof row.expires_at !== "string" ||
            !Number.isFinite(Date.parse(row.deleted_at)) || !Number.isFinite(Date.parse(row.expires_at))) throw new Error("削除文書の情報が不正です");
        return { id: row.id, title: row.title, deletedAt: row.deleted_at, expiresAt: row.expires_at, version: row.version };
      });
    },
    async markDeleted(ownerId, documentId, expectedVersion) {
      if (!validArguments(ownerId, documentId, expectedVersion)) return null;
      const rows = await query(
        "UPDATE tenote_documents SET deleted_at = clock_timestamp(), version = version + 1 WHERE owner_id = $1 AND id = $2 AND version = $3::bigint AND deleted_at IS NULL RETURNING version::text AS version",
        [ownerId, documentId, expectedVersion],
      );
      return resultVersion(rows, expectedVersion);
    },
    async restore(ownerId, documentId, expectedVersion) {
      if (!validArguments(ownerId, documentId, expectedVersion)) return null;
      const rows = await query(
        "WITH locked AS MATERIALIZED (SELECT id, deleted_at FROM tenote_documents WHERE owner_id = $1 AND id = $2 AND version = $3::bigint FOR UPDATE), eligible AS MATERIALIZED (SELECT id FROM locked WHERE deleted_at IS NOT NULL AND clock_timestamp() >= deleted_at AND clock_timestamp() < deleted_at + interval '720 hours') UPDATE tenote_documents AS d SET deleted_at = NULL, version = d.version + 1 FROM eligible AS e WHERE d.id = e.id AND d.owner_id = $1 AND d.version = $3::bigint RETURNING d.version::text AS version",
        [ownerId, documentId, expectedVersion],
      );
      return resultVersion(rows, expectedVersion);
    },
  };
}
