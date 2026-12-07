import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/** 試作：HTTP 接続・セッション管理・認可・レート制限は含まない。 */
export interface CredentialRecord {
  id: string;
  username: string;
  passwordHash: string;
}

/** create は username の一意性を保存先で原子的に保証すること。 */
export interface CredentialRepository {
  findByUsername(username: string): Promise<CredentialRecord | null>;
  create(username: string, passwordHash: string): Promise<{ id: string } | null>;
}

const options = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

function validUsername(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("\0");
}

function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value, "utf8") <= 1024;
}

/**
 * 一時的な認証部品。公開エンドポイントに接続する前に分散レート制限、
 * セッション・CSRF 保護、所有者認可を実装し、独立して検証する必要がある。
 */
export async function createCredentialService(repository: CredentialRepository) {
  // 不在ユーザーの検証にも Argon2id を使い、単純な時間差を抑える。
  const dummyHash = await hash(randomBytes(32), options);
  return {
    async register(username: unknown, password: unknown): Promise<{ id: string } | null> {
      if (!validUsername(username) || !validPassword(password)) return null;
      const passwordHash = await hash(password, options);
      return repository.create(username, passwordHash);
    },
    async authenticate(username: unknown, password: unknown): Promise<{ id: string } | null> {
      if (!validUsername(username) || !validPassword(password)) return null;
      const user = await repository.findByUsername(username);
      const valid = await verify(user?.passwordHash ?? dummyHash, password);
      return user && valid ? { id: user.id } : null;
    },
  };
}
