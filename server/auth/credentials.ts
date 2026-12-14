import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/** Argon2id を使う認証情報の処理。HTTP、セッション、認可、試行制限は別部品が担う。 */
export interface CredentialRecord {
  id: string;
  username: string;
  passwordHash: string;
}

/** create は username の一意性を保存先で原子的に保証すること。 */
export interface CredentialRepository {
  findByUsername(username: string): Promise<CredentialRecord | null>;
  create(username: string, passwordHash: string): Promise<{ id: string } | null>;
  /** ログイン中の本人にユーザー名を示すため、ID からユーザー名を引く（パスワードのハッシュは返さない）。 */
  findUsernameById?(id: string): Promise<string | null>;
}

const options = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

function validUsername(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("\0");
}

function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value, "utf8") <= 1024;
}

/**
 * Argon2id でハッシュ化し、存在しないユーザーにもダミーハッシュを照合する。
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
    /** セッションの本人のユーザー名。保存先が対応していなければ null。 */
    async usernameOf(id: string): Promise<string | null> {
      if (typeof id !== "string" || id.length === 0 || !repository.findUsernameById) return null;
      const username = await repository.findUsernameById(id);
      return validUsername(username) ? username : null;
    },
  };
}
