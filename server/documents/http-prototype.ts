import { getCookie, hasValidCsrf, sessionName } from "../auth/http-prototype.ts";
import { isDocument } from "../../src/core/validate-document.ts";
import type { TenoteDocument } from "../../src/contracts/document.ts";
import type { VersionedDocument } from "./postgres-documents.ts";
import type { DeletedDocument } from "../../src/contracts/recovery.ts";

interface Documents {
  list(owner: string): Promise<VersionedDocument[]>;
  get(owner: string, id: string): Promise<VersionedDocument | null>;
  create(owner: string, document: TenoteDocument): Promise<VersionedDocument | null>;
  update(owner: string, document: TenoteDocument, version: string): Promise<VersionedDocument | null>;
}
interface Recovery {
  listDeleted(owner: string): Promise<DeletedDocument[]>;
  markDeleted(owner: string, id: string, version: string): Promise<string | null>;
  restore(owner: string, id: string, version: string): Promise<string | null>;
}
interface Sessions { authenticate(token: unknown): Promise<{ userId: string } | null> }
export interface DocumentHttpDependencies { documents: Documents; recovery: Recovery; sessions: Sessions; origin: string }
const maxBodyBytes = 16 * 1024 * 1024;
function response(status: number, body: object): Response {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  } });
}
function fieldsOnly(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

/** 認証・保存 HTTP 処理。分離 Neon ブランチと Vercel 本番 API で主要操作を確認済み。 */
export function createDocumentHttpHandler(deps: DocumentHttpDependencies): (request: Request) => Promise<Response> {
  const origin = new URL(deps.origin);
  if (origin.protocol !== "https:" || origin.origin !== deps.origin || origin.username || origin.password) throw new Error("設定が不正です");
  return async request => {
    const url = new URL(request.url);
    if (url.pathname !== "/api/documents") return response(404, { error: "見つかりません" });
    if (request.method !== "GET" && request.method !== "POST") return response(405, { error: "許可されていない操作です" });
    const requestOrigin = request.headers.get("origin");
    if ((request.method === "POST" && requestOrigin !== deps.origin) || (requestOrigin && requestOrigin !== deps.origin) ||
        (request.method === "POST" && !hasValidCsrf(request))) return response(403, { error: "操作できません" });
    try {
      const session = await deps.sessions.authenticate(getCookie(request, sessionName));
      if (!session || typeof session.userId !== "string" || !session.userId) return response(401, { error: "ログインしてください" });
      const owner = session.userId;
      if (request.method === "GET") {
        if (url.search === "?deleted=1") return response(200, { documents: await deps.recovery.listDeleted(owner) });
        const ids = url.searchParams.getAll("id");
        if (Array.from(url.searchParams.keys()).some(key => key !== "id") || ids.length > 1 || (ids.length === 1 && !ids[0])) return response(400, { error: "入力を確認してください" });
        if (!ids.length) return response(200, { documents: await deps.documents.list(owner) });
        const document = await deps.documents.get(owner, ids[0]);
        return document ? response(200, document) : response(404, { error: "見つかりません" });
      }
      if (url.search) return response(400, { error: "入力を確認してください" });
      const body = await readBody(request);
      if (!body || typeof body.action !== "string") return response(400, { error: "入力を確認してください" });
      if (body.action === "create" && fieldsOnly(body, ["action", "document"]) && isDocument(body.document)) {
        const result = await deps.documents.create(owner, body.document);
        return result ? response(201, result) : response(409, { error: "保存できませんでした" });
      }
      if (body.action === "update" && fieldsOnly(body, ["action", "document", "version"]) && isDocument(body.document) && typeof body.version === "string") {
        const result = await deps.documents.update(owner, body.document, body.version);
        return result ? response(200, result) : response(409, { error: "保存できませんでした" });
      }
      if ((body.action === "delete" || body.action === "restore") && fieldsOnly(body, ["action", "id", "version"]) && typeof body.id === "string" && typeof body.version === "string") {
        const version = body.action === "delete" ? await deps.recovery.markDeleted(owner, body.id, body.version) : await deps.recovery.restore(owner, body.id, body.version);
        return version !== null ? response(200, { version }) : response(409, { error: "操作できませんでした" });
      }
      return response(400, { error: "入力を確認してください" });
    } catch { return response(503, { error: "現在利用できません" }); }
  };
}
