import { randomBytes, timingSafeEqual } from "node:crypto";

interface AuthenticatedUser { id: string }
interface SessionUser { userId: string }
interface CredentialService {
  register(username: unknown, password: unknown): Promise<AuthenticatedUser | null>;
  authenticate(username: unknown, password: unknown): Promise<AuthenticatedUser | null>;
  /** 指定すると、ログイン状態の応答に本人のユーザー名を含める。 */
  usernameOf?(userId: string): Promise<string | null>;
}
interface SessionService {
  issue(userId: string, ttlMs: number): Promise<{ token: string; expiresAt: number }>;
  authenticate(token: unknown): Promise<SessionUser | null>;
  revoke(token: unknown): Promise<void>;
}
export type AuthRateLimitAction = "csrf" | "register" | "login" | "session" | "logout" | "delete-account" | "documents" | "share";
/** 運用時は信頼できる送信元と入力に基づき、複数インスタンスをまたいで制限すること。 */
export interface AuthRateLimiter {
  allow(request: Request, action: AuthRateLimitAction): Promise<boolean>;
  allowCredentials(request: Request, action: "register" | "login", username: string): Promise<boolean>;
}
export interface AuthHttpDependencies {
  credentials: CredentialService;
  sessions: SessionService;
  /** 未設定や障害時は fail closed。テストでは明示的に代用品を注入する。 */
  rateLimiter?: AuthRateLimiter;
  /** 認証情報を削除し、DB の外部キー制約で文書・共有・全セッションも消す。 */
  deleteAccount?: (userId: string) => Promise<boolean>;
  origin: string;
  sessionTtlMs: number;
}

export const sessionName = "__Host-tenote-session";
const csrfName = "__Host-tenote-csrf";
const cookieAttrs = "; Path=/; Secure; HttpOnly; SameSite=Strict";
const maxBodyBytes = 4096;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

function makeResponse(status: number, value: object | null, cookie?: string): Response {
  const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  if (value !== null) headers.set("Content-Type", "application/json; charset=utf-8");
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(value === null ? null : JSON.stringify(value), { status, headers });
}

export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  if (header.length > 8192) return null;
  const matches: string[] = [];
  for (const part of header.split(";")) {
    const equals = part.indexOf("=");
    if (equals < 0 || part.slice(0, equals).trim() !== name) continue;
    matches.push(part.slice(equals + 1).trim());
  }
  return matches.length === 1 ? matches[0] : null;
}

function validToken(value: string | null): value is string {
  if (!value || !tokenPattern.test(value)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === 32 && decoded.toString("base64url") === value;
}

export function hasValidCsrf(request: Request): boolean {
  const cookie = getCookie(request, csrfName);
  const header = request.headers.get("x-csrf-token");
  if (!validToken(cookie) || !validToken(header)) return false;
  return timingSafeEqual(Buffer.from(cookie), Buffer.from(header));
}

async function parseBody(request: Request): Promise<{ username: string; password: string } | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks);
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const input = data as Record<string, unknown>;
    if (typeof input.username !== "string" || typeof input.password !== "string" ||
        Object.keys(input).some((key) => key !== "username" && key !== "password")) return null;
    return { username: input.username, password: input.password };
  } catch { return null; }
  finally { reader.releaseLock(); }
}

/** 認証 HTTP 処理。分離 Neon ブランチと Vercel 本番 API で主要操作を確認済み。送信元制限の実動作は未確認。 */
export function createAuthHttpHandler(deps: AuthHttpDependencies): (request: Request) => Promise<Response> {
  const origin = new URL(deps.origin);
  if (origin.protocol !== "https:" || origin.origin !== deps.origin || origin.username || origin.password ||
      !Number.isSafeInteger(deps.sessionTtlMs) || deps.sessionTtlMs <= 0) {
    throw new Error("認証ハンドラーの設定が不正です");
  }
  const routes = new Map<string, { method: "GET" | "POST"; action: "csrf" | "register" | "login" | "session" | "logout" | "delete-account" }>([
    ["/auth/csrf", { method: "GET", action: "csrf" }],
    ["/auth/register", { method: "POST", action: "register" }],
    ["/auth/login", { method: "POST", action: "login" }],
    ["/auth/session", { method: "GET", action: "session" }],
    ["/auth/logout", { method: "POST", action: "logout" }],
    ["/auth/delete-account", { method: "POST", action: "delete-account" }],
  ]);
  return async (request) => {
    const route = routes.get(new URL(request.url).pathname);
    if (!route) return makeResponse(404, { error: "見つかりません" });
    if (request.method !== route.method) return makeResponse(405, { error: "許可されていない操作です" });
    const requestOrigin = request.headers.get("origin");
    if ((route.method === "POST" && requestOrigin !== deps.origin) || (requestOrigin && requestOrigin !== deps.origin)) {
      return makeResponse(403, { error: "操作できません" });
    }
    if (!deps.rateLimiter || typeof deps.rateLimiter.allow !== "function") return makeResponse(503, { error: "現在利用できません" });
    try {
      if (await deps.rateLimiter.allow(request, route.action) !== true) return makeResponse(429, { error: "しばらく待ってから再試行してください" });
    } catch { return makeResponse(503, { error: "現在利用できません" }); }
    if (route.method === "POST" && !hasValidCsrf(request)) return makeResponse(403, { error: "操作できません" });

    try {
      if (route.action === "csrf") {
        const token = randomBytes(32).toString("base64url");
        return makeResponse(200, { csrfToken: token }, `${csrfName}=${token}${cookieAttrs}`);
      }
      if (route.action === "session") {
        const session = await deps.sessions.authenticate(getCookie(request, sessionName));
        if (!session) return makeResponse(200, { authenticated: false });
        // 再読み込みの後もアカウント設定にユーザー名を出せるよう、本人のユーザー名を返す。
        // 引けないときや保存先の障害では、ログイン状態だけを返す（ログインの判定は失敗させない）。
        let username: string | null = null;
        try { username = await deps.credentials.usernameOf?.(session.userId) ?? null; } catch { username = null; }
        return makeResponse(200, username === null ? { authenticated: true } : { authenticated: true, username });
      }
      if (route.action === "logout") {
        await deps.sessions.revoke(getCookie(request, sessionName));
        return makeResponse(204, null, `${sessionName}=; Max-Age=0${cookieAttrs}`);
      }
      const body = await parseBody(request);
      if (!body) return makeResponse(400, { error: "入力を確認してください" });
      if (route.action === "delete-account") {
        if (!deps.deleteAccount) return makeResponse(503, { error: "現在利用できません" });
        const session = await deps.sessions.authenticate(getCookie(request, sessionName));
        if (!session) return makeResponse(401, { error: "ログインし直してください" });
        const user = await deps.credentials.authenticate(body.username, body.password);
        if (!user || user.id !== session.userId) return makeResponse(401, { error: "本人確認ができませんでした" });
        if (await deps.deleteAccount(session.userId) !== true) throw new Error("account deletion failed");
        return makeResponse(200, { ok: true }, `${sessionName}=; Max-Age=0${cookieAttrs}`);
      }
      if (route.action === "register" || route.action === "login") {
        if (typeof deps.rateLimiter.allowCredentials !== "function") return makeResponse(503, { error: "現在利用できません" });
        if (await deps.rateLimiter.allowCredentials(request, route.action, body.username) !== true) return makeResponse(429, { error: "しばらく待ってから再試行してください" });
      }
      if (route.action === "register") {
        // 成功・既存ユーザー・入力不正で異なる応答を返すと、ID の存在が漏れる。
        // 受付を示すだけで登録成功を保証しない。利用者はログインで確認する。
        await deps.credentials.register(body.username, body.password);
        return makeResponse(202, { accepted: true });
      }
      const user = await deps.credentials.authenticate(body.username, body.password);
      if (!user) return makeResponse(401, { error: "ログインできませんでした" });
      const previous = getCookie(request, sessionName);
      if (previous) await deps.sessions.revoke(previous);
      const issued = await deps.sessions.issue(user.id, deps.sessionTtlMs);
      if (!validToken(issued.token)) throw new Error("invalid session token");
      return makeResponse(200, { ok: true }, `${sessionName}=${issued.token}${cookieAttrs}`);
    } catch { return makeResponse(503, { error: "現在利用できません" }); }
  };
}
