import { getCookie, hasValidCsrf, sessionName } from "../auth/http-prototype.ts";
import { normalizeTags, validPublicProfile } from "../../src/core/publication-validation.ts";
import type { createPostgresPublicationRepository } from "./postgres-publications.ts";

type Repository = ReturnType<typeof createPostgresPublicationRepository>;
interface Sessions { authenticate(token: unknown): Promise<{ userId: string } | null> }
const json = (status: number, value: object) => new Response(JSON.stringify(value), { status, headers: {
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
} });
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) { const { value, done } = await reader.read(); if (done) break; length += value.byteLength; if (length > 8192) { await reader.cancel(); return null; } chunks.push(value); }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; } finally { reader.releaseLock(); }
}
const exact = (object: Record<string, unknown>, keys: string[]) => Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key));
export function createPublicationHttpHandler(deps: { publications: Repository; sessions: Sessions; origin: string }): (request: Request) => Promise<Response> {
  const origin = new URL(deps.origin);
  if (origin.protocol !== "https:" || origin.origin !== deps.origin || origin.username || origin.password) throw new Error("設定が不正です");
  return async request => {
    const url = new URL(request.url);
    if (url.pathname !== "/api/articles" && url.pathname !== "/api/profile") return json(404, { error: "見つかりません" });
    if (request.method !== "GET" && request.method !== "POST") return json(405, { error: "許可されていない操作です" });
    const caller = request.headers.get("origin");
    if ((request.method === "POST" && caller !== deps.origin) || (caller && caller !== deps.origin) ||
      (request.method === "POST" && !hasValidCsrf(request))) return json(403, { error: "操作できません" });
    try {
      if (url.pathname === "/api/articles" && request.method === "GET" && !url.searchParams.has("status") && !url.searchParams.has("statuses")) {
        const keys = [...url.searchParams.keys()];
        if (keys.some(key => !["id", "q", "tag", "cursor", "tags"].includes(key)) || new Set(keys).size !== keys.length) return json(400, { error: "検索条件を確認してください" });
        if (url.searchParams.has("id")) {
          if (keys.length !== 1) return json(400, { error: "検索条件を確認してください" });
          const result = await deps.publications.get(url.searchParams.get("id") ?? "");
          return result ? json(200, { article: result }) : json(404, { error: "記事が見つかりません" });
        }
        if (url.searchParams.has("tags")) {
          const after = url.searchParams.get("cursor") ?? "";
          if (keys.some(key => key !== "tags" && key !== "cursor") || url.searchParams.get("tags") !== "1" || (after && !normalizeTags([after]))) return json(400, { error: "検索条件を確認してください" });
          return json(200, await deps.publications.tags(after));
        }
        const cursor = url.searchParams.get("cursor") ?? "0";
        const q = url.searchParams.get("q") ?? ""; const tag = url.searchParams.get("tag") ?? "";
        if (!/^(0|[1-9]\d{0,4})$/.test(cursor) || Number(cursor) > 10000 || Array.from(q).length > 100 || q.includes("\0") || (tag && !normalizeTags([tag]))) return json(400, { error: "検索条件を確認してください" });
        return json(200, await deps.publications.list(q, tag, Number(cursor)));
      }
      const session = await deps.sessions.authenticate(getCookie(request, sessionName));
      if (!session || typeof session.userId !== "string" || !session.userId) return json(401, { error: "ログインしてください" });
      if (request.method === "GET") {
        if (url.pathname === "/api/profile" && !url.search) return json(200, { profile: await deps.publications.profile(session.userId) });
        if (url.pathname === "/api/articles" && [...url.searchParams.keys()].length === 1 && url.searchParams.get("statuses") === "1") {
          return json(200, { publishedIds: await deps.publications.publishedIds(session.userId) });
        }
        if (url.pathname === "/api/articles" && [...url.searchParams.keys()].length === 1 && url.searchParams.get("status")) {
          const result = await deps.publications.status(session.userId, url.searchParams.get("status")!);
          return result ? json(200, result) : json(404, { error: "記事が見つかりません" });
        }
        return json(400, { error: "入力を確認してください" });
      }
      if (url.search) return json(400, { error: "入力を確認してください" });
      const body = await readBody(request);
      if (!body) return json(400, { error: "入力を確認してください" });
      if (url.pathname === "/api/profile" && validPublicProfile(body)) {
        await deps.publications.updateProfile(session.userId, body); return json(200, { ok: true });
      }
      if (url.pathname === "/api/articles" && body.action === "publish" && exact(body, ["action", "id", "version", "tags"]) &&
        typeof body.id === "string" && typeof body.version === "string" && normalizeTags(body.tags)) {
        return await deps.publications.publish(session.userId, body.id, body.version, body.tags) ? json(200, { ok: true }) : json(409, { error: "保存済みの記事が変更されました。開き直してください。" });
      }
      if (url.pathname === "/api/articles" && body.action === "unpublish" && exact(body, ["action", "id"]) && typeof body.id === "string") {
        return await deps.publications.unpublish(session.userId, body.id) ? json(200, { ok: true }) : json(404, { error: "記事が見つかりません" });
      }
      return json(400, { error: "入力を確認してください" });
    } catch { return json(503, { error: "現在利用できません" }); }
  };
}
