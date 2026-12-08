import { createHmac } from "node:crypto";
import type { AuthRateLimitAction, AuthRateLimiter } from "./http-prototype.ts";

type Action = AuthRateLimitAction;
type Row = Record<string, unknown>;
export type LimitQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;
export type TrustedClientIdentity = (request: Request) => Promise<string | null>;
interface Policy { max: number; seconds: number }
export interface AuthLimitPolicies { source: Record<Action, Policy>; credential: Record<"register" | "login", Policy> }

/** 値は暫定。実際の負荷と利用環境に合わせて決める。 */
export const suggestedAuthLimits: AuthLimitPolicies = {
  source: { csrf: { max: 120, seconds: 300 }, register: { max: 20, seconds: 300 }, login: { max: 30, seconds: 300 }, session: { max: 240, seconds: 300 }, logout: { max: 120, seconds: 300 }, "delete-account": { max: 5, seconds: 300 }, documents: { max: 300, seconds: 300 }, share: { max: 120, seconds: 300 } },
  credential: { register: { max: 10, seconds: 300 }, login: { max: 10, seconds: 300 } },
};
function checkPolicy(policy: Policy): void {
  if (!policy || !Number.isSafeInteger(policy.max) || policy.max < 1 || policy.max > 1_000_000 ||
      !Number.isSafeInteger(policy.seconds) || policy.seconds < 1 || policy.seconds > 86400) throw new Error("制限設定が不正です");
}
/**
 * 入力された IP ヘッダーは信用しない。clientIdentity はプロキシや実行基盤が
 * 信頼できる経路から取得した送信元を返すこと。取得できなければ例外で失敗する。
 * DB には送信元やユーザー名を残さず、秘密鍵を使った HMAC のみ保存する。
 */
export function createPostgresAuthRateLimiter(query: LimitQuery, clientIdentity: TrustedClientIdentity, secret: Uint8Array, policies: AuthLimitPolicies = suggestedAuthLimits): AuthRateLimiter {
  if (secret.byteLength < 32 || typeof clientIdentity !== "function") throw new Error("制限設定が不正です");
  for (const key of ["csrf", "register", "login", "session", "logout", "delete-account", "documents", "share"] as const) checkPolicy(policies.source[key]);
  for (const key of ["register", "login"] as const) checkPolicy(policies.credential[key]);
  // 呼び出し後に鍵や設定が変更されても制限が緩和されないよう複製する。
  const key = Buffer.from(secret);
  const fixed = structuredClone(policies);
  async function consume(kind: "source" | "credential", action: Action, identity: string, policy: Policy): Promise<boolean> {
    const bucket = createHmac("sha256", key).update(kind).update("\0").update(action).update("\0").update(identity).digest("hex");
    const rows = await query(`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS now) INSERT INTO tenote_auth_limits (bucket_key, attempts, expires_at) SELECT $1, 1, instant.now + ($2::integer * interval '1 second') FROM instant ON CONFLICT (bucket_key) DO UPDATE SET attempts = CASE WHEN tenote_auth_limits.expires_at <= (SELECT now FROM instant) THEN 1 ELSE tenote_auth_limits.attempts + 1 END, expires_at = CASE WHEN tenote_auth_limits.expires_at <= (SELECT now FROM instant) THEN (SELECT now FROM instant) + ($2::integer * interval '1 second') ELSE tenote_auth_limits.expires_at END WHERE tenote_auth_limits.expires_at <= (SELECT now FROM instant) OR tenote_auth_limits.attempts < $3::integer RETURNING attempts`, [bucket, String(policy.seconds), String(policy.max)]);
    if (rows.length === 0) return false;
    if (rows.length !== 1 || typeof rows[0].attempts !== "number" || !Number.isInteger(rows[0].attempts) || rows[0].attempts < 1 || rows[0].attempts > policy.max) throw new Error("制限結果が不正です");
    return true;
  }
  return {
    async allow(request, action) {
      const identity = await clientIdentity(request);
      if (typeof identity !== "string" || identity.length === 0 || identity.length > 256 || identity.includes("\0")) throw new Error("送信元を確認できません");
      return consume("source", action, identity, fixed.source[action]);
    },
    async allowCredentials(_request, action, username) {
      if (typeof username !== "string" || !username || username.length > 128 || username.includes("\0")) return false;
      return consume("credential", action, username, fixed.credential[action]);
    },
  };
}
