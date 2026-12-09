import { createCredentialService } from "./auth/credentials.ts";
import { createPostgresCredentialRepository } from "./auth/neon-credentials.ts";
import { createPostgresAccountDeletion } from "./auth/neon-account-deletion.ts";
import { createPostgresSessionRepository } from "./auth/neon-sessions.ts";
import { createSessionService } from "./auth/sessions.ts";
import { createPostgresAuthRateLimiter, type TrustedClientIdentity } from "./auth/postgres-rate-limit.ts";
import { createAuthHttpHandler, type AuthRateLimitAction, type AuthRateLimiter } from "./auth/http-prototype.ts";
import { createPostgresDocumentRepository } from "./documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "./documents/postgres-recovery.ts";
import { createPostgresShareRepository } from "./documents/postgres-shares.ts";
import { createDocumentHttpHandler } from "./documents/http-prototype.ts";
import { createShareHttpHandler } from "./documents/share-http-prototype.ts";
import { createPostgresPublicationRepository } from "./publications/postgres-publications.ts";
import { createPublicationHttpHandler } from "./publications/http.ts";

type Query = (sql: string, parameters: string[]) => PromiseLike<Record<string, unknown>[]>;
export interface ApiRouterOptions { query: Query; origin: string; secret: Uint8Array; clientIdentity: TrustedClientIdentity; sessionTtlMs: number }
function rateLimitResponse(request: Request, action: AuthRateLimitAction, limiter: Pick<AuthRateLimiter, "allow">): Promise<Response | null> {
  return limiter.allow(request, action)
    .then(allowed => allowed ? null : new Response(JSON.stringify({ error: "しばらく待ってから再試行してください" }), { status: 429, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300" } }))
    .catch(() => new Response(JSON.stringify({ error: "現在利用できません" }), { status: 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }));
}
/** 全サーバー部品を同じ認証と保存先に接続する。設定失敗時は初期化を拒否する。 */
export async function createApiRouter(options: ApiRouterOptions): Promise<(request: Request) => Promise<Response>> {
  const credentials = await createCredentialService(createPostgresCredentialRepository(options.query));
  const accountDeletion = createPostgresAccountDeletion(options.query);
  const sessions = createSessionService(createPostgresSessionRepository(options.query));
  const rateLimiter = createPostgresAuthRateLimiter(options.query, options.clientIdentity, options.secret);
  const auth = createAuthHttpHandler({ credentials, sessions, rateLimiter, deleteAccount: userId => accountDeletion.delete(userId), origin: options.origin, sessionTtlMs: options.sessionTtlMs });
  const documents = createPostgresDocumentRepository(options.query);
  const recovery = createPostgresRecoveryRepository(options.query);
  const shares = createPostgresShareRepository(options.query);
  const documentHttp = createDocumentHttpHandler({ documents, recovery, sessions, origin: options.origin });
  const shareHttp = createShareHttpHandler({ shares, sessions, origin: options.origin });
  const publicationHttp = createPublicationHttpHandler({ publications: createPostgresPublicationRepository(options.query), sessions, origin: options.origin });
  return async request => {
    const url = new URL(request.url);
    if (/^\/api\/auth-(csrf|register|login|session|logout|delete-account)$/.test(url.pathname)) {
      url.pathname = `/auth/${url.pathname.slice("/api/auth-".length)}`;
      return auth(new Request(url, request));
    }
    if (url.pathname === "/api/documents") {
      const limited = await rateLimitResponse(request, "documents", rateLimiter);
      return limited ?? documentHttp(request);
    }
    if (url.pathname === "/api/shared" || url.pathname === "/api/shares") {
      const limited = await rateLimitResponse(request, "share", rateLimiter);
      return limited ?? shareHttp(request);
    }
    if (url.pathname === "/api/articles" || url.pathname === "/api/profile") {
      const limited = await rateLimitResponse(request, "share", rateLimiter);
      return limited ?? publicationHttp(request);
    }
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  };
}
