import { createCredentialService } from "./auth/credentials.ts";
import { createPostgresCredentialRepository } from "./auth/neon-credentials.ts";
import { createPostgresSessionRepository } from "./auth/neon-sessions.ts";
import { createSessionService } from "./auth/sessions.ts";
import { createPostgresAuthRateLimiter, type TrustedClientIdentity } from "./auth/postgres-rate-limit.ts";
import { createAuthHttpHandler } from "./auth/http-prototype.ts";
import { createPostgresDocumentRepository } from "./documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "./documents/postgres-recovery.ts";
import { createPostgresShareRepository } from "./documents/postgres-shares.ts";
import { createDocumentHttpHandler } from "./documents/http-prototype.ts";
import { createShareHttpHandler } from "./documents/share-http-prototype.ts";

type Query = (sql: string, parameters: string[]) => PromiseLike<Record<string, unknown>[]>;
export interface ApiRouterOptions { query: Query; origin: string; secret: Uint8Array; clientIdentity: TrustedClientIdentity; sessionTtlMs: number }
/** 全サーバー部品を同じ認証と保存先に接続する。設定失敗時は初期化を拒否する。 */
export async function createApiRouter(options: ApiRouterOptions): Promise<(request: Request) => Promise<Response>> {
  const credentials = await createCredentialService(createPostgresCredentialRepository(options.query));
  const sessions = createSessionService(createPostgresSessionRepository(options.query));
  const rateLimiter = createPostgresAuthRateLimiter(options.query, options.clientIdentity, options.secret);
  const auth = createAuthHttpHandler({ credentials, sessions, rateLimiter, origin: options.origin, sessionTtlMs: options.sessionTtlMs });
  const documents = createPostgresDocumentRepository(options.query);
  const recovery = createPostgresRecoveryRepository(options.query);
  const shares = createPostgresShareRepository(options.query);
  const documentHttp = createDocumentHttpHandler({ documents, recovery, sessions, origin: options.origin });
  const shareHttp = createShareHttpHandler({ shares, sessions, origin: options.origin });
  return async request => {
    const url = new URL(request.url);
    if (/^\/api\/auth-(csrf|register|login|session|logout)$/.test(url.pathname)) {
      url.pathname = `/auth/${url.pathname.slice("/api/auth-".length)}`;
      return auth(new Request(url, request));
    }
    if (url.pathname === "/api/documents") return documentHttp(request);
    if (url.pathname === "/api/shared") {
      try {
        if (!await rateLimiter.allow(request, "share")) return new Response(JSON.stringify({ error: "しばらく待ってから再試行してください" }), { status: 429, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300" } });
      } catch { return new Response(JSON.stringify({ error: "現在利用できません" }), { status: 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }); }
      return shareHttp(request);
    }
    if (url.pathname === "/api/shares") return shareHttp(request);
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  };
}
