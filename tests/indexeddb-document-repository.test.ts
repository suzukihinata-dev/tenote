import "fake-indexeddb/auto";
import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { IndexedDbDocumentRepository } from "../src/infrastructure/indexeddb-document-repository.ts";

test("複数の文書と属性を保存し、新しいインスタンスから復元・個別削除できる", async () => {
  const repo = new IndexedDbDocumentRepository("test-documents");
  const doc = { id: "1", title: "題", text: "文😀", spans: [{ start: 0, end: 1, kind: "typed" as const, speed: "fast" as const }, { start: 1, end: 3, kind: "pasted" as const, speed: "unknown" as const }], updatedAt: "2026-01-01T00:00:00.000Z" };
  const second = { ...doc, id: "2", title: "二" };
  const pending = repo.save(doc);
  doc.title = "保存後の変更";
  strictEqual((await pending).ok, true);
  strictEqual((await repo.save(second)).ok, true);
  const reopened = new IndexedDbDocumentRepository("test-documents");
  const loaded = await reopened.get("1");
  strictEqual(loaded.ok && loaded.value.title, "題");
  strictEqual(loaded.ok && loaded.value.spans[1].end, 3);
  const list = await reopened.list();
  strictEqual(list.ok && list.value.length, 2);
  deepStrictEqual(await reopened.delete("1"), { ok: true, value: undefined });
  deepStrictEqual(await reopened.get("1"), { ok: false, error: "not_found" });
  deepStrictEqual(await reopened.delete("1"), { ok: false, error: "not_found" });
  strictEqual((await reopened.get("2")).ok, true);
});

test("不正な範囲を拒否し、契約外の履歴を保存しない", async () => {
  const repo = new IndexedDbDocumentRepository("test-validation");
  const doc = { id: "1", title: "", text: "abc", spans: [{ start: 0, end: 2, kind: "typed" as const, speed: "fast" as const, history: "秘密" }], updatedAt: "2026-01-01T00:00:00.000Z", history: "秘密" };
  strictEqual((await repo.save(doc)).ok, true);
  const result = await repo.get("1");
  strictEqual(result.ok && "history" in result.value, false);
  strictEqual(result.ok && "history" in result.value.spans[0], false);
  deepStrictEqual(await repo.save({ ...doc, spans: [{ ...doc.spans[0], end: 4 }] }), { ok: false, error: "invalid_data" });
  deepStrictEqual(await repo.save({ ...doc, spans: [{ ...doc.spans[0], kind: "pasted", speed: "fast" }] }), { ok: false, error: "invalid_data" });
});

test("保存領域にアクセスできない場合は失敗を返す", async () => {
  const original = globalThis.indexedDB;
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
  try {
    deepStrictEqual(await new IndexedDbDocumentRepository().list(), { ok: false, error: "unavailable" });
  } finally {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: original });
  }
});

test("更新日時は実在する UTC の ISO 8601 として保存する", async () => {
  const repo = new IndexedDbDocumentRepository("test-dates");
  const doc = { id: "1", title: "", text: "文", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
  for (const value of ["2026-01-01T00:00:00Z", "2026-01-01T00:00:00.123Z", "2026-01-01T00:00:00+00:00"]) {
    strictEqual((await repo.save({ ...doc, updatedAt: value })).ok, true, value);
  }
  for (const value of ["1", "2026-01-01", "2026-01-01T00:00:00", "2026-01-01T00:00:00+09:00", "2026-02-29T00:00:00Z", "2026-01-01T24:00:00Z"]) {
    deepStrictEqual(await repo.save({ ...doc, updatedAt: value }), { ok: false, error: "invalid_data" }, value);
  }
});

test("書き込み要求が成功しても取引が中断されたら成功扱いにせず以前の内容を残す", async () => {
  const repo = new IndexedDbDocumentRepository("test-aborted-write");
  const doc = { id: "1", title: "", text: "保存済み", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await repo.save(doc)).ok, true);
  const originalPut = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    const request = originalPut.call(this, value, key);
    request.addEventListener("success", () => this.transaction.abort(), { once: true });
    return request;
  };
  try {
    deepStrictEqual(await repo.save({ ...doc, text: "保存されない変更" }), { ok: false, error: "unavailable" });
  } finally {
    IDBObjectStore.prototype.put = originalPut;
  }
  const result = await repo.get("1");
  strictEqual(result.ok && result.value.text, "保存済み");
});

test("同じ基準から並行して保存した場合、最初の保存だけが成功する", async () => {
  const first = new IndexedDbDocumentRepository("test-atomic-conflict");
  const second = new IndexedDbDocumentRepository("test-atomic-conflict");
  const doc = { id: "1", title: "", text: "原文", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await first.saveIfUnchanged(doc, null)).ok, true);
  const writes = await Promise.all([
    first.saveIfUnchanged({ ...doc, text: "先行" }, doc),
    second.saveIfUnchanged({ ...doc, text: "後続" }, doc),
  ]);
  strictEqual(writes.filter((result) => result.ok).length, 1);
  strictEqual(writes.filter((result) => !result.ok && result.error === "conflict").length, 1);
  const saved = await first.get("1");
  strictEqual(saved.ok && saved.value.text, writes[0].ok ? "先行" : "後続");
  deepStrictEqual(await second.saveIfUnchanged({ ...doc, text: "衝突" }, doc), { ok: false, error: "conflict" });
  await first.delete("1");
  deepStrictEqual(await second.saveIfUnchanged({ ...doc, text: "再作成" }, doc), { ok: false, error: "conflict" });
});

test("新規の同じ ID や異なる属性の文書は上書きしない", async () => {
  const repo = new IndexedDbDocumentRepository("test-atomic-create");
  const doc = { id: "1", title: "", text: "あ", spans: [{ start: 0, end: 1, kind: "typed" as const, speed: "fast" as const }], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await repo.saveIfUnchanged(doc, null)).ok, true);
  deepStrictEqual(await repo.saveIfUnchanged(doc, null), { ok: false, error: "conflict" });
  const stale = { ...doc, spans: [{ ...doc.spans[0], speed: "slow" as const }] };
  deepStrictEqual(await repo.saveIfUnchanged({ ...doc, text: "い" }, stale), { ok: false, error: "conflict" });
  deepStrictEqual(await repo.saveIfUnchanged(doc, { ...doc, id: "2" }), { ok: false, error: "invalid_data" });
});

test("条件付き保存も書き込み中断時は既存の内容を維持する", async () => {
  const repo = new IndexedDbDocumentRepository("test-atomic-abort");
  const doc = { id: "1", title: "", text: "元", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await repo.saveIfUnchanged(doc, null)).ok, true);
  const originalPut = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    const request = originalPut.call(this, value, key);
    request.addEventListener("success", () => this.transaction.abort(), { once: true });
    return request;
  };
  try {
    deepStrictEqual(await repo.saveIfUnchanged({ ...doc, text: "変更" }, doc), { ok: false, error: "unavailable" });
  } finally {
    IDBObjectStore.prototype.put = originalPut;
  }
  const saved = await repo.get(doc.id);
  strictEqual(saved.ok && saved.value.text, "元");
});

test("条件付き保存の開始後に渡した文書や基準を変更しても保存内容は変わらない", async () => {
  const repo = new IndexedDbDocumentRepository("test-atomic-snapshot");
  const original = { id: "1", title: "", text: "あ", spans: [{ start: 0, end: 1, kind: "typed" as const, speed: "fast" as const }], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await repo.saveIfUnchanged(original, null)).ok, true);
  const expected = structuredClone(original);
  const updated = { ...original, text: "い", spans: structuredClone(original.spans) };
  const pending = repo.saveIfUnchanged(updated, expected);
  updated.text = "変更後";
  updated.spans[0].end = 2;
  expected.text = "別の基準";
  strictEqual((await pending).ok, true);
  const result = await repo.get("1");
  strictEqual(result.ok && result.value.text, "い");
  strictEqual(result.ok && result.value.spans[0].end, 1);
});

test("別タブの保存と削除が競合した場合、先に確定した操作だけを反映する", async () => {
  const first = new IndexedDbDocumentRepository("test-save-delete-conflict");
  const second = new IndexedDbDocumentRepository("test-save-delete-conflict");
  const doc = { id: "1", title: "", text: "原文", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await first.saveIfUnchanged(doc, null)).ok, true);
  const [saved, deleted] = await Promise.all([
    first.saveIfUnchanged({ ...doc, text: "更新後" }, doc),
    second.deleteIfUnchanged(doc),
  ]);
  strictEqual(Number(saved.ok) + Number(deleted.ok), 1);
  if (saved.ok) {
    deepStrictEqual(deleted, { ok: false, error: "conflict" });
    const result = await first.get("1");
    strictEqual(result.ok && result.value.text, "更新後");
  } else {
    deepStrictEqual(saved, { ok: false, error: "conflict" });
    strictEqual((await first.get("1")).ok, false);
  }
});

test("条件付き削除も処理が中断されたら成功扱いにしない", async () => {
  const repo = new IndexedDbDocumentRepository("test-atomic-delete-abort");
  const doc = { id: "1", title: "", text: "残る文書", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
  strictEqual((await repo.saveIfUnchanged(doc, null)).ok, true);
  const originalDelete = IDBObjectStore.prototype.delete;
  IDBObjectStore.prototype.delete = function (key) {
    const request = originalDelete.call(this, key);
    request.addEventListener("success", () => this.transaction.abort(), { once: true });
    return request;
  };
  try {
    deepStrictEqual(await repo.deleteIfUnchanged(doc), { ok: false, error: "unavailable" });
  } finally {
    IDBObjectStore.prototype.delete = originalDelete;
  }
  const saved = await repo.get("1");
  strictEqual(saved.ok && saved.value.text, "残る文書");
});
