import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import type { CredentialRecord, CredentialRepository } from "./credentials.ts";

type Row = Record<string, unknown>;
export type CredentialQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;

/**
 * パラメータ付き SQL のみを実行する認証情報リポジトリの試作。
 * 一意性は DB の username 制約に依存する。セッションや認可は扱わない。
 */
export function createPostgresCredentialRepository(query: CredentialQuery): CredentialRepository {
  return {
    async findByUsername(username): Promise<CredentialRecord | null> {
      const rows = await query(
        "SELECT id, username, password_hash FROM tenote_credentials WHERE username = $1 LIMIT 1",
        [username],
      );
      if (rows.length === 0) return null;
      const row = rows[0];
      if (rows.length !== 1 || typeof row.id !== "string" || typeof row.username !== "string" ||
          typeof row.password_hash !== "string" || row.username !== username) {
        throw new Error("認証情報の保存形式が不正です");
      }
      return { id: row.id, username: row.username, passwordHash: row.password_hash };
    },
    async create(username, passwordHash): Promise<{ id: string } | null> {
      const id = randomUUID();
      const rows = await query(
        "INSERT INTO tenote_credentials (id, username, password_hash) VALUES ($1, $2, $3) ON CONFLICT (username) DO NOTHING RETURNING id",
        [id, username, passwordHash],
      );
      if (rows.length === 0) return null;
      if (rows.length !== 1 || rows[0].id !== id) throw new Error("認証情報の保存結果が不正です");
      return { id };
    },
  };
}

/** 接続文字列はサーバー側のみで扱い、クライアントへ出力しない。 */
export function createNeonCredentialRepository(connectionString: string): CredentialRepository {
  const sql = neon(connectionString);
  return createPostgresCredentialRepository((text, parameters) => sql.query(text, parameters));
}
