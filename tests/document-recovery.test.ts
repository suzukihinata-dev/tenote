import assert from "node:assert/strict";
import test from "node:test";
import { markDeleted, RECOVERY_PERIOD_MS, restoreDocument, type RecoverableDocument } from "../server/documents/recovery.ts";

const active: RecoverableDocument = { ownerId: "owner", deletedAt: null, document: {
  id: "doc-1", title: "日本語", text: "😀文章", updatedAt: "2026-12-07T00:00:00.000Z",
  spans: [{ start: 0, end: 2, kind: "pasted", speed: "unknown" }, { start: 2, end: 4, kind: "typed", speed: "fast" }],
} };
const deletedAt = Date.parse("2026-12-07T00:00:00Z");

test("削除から復旧まで本文・タイトル・入力属性を保ち、参照を共有しない", () => {
  const original = structuredClone(active);
  const deleted = markDeleted(original, "owner", deletedAt);
  assert.ok(deleted);
  assert.equal(deleted.deletedAt, deletedAt);
  original.document.text = "別の内容";
  original.document.spans[0].kind = "unknown";
  assert.deepEqual(deleted.document, active.document);
  const restored = restoreDocument(deleted, "owner", deletedAt + 1);
  assert.ok(restored);
  assert.equal(restored.deletedAt, null);
  assert.deepEqual(restored.document, active.document);
  restored.document.spans[1].speed = "slow";
  assert.deepEqual(deleted.document, active.document);
});

test("復旧期限直前は可能、30日ちょうどと以降は不可", () => {
  const deleted = markDeleted(active, "owner", deletedAt);
  assert.ok(deleted);
  assert.ok(restoreDocument(deleted, "owner", deletedAt));
  assert.ok(restoreDocument(deleted, "owner", deletedAt + RECOVERY_PERIOD_MS - 1));
  assert.equal(restoreDocument(deleted, "owner", deletedAt + RECOVERY_PERIOD_MS), null);
  assert.equal(restoreDocument(deleted, "owner", deletedAt + RECOVERY_PERIOD_MS + 1), null);
});

test("所有者以外や未認証の主体は削除・復旧できず、再削除で期限を延ばせない", () => {
  for (const principal of ["other", ""]) assert.equal(markDeleted(active, principal, deletedAt), null);
  const deleted = markDeleted(active, "owner", deletedAt);
  assert.ok(deleted);
  for (const principal of ["other", ""]) assert.equal(restoreDocument(deleted, principal, deletedAt + 1), null);
  assert.equal(markDeleted(deleted, "owner", deletedAt + 100), null);
  assert.equal(deleted.deletedAt, deletedAt);
});

test("不正なサーバー時刻・削除時刻、未削除状態を拒否する", () => {
  for (const time of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(markDeleted(active, "owner", time), null);
  }
  assert.equal(restoreDocument(active, "owner", deletedAt), null);
  assert.equal(restoreDocument({ ...active, deletedAt }, "owner", deletedAt - 1), null);
  for (const time of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(restoreDocument({ ...active, deletedAt: time }, "owner", deletedAt), null);
    assert.equal(restoreDocument({ ...active, deletedAt }, "owner", time), null);
  }
});
