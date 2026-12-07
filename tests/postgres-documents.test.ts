import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresDocumentRepository, type DocumentQuery } from "../server/documents/postgres-documents.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const document: TenoteDocument = { id: "doc", title: "題", text: "あb", spans: [{ start: 0, end: 1, kind: "unknown", speed: "unknown" }, { start: 1, end: 2, kind: "pasted", speed: "unknown" }], updatedAt: "2026-12-07T00:00:00.000Z" };
const row = (version: string) => ({ id: document.id, title: document.title, text_body: document.text, spans: document.spans, updated_at: document.updatedAt, version });

test("文書の作成と更新は本文・属性をパラメータ化し、所有者と版で競合を制御する", async () => {
  const calls: { sql: string; values: string[] }[] = [];
  const query: DocumentQuery = async (sql, values) => { calls.push({ sql, values }); return [row(calls.length === 1 ? "0" : "1")]; };
  const repo = createPostgresDocumentRepository(query);
  assert.deepEqual(await repo.create("owner", document), { document, version: "0" });
  assert.deepEqual(await repo.update("owner", document, "0"), { document, version: "1" });
  assert.match(calls[0].sql, /ON CONFLICT \(id\) DO NOTHING/);
  assert.match(calls[1].sql, /WHERE owner_id = \$1 AND id = \$2 AND version = \$7::bigint AND deleted_at IS NULL/);
  assert.equal(calls[1].values[0], "owner");
  assert.deepEqual(JSON.parse(calls[1].values[4]), document.spans);
  assert.equal(calls[1].values[6], "0");
  assert.ok(!calls[1].sql.includes(document.title));
});

test("一覧・取得は所有者と削除状態を条件にし、競合や権限不一致を区別せず返す", async () => {
  const calls: { sql: string; values: string[] }[] = [];
  const repo = createPostgresDocumentRepository(async (sql, values) => { calls.push({ sql, values }); return []; });
  assert.deepEqual(await repo.list("owner"), []);
  assert.equal(await repo.get("owner", "doc"), null);
  assert.equal(await repo.update("other", document, "4"), null);
  for (const call of calls) {
    assert.match(call.sql, /owner_id = \$1/);
    assert.match(call.sql, /deleted_at IS NULL/);
  }
  assert.deepEqual(calls[1].values, ["owner", "doc"]);
});

test("不正な入力を拒否し、異常な保存結果と DB 障害を成功扱いしない", async () => {
  let calls = 0;
  const repo = createPostgresDocumentRepository(async () => { calls++; return []; });
  assert.equal(await repo.create("owner", { ...document, spans: [{ start: 0, end: 9, kind: "typed", speed: "fast" }] }), null);
  for (const version of ["01", "-1", "9223372036854775807"]) assert.equal(await repo.update("owner", document, version), null);
  assert.equal(await repo.get("", "doc"), null);
  assert.equal(calls, 0);
  await assert.rejects(createPostgresDocumentRepository(async () => [row("2")]).update("owner", document, "0"));
  await assert.rejects(createPostgresDocumentRepository(async () => [{ ...row("0"), id: "other" }]).get("owner", "doc"));
  await assert.rejects(createPostgresDocumentRepository(async () => { throw new Error("unavailable"); }).list("owner"));
});
