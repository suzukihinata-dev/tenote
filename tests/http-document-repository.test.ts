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
  const created = await a.saveIfUnchanged(original, null);
  assert.deepEqual(created, { ok: true, value: { ...original, storageVersion: "0" } });
  if (!created.ok) throw new Error("作成に失敗");
  const opened = await b.get("a");
  assert.equal(opened.ok, true);
  const changed = { ...original, title: "新しい題" };
  assert.deepEqual(await a.saveIfUnchanged(changed, created.value), { ok: true, value: { ...changed, storageVersion: "1" } });
  if (!opened.ok) throw new Error("取得に失敗");
  assert.deepEqual(await b.saveIfUnchanged({ ...original, title: "別の変更" }, opened.value), { ok: false, error: "conflict" });
  assert.deepEqual(await b.deleteIfUnchanged(opened.value), { ok: false, error: "conflict" });
  const result = await b.get("a");
  assert.deepEqual(result, { ok: true, value: { ...changed, storageVersion: "1" } });
  if (!result.ok) throw new Error("取得に失敗");
  assert.deepEqual(await b.deleteIfUnchanged(result.value), { ok: true, value: undefined });
});

test("同じ内容でも異なる版を区別し、古い版だけを競合として扱う", async () => {
  const transport = server();
  const repo = new HttpDocumentRepository(transport);
  const first = await repo.saveIfUnchanged(original, null);
  if (!first.ok) throw new Error("作成失敗");
  const second = await repo.saveIfUnchanged(original, first.value);
  if (!second.ok) throw new Error("更新失敗");
  assert.equal(second.value.storageVersion, "1");
  assert.deepEqual(await repo.deleteIfUnchanged(first.value), { ok: false, error: "conflict" });
  assert.deepEqual(await repo.deleteIfUnchanged(second.value), { ok: true, value: undefined });
  assert.deepEqual(await repo.save(original), { ok: false, error: "unavailable" });
  assert.deepEqual(await repo.delete("a"), { ok: false, error: "unavailable" });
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

test("非同期処理中に呼び出し元が文書を変更しても、保存開始時の内容を送る", async () => {
  const transport = server();
  const repo = new HttpDocumentRepository(transport);
  const input = structuredClone(original);
  const pending = repo.saveIfUnchanged(input, null);
  input.text = "変";
  assert.deepEqual(await pending, { ok: true, value: { ...original, storageVersion: "0" } });
  assert.deepEqual(await repo.get("a"), { ok: true, value: { ...original, storageVersion: "0" } });
});
