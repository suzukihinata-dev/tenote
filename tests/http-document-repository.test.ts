import test from "node:test";
import assert from "node:assert/strict";
import { HttpDocumentRepository, type DocumentTransport } from "../src/infrastructure/http-document-repository.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const original: TenoteDocument = { id: "a", title: "題", text: "あ", spans: [{ start: 0, end: 1, kind: "pasted", speed: "unknown" }], updatedAt: "2026-12-07T00:00:00.000Z" };
const token = "A".repeat(43);
function server() {
  let doc: TenoteDocument | null = null;
  let version = 0;
  const transport: DocumentTransport = async (path, init) => {
    const result = (status: number, body: object) => new Response(JSON.stringify(body), { status });
    if (path === "/auth/csrf") return result(200, { csrfToken: token });
    if (init.method === "GET") {
      if (path === "/api/documents") return result(200, { documents: doc ? [{ document: doc, version: String(version) }] : [] });
      return doc ? result(200, { document: doc, version: String(version) }) : result(404, {});
    }
    assert.equal(init.headers?.["X-CSRF-Token"], token);
    const body = JSON.parse(init.body!) as { action: string; document: TenoteDocument; id: string; version: string };
    if (body.action === "create") { if (doc) return result(409, {}); doc = body.document; version = 0; return result(201, { document: doc, version: "0" }); }
    if (!doc || body.version !== String(version)) return result(409, {});
    if (body.action === "delete") { doc = null; return result(200, { version: String(++version) }); }
    doc = body.document;
    return result(200, { document: doc, version: String(++version) });
  };
  return transport;
}

test("2つの画面で保存した場合、古い版の保存・削除を拒否し属性を保つ", async () => {
  const transport = server();
  const a = new HttpDocumentRepository(transport);
  const b = new HttpDocumentRepository(transport);
  assert.deepEqual(await a.saveIfUnchanged(original, null), { ok: true, value: original });
  const opened = await b.get("a");
  assert.equal(opened.ok, true);
  const changed = { ...original, title: "新しい題" };
  assert.deepEqual(await a.saveIfUnchanged(changed, original), { ok: true, value: changed });
  assert.deepEqual(await b.saveIfUnchanged({ ...original, title: "別の変更" }, original), { ok: false, error: "conflict" });
  assert.deepEqual(await b.deleteIfUnchanged(original), { ok: false, error: "conflict" });
  const result = await b.get("a");
  assert.deepEqual(result, { ok: true, value: changed });
  assert.deepEqual(await b.deleteIfUnchanged(changed), { ok: true, value: undefined });
});

test("同一内容の異なる版は区別不能として拒否し、無条件の更新を許さない", async () => {
  let version = "0";
  const transport: DocumentTransport = async () => new Response(JSON.stringify({ document: original, version }));
  const repository = new HttpDocumentRepository(transport);
  await repository.get("a");
  version = "1";
  await repository.get("a");
  assert.deepEqual(await repository.saveIfUnchanged(original, original), { ok: false, error: "conflict" });
  assert.deepEqual(await repository.deleteIfUnchanged(original), { ok: false, error: "conflict" });
  assert.deepEqual(await repository.save(original), { ok: false, error: "unavailable" });
  assert.deepEqual(await repository.delete("a"), { ok: false, error: "unavailable" });
});

test("不正な応答や通信失敗を成功として扱わず、日時の不一致を事前に拒否する", async () => {
  let calls = 0;
  const repository = new HttpDocumentRepository(async () => { calls++; throw new Error("offline"); });
  assert.deepEqual(await repository.list(), { ok: false, error: "unavailable" });
  assert.deepEqual(await repository.saveIfUnchanged({ ...original, updatedAt: "2026-12-07T00:00:00Z" }, null), { ok: false, error: "invalid_data" });
  assert.equal(calls, 1);
  const invalid = new HttpDocumentRepository(async () => new Response(JSON.stringify({ document: { ...original, id: "other" }, version: "0" })));
  assert.deepEqual(await invalid.get("a"), { ok: false, error: "invalid_data" });
});
