import test from "node:test";
import assert from "node:assert/strict";
import { createShareHttpHandler } from "../server/documents/share-http-prototype.ts";

const origin = "https://tenote.test";
const session = Buffer.alloc(32, 1).toString("base64url");
const csrf = Buffer.alloc(32, 2).toString("base64url");
const shareToken = Buffer.alloc(32, 3).toString("base64url");
const metadata = { id: "123e4567-e89b-42d3-a456-426614174000", mode: "latest" as const, createdAt: "2026-12-07T00:00:00.000Z", revoked: false };
function setup() {
  let stopped = false;
  const shares = {
    async create(owner: string, documentId: string) { return owner === "alice" && documentId === "doc" ? { token: shareToken, share: metadata } : null; },
    async list(owner: string) { return owner === "alice" ? [metadata] : []; },
    async revoke(owner: string, id: string) { if (owner !== "alice" || id !== metadata.id) return false; stopped = true; return true; },
    async resolve(token: string) { return token === shareToken && !stopped ? { title: "題", text: "<script>alert(1)</script>", spans: [] } : null; },
  };
  const handler = createShareHttpHandler({ origin, shares, sessions: { async authenticate(token) { return token === session ? { userId: "alice" } : null; } } });
  const request = (path: string, body?: object, headers: Record<string, string> = {}) => handler(new Request(`${origin}${path}`, {
    method: body ? "POST" : "GET", headers: { ...(body ? { origin, "content-type": "application/json", "x-csrf-token": csrf } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { request };
}

test("閲覧はトークンだけで可能、管理にはセッションが必要で停止後は閲覧不可", async () => {
  const { request } = setup();
  const owner = { cookie: `__Host-tenote-session=${session}; __Host-tenote-csrf=${csrf}` };
  assert.equal((await request("/api/shares?documentId=doc")).status, 401);
  assert.equal((await request("/api/shares", { action: "create", documentId: "doc", mode: "latest" }, owner)).status, 201);
  const publicResponse = await request("/api/shared", undefined, { "x-share-token": shareToken });
  assert.equal(publicResponse.status, 200);
  assert.equal(publicResponse.headers.get("cache-control"), "no-store");
  assert.equal(publicResponse.headers.get("referrer-policy"), "no-referrer");
  assert.equal((await publicResponse.json()).document.text, "<script>alert(1)</script>");
  assert.equal((await request("/api/shared?token=x", undefined, { "x-share-token": shareToken })).status, 400);
  assert.equal((await request("/api/shares", { action: "revoke", shareId: metadata.id }, { ...owner, origin: "https://other.test" })).status, 403);
  assert.equal((await request("/api/shares", { action: "revoke", shareId: metadata.id }, { ...owner, "x-csrf-token": "bad" })).status, 403);
  assert.equal((await request("/api/shares", { action: "revoke", shareId: metadata.id, owner: "alice" }, owner)).status, 400);
  assert.equal((await request("/api/shares", { action: "revoke", shareId: metadata.id }, owner)).status, 200);
  assert.equal((await request("/api/shared", undefined, { "x-share-token": shareToken })).status, 404);
});

test("共有 URL の値だけでは共有設定を変更できず、障害の詳細を返さない", async () => {
  const { request } = setup();
  assert.equal((await request("/api/shares", { action: "revoke", shareId: metadata.id }, { "x-share-token": shareToken })).status, 403);
  const handler = createShareHttpHandler({ origin, sessions: { async authenticate() { return null; } }, shares: { async resolve() { throw new Error("private detail"); } } as never });
  const result = await handler(new Request(`${origin}/api/shared`, { headers: { "x-share-token": shareToken } }));
  assert.equal(result.status, 503);
  assert.doesNotMatch(await result.text(), /private detail/);
});
