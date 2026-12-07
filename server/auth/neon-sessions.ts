import { neon } from "@neondatabase/serverless";
import type { SessionRecord, SessionRepository } from "./sessions.ts";

type Row = Record<string, unknown>;
export type SessionQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;

/**
 * SQL はパラメータ化し、期限の最終判定はサーバー側 session service が行う。
 * 保存先との通信や認可・Cookie・CSRF・レート制限はこの部品の責務外。
 */
export function createPostgresSessionRepository(query: SessionQuery): SessionRepository {
  return {
    async create(record): Promise<void> {
      const rows = await query(
        "INSERT INTO tenote_sessions (token_hash, user_id, expires_at_ms) VALUES ($1, $2, $3) RETURNING token_hash",
        [record.tokenHash, record.userId, String(record.expiresAt)],
      );
      if (rows.length !== 1 || rows[0].token_hash !== record.tokenHash) {
        throw new Error("セッションの保存結果が不正です");
      }
    },
    async findByTokenHash(tokenHash): Promise<SessionRecord | null> {
      const rows = await query(
        "SELECT token_hash, user_id, expires_at_ms FROM tenote_sessions WHERE token_hash = $1 LIMIT 1",
        [tokenHash],
      );
      if (rows.length === 0) return null;
      const row = rows[0];
      // PostgreSQL bigint はドライバーにより文字列で返ることがある。
      const raw = row.expires_at_ms;
      const validRaw = (typeof raw === "string" && /^(0|[1-9][0-9]*)$/.test(raw)) ||
        (typeof raw === "number" && Number.isSafeInteger(raw));
      const expiresAt = validRaw ? Number(raw) : NaN;
      if (rows.length !== 1 || row.token_hash !== tokenHash || typeof row.user_id !== "string" ||
          row.user_id.length === 0 || !Number.isSafeInteger(expiresAt) || expiresAt < 0) {
        throw new Error("保存されたセッションが不正です");
      }
      return { tokenHash, userId: row.user_id, expiresAt };
    },
    async deleteByTokenHash(tokenHash): Promise<void> {
      await query("DELETE FROM tenote_sessions WHERE token_hash = $1", [tokenHash]);
    },
  };
}

/** 接続文字列はサーバー側のみで使用し、返却値やログに含めない。 */
export function createNeonSessionRepository(connectionString: string): SessionRepository {
  const sql = neon(connectionString);
  return createPostgresSessionRepository((text, parameters) => sql.query(text, parameters));
}
