import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentHttpHandler } from "../server/documents/http-prototype.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const origin = "https://tenote.test";
const csrf = Buffer.alloc(32, 7).toString("base64url");
const tokenA = Buffer.alloc(32, 1).toString("base64url");
const tokenB = Buffer.alloc(32, 2).toString("base64url");
const doc: TenoteDocument = { id: "doc", title: "題", text: "文", spans: [{ start: 0, end: 1, kind: "pasted", speed: "unknown" }], updatedAt: "2026-12-07T00:00:00.000Z" };
function setup() {
  let stored: { owner: string; document: TenoteDocument; version: number; deleted: boolean } | null = null;
  const documents = {
    async list(owner: string) { return stored && stored.owner === owner && !stored.deleted ? [{ document: stored.document, version: String(stored.version) }] : []; },
    async get(owner: string, id: string) { return stored && stored.owner === owner && stored.document.id === id && !stored.deleted ? { document: stored.document, version: String(stored.version) } : null; },
    async create(owner: string, document: TenoteDocument) { if (stored) return null; stored = { owner, document, version: 0, deleted: false }; return { document, version: "0" }; },
    async update(owner: string, document: TenoteDocument, version: string) { if (!stored || stored.owner !== owner || stored.deleted || stored.document.id !== document.id || String(stored.version) !== version) return null; stored = { owner, document, version: stored.version + 1, deleted: false }; return { document, version: String(stored.version) }; },
  };
  const recovery = {
    async listDeleted(owner: string) { return stored && stored.owner === owner && stored.deleted ? [{ id: stored.document.id, title: stored.document.title, version: String(stored.version), deletedAt: "2026-12-07T00:00:00.000Z", expiresAt: "2027-01-06T00:00:00.000Z" }] : []; },
    async markDeleted(owner: string, id: string, version: string) { if (!stored || stored.owner !== owner || stored.document.id !== id || stored.deleted || String(stored.version) !== version) return null; stored.deleted = true; return String(++stored.version); },
    async restore(owner: string, id: string, version: string) { if (!stored || stored.owner !== owner || stored.document.id !== id || !stored.deleted || String(stored.version) !== version) return null; stored.deleted = false; return String(++stored.version); },
  };
  const sessions = { async authenticate(token: unknown) { return token === tokenA ? { userId: "A" } : token === tokenB ? { userId: "B" } : null; } };
  const handler = createDocumentHttpHandler({ origin, documents, recovery, sessions });
  const send = (token: string, body?: object, options: { origin?: string; csrf?: string; path?: string } = {}) => {
    const headers: Record<string, string> = { cookie: `__Host-tenote-session=${token}; __Host-tenote-csrf=${csrf}` };
    if (body) Object.assign(headers, { origin: options.origin ?? origin, "x-csrf-token": options.csrf ?? csrf, "content-type": "application/json" });
    return handler(new Request(`${origin}${options.path ?? "/api/documents"}`, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined }));
  };
  return { send };
}

test("認証済みの所有者による保存・競合・削除・復元と別アカウントからの拒否", async () => {
  const { send } = setup();
  assert.equal((await send("invalid")).status, 401);
  assert.equal((await send(tokenA, { action: "create", document: doc })).status, 201);
  assert.deepEqual(await (await send(tokenB)).json(), { documents: [] });
  assert.equal((await send(tokenB, undefined, { path: "/api/documents?id=doc" })).status, 404);
  assert.equal((await send(tokenB, { action: "update", document: doc, version: "0" })).status, 409);
  assert.equal((await send(tokenB, { action: "delete", id: "doc", version: "0" })).status, 409);
  assert.equal((await send(tokenA, { action: "update", document: { ...doc, text: "別" }, version: "0" })).status, 200);
  assert.equal((await send(tokenA, { action: "update", document: doc, version: "0" })).status, 409);
  assert.equal((await send(tokenA, { action: "delete", id: "doc", version: "1" })).status, 200);
  assert.equal((await (await send(tokenB, undefined, { path: "/api/documents?deleted=1" })).json()).documents.length, 0);
  assert.equal((await (await send(tokenA, undefined, { path: "/api/documents?deleted=1" })).json()).documents.length, 1);
  assert.equal((await send(tokenA, undefined, { path: "/api/documents?id=doc" })).status, 404);
  assert.equal((await send(tokenA, { action: "restore", id: "doc", version: "2" })).status, 200);
  const result = await send(tokenA, undefined, { path: "/api/documents?id=doc" });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).document.text, "別");
  assert.equal(result.headers.get("cache-control"), "no-store");
});

test("送信元・CSRF・要求項目の検証と保存障害を安全側に扱う", async () => {
  const { send } = setup();
  assert.equal((await send(tokenA, { action: "create", document: doc }, { origin: "https://other.test" })).status, 403);
  assert.equal((await send(tokenA, { action: "create", document: doc }, { csrf: "bad" })).status, 403);
  assert.equal((await send(tokenA, { action: "create", document: doc, owner: "B" })).status, 400);
  assert.equal((await send(tokenA, undefined, { path: "/api/documents?id=doc&id=other" })).status, 400);
  const broken = createDocumentHttpHandler({ origin, sessions: { async authenticate() { throw new Error("secret"); } }, documents: {} as never, recovery: {} as never });
  const result = await broken(new Request(`${origin}/api/documents`));
  assert.equal(result.status, 503);
  assert.equal((await result.text()).includes("secret"), false);
});
