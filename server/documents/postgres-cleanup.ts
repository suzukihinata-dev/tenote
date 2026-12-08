type Row = Record<string, unknown>;
type Query = (sql: string, parameters: string[]) => PromiseLike<Row[]>;
export interface CleanupCounts { documents: number; sessions: number; limits: number }

/** 720時間を過ぎた削除済み文書と、期限切れ認証補助データを原子的に削除する。 */
export function createPostgresCleanup(query: Query) {
  return {
    async run(): Promise<CleanupCounts> {
      const rows = await query(`WITH expired_documents AS (
          DELETE FROM tenote_documents WHERE deleted_at IS NOT NULL AND deleted_at <= clock_timestamp() - interval '720 hours' RETURNING 1
        ), expired_sessions AS (
          DELETE FROM tenote_sessions WHERE expires_at_ms <= floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint RETURNING 1
        ), expired_limits AS (
          DELETE FROM tenote_auth_limits WHERE expires_at <= clock_timestamp() RETURNING 1
        )
        SELECT (SELECT count(*) FROM expired_documents)::text AS documents,
          (SELECT count(*) FROM expired_sessions)::text AS sessions,
          (SELECT count(*) FROM expired_limits)::text AS limits`, []);
      const row = rows[0];
      if (rows.length !== 1 || !row || ![row.documents, row.sessions, row.limits].every(value => typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value) && Number.isSafeInteger(Number(value)))) {
        throw new Error("削除結果が不正です");
      }
      return { documents: Number(row.documents), sessions: Number(row.sessions), limits: Number(row.limits) };
    },
  };
}
