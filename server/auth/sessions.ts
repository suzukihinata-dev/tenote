import { createHash, randomBytes } from "node:crypto";

/** サーバー側に保存するのはトークンのハッシュであり、生のトークンではない。 */
export interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

/** 保存先はハッシュに一意制約を設け、参照・無効化を共有する必要がある。 */
export interface SessionRepository {
  create(record: SessionRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
}

function tokenHash(token: unknown): string | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length !== 32 || bytes.toString("base64url") !== token) return null;
  return createHash("sha256").update(bytes).digest("hex");
}

function serverNow(clock: () => number): number {
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("サーバー時刻が不正です");
  return now;
}

/**
 * セッション部品の試作。TTL は発行するサーバー側が指定する。
 * HTTP、Cookie、CSRF、共有ストア、レート制限、ユーザー権限の検証は未実装。
 */
export function createSessionService(repository: SessionRepository, clock: () => number = Date.now) {
  return {
    async issue(userId: string, ttlMs: number): Promise<{ token: string; expiresAt: number }> {
      if (typeof userId !== "string" || userId.length === 0 || !Number.isSafeInteger(ttlMs) || ttlMs <= 0) {
        throw new Error("セッションの発行条件が不正です");
      }
      const expiresAt = serverNow(clock) + ttlMs;
      if (!Number.isSafeInteger(expiresAt)) throw new Error("セッションの期限が不正です");
      const token = randomBytes(32).toString("base64url");
      const digest = tokenHash(token);
      if (!digest) throw new Error("セッショントークンを生成できませんでした");
      await repository.create({ tokenHash: digest, userId, expiresAt });
      return { token, expiresAt };
    },
    async authenticate(token: unknown): Promise<{ userId: string } | null> {
      const digest = tokenHash(token);
      if (!digest) return null;
      const session = await repository.findByTokenHash(digest);
      const now = serverNow(clock);
      if (!session) return null;
      if (session.tokenHash !== digest || typeof session.userId !== "string" || session.userId.length === 0 ||
          !Number.isSafeInteger(session.expiresAt) || session.expiresAt < 0) {
        throw new Error("保存されたセッションが不正です");
      }
      if (session.expiresAt <= now) return null;
      return { userId: session.userId };
    },
    async revoke(token: unknown): Promise<void> {
      const digest = tokenHash(token);
      if (digest) await repository.deleteByTokenHash(digest);
    },
  };
}
