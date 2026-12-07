/**
 * 未適用の候補スキーマを前提とする試作。結果は成功時の版番号か null。
 * ownerId はサーバーで検証済みの主体から取得し、リクエストの値を直接信用しない。
 * 保存側を含む全ての更新が同一の version による競合制御を守る必要がある。
 */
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
  markDeleted(ownerId: string, documentId: string, expectedVersion: string): Promise<string | null>;
  restore(ownerId: string, documentId: string, expectedVersion: string): Promise<string | null>;
} {
  return {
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
