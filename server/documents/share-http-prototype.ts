import { getCookie, hasValidCsrf, sessionName } from "../auth/http-prototype.ts";
import type { SharedDocument, ShareMode } from "../../src/core/shared-document.ts";
import type { ShareSummary } from "./postgres-shares.ts";

interface ShareRepository {
  create(owner: string, documentId: string, mode: ShareMode): Promise<{ token: string; share: ShareSummary } | null>;
  list(owner: string, documentId: string): Promise<ShareSummary[]>;
  revoke(owner: string, shareId: string): Promise<boolean>;
  resolve(token: string): Promise<SharedDocument | null>;
}
interface Sessions { authenticate(token: unknown): Promise<{ userId: string } | null> }
export interface ShareHttpDependencies { shares: ShareRepository; sessions: Sessions; origin: string }
function response(status: number, value: object): Response {
  return new Response(JSON.stringify(value), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  } });
}
function exact(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes > 4096) { await reader.cancel(); return null; }
      chunks.push(result.value);
    }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

/** 共有 HTTP 処理。分離 Neon ブランチと Vercel 本番 API で作成・匿名閲覧・停止を確認済み。 */
export function createShareHttpHandler(deps: ShareHttpDependencies): (request: Request) => Promise<Response> {
  const origin = new URL(deps.origin);
  if (origin.protocol !== "https:" || origin.origin !== deps.origin || origin.username || origin.password) throw new Error("設定が不正です");
  return async request => {
    const url = new URL(request.url);
    if (url.pathname !== "/api/shares" && url.pathname !== "/api/shared") return response(404, { error: "見つかりません" });
    if (url.pathname === "/api/shared") {
      if (request.method !== "GET") return response(405, { error: "許可されていない操作です" });
      if (url.search) return response(400, { error: "入力を確認してください" });
      try {
        const document = await deps.shares.resolve(request.headers.get("x-share-token") ?? "");
        return document ? response(200, { document }) : response(404, { error: "見つかりません" });
      } catch { return response(503, { error: "現在利用できません" }); }
    }
    if (request.method !== "GET" && request.method !== "POST") return response(405, { error: "許可されていない操作です" });
    const caller = request.headers.get("origin");
    if ((request.method === "POST" && caller !== deps.origin) || (caller && caller !== deps.origin) ||
        (request.method === "POST" && !hasValidCsrf(request))) return response(403, { error: "操作できません" });
    try {
      const session = await deps.sessions.authenticate(getCookie(request, sessionName));
      if (!session || typeof session.userId !== "string" || !session.userId) return response(401, { error: "ログインしてください" });
      if (request.method === "GET") {
        const ids = url.searchParams.getAll("documentId");
        if (ids.length !== 1 || !ids[0] || [...url.searchParams.keys()].some(key => key !== "documentId")) return response(400, { error: "入力を確認してください" });
        return response(200, { shares: await deps.shares.list(session.userId, ids[0]) });
      }
      if (url.search) return response(400, { error: "入力を確認してください" });
      const body = await readBody(request);
      if (!body) return response(400, { error: "入力を確認してください" });
      if (body.action === "create" && exact(body, ["action", "documentId", "mode"]) && typeof body.documentId === "string" && (body.mode === "snapshot" || body.mode === "latest")) {
        const result = await deps.shares.create(session.userId, body.documentId, body.mode);
        return result ? response(201, result) : response(404, { error: "見つかりません" });
      }
      if (body.action === "revoke" && exact(body, ["action", "shareId"]) && typeof body.shareId === "string") {
        return await deps.shares.revoke(session.userId, body.shareId) ? response(200, { ok: true }) : response(404, { error: "見つかりません" });
      }
      return response(400, { error: "入力を確認してください" });
    } catch { return response(503, { error: "現在利用できません" }); }
  };
}
