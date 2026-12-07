import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert";
import { EditOperationSession } from "../src/core/edit-operation-session.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const initial: TenoteDocument = {
  id: "1", title: "題", text: "ab😀c", updatedAt: "2026-01-01T00:00:00.000Z",
  spans: [{ start: 0, end: 2, kind: "typed", speed: "fast" },
    { start: 2, end: 5, kind: "pasted", speed: "unknown" }],
};

test("確認済みの置換は前後の属性を残し、本文と共に元に戻せる", () => {
  const session = new EditOperationSession(initial);
  const edited = session.apply(initial.text, "a日😀c", {
    start: 1, end: 2, text: "日", kind: "unknown", speed: "unknown",
  });
  deepStrictEqual(edited.spans, [
    { start: 0, end: 1, kind: "typed", speed: "fast" },
    { start: 1, end: 2, kind: "unknown", speed: "unknown" },
    { start: 2, end: 5, kind: "pasted", speed: "unknown" },
  ]);
  const pasted = session.apply(edited.text, "a日😀\n行c", {
    start: 4, end: 4, text: "\n行", kind: "pasted", speed: "unknown",
  });
  const deleted = session.apply(pasted.text, "日😀\n行c", {
    start: 0, end: 1, text: "", kind: "unknown", speed: "unknown",
  });
  deepStrictEqual(session.undo(), pasted);
  deepStrictEqual(session.undo(), edited);
  deepStrictEqual(session.undo(), initial);
  deepStrictEqual(session.redo(), edited);
  deepStrictEqual(session.redo(), pasted);
  deepStrictEqual(session.redo(), deleted);
});

test("タイトルの変更は本文と属性の編集履歴を保ち、元に戻す・やり直しでもタイトルは変わらない", () => {
  const session = new EditOperationSession(initial);
  const edited = session.apply(initial.text, "a日😀c", {
    start: 1, end: 2, text: "日", kind: "unknown", speed: "unknown",
  });
  session.rename("新しい題");
  strictEqual(session.snapshot().title, "新しい題");
  const after = session.apply(edited.text, "a日😀cd", {
    start: 5, end: 5, text: "d", kind: "typed", speed: "fast",
  });
  // 変更後に入力した内容の属性も引き継がれ、編集前の状態に戻してもタイトルは保たれる。
  strictEqual(after.title, "新しい題");
  const undone = session.undo();
  ok(undone);
  deepStrictEqual(undone, { ...edited, title: "新しい題" });
  const first = session.undo();
  ok(first);
  deepStrictEqual(first, { ...initial, title: "新しい題" });
  const redone = session.redo();
  ok(redone);
  deepStrictEqual(redone, { ...edited, title: "新しい題" });
});

test("履歴のどの状態も契約の項目だけでできており、操作の時刻や順序の記録を残さない", () => {
  const session = new EditOperationSession(initial);
  const first = session.apply(initial.text, "ab😀cd", {
    start: 5, end: 5, text: "d", kind: "typed", speed: "fast",
  });
  const second = session.apply(first.text, "ab😀d", {
    start: 4, end: 5, text: "", kind: "unknown", speed: "unknown",
  });
  const restored = session.undo();
  ok(restored);
  for (const document of [initial, first, second, restored]) {
    deepStrictEqual(Object.keys(document).sort(), ["id", "spans", "text", "title", "updatedAt"]);
    for (const span of document.spans) deepStrictEqual(Object.keys(span).sort(), ["end", "kind", "speed", "start"]);
  }
  deepStrictEqual(restored, first);
  deepStrictEqual(session.redo(), second);
});

test("不確かな変更は属性を不明にし、取り消すと元の属性に戻る", () => {
  const session = new EditOperationSession(initial);
  const edited = session.apply(initial.text, "別の本文", null);
  deepStrictEqual(edited.spans, []);
  deepStrictEqual(session.undo(), initial);
  deepStrictEqual(session.redo(), edited);
});

test("古い観測値や食い違う置換は状態とやり直し履歴を変えない", () => {
  const session = new EditOperationSession(initial);
  const edited = session.apply(initial.text, "Xab😀c", {
    start: 0, end: 0, text: "X", kind: "unknown", speed: "unknown",
  });
  session.undo();
  throws(() => session.apply("古い本文", "別", null), /一致しません/);
  throws(() => session.apply(initial.text, "異なる結果", {
    start: 0, end: 1, text: "X", kind: "typed", speed: "fast",
  }), /一致しません/);
  throws(() => session.apply(initial.text, "Xab😀c", {
    start: 0, end: 0, text: "X", kind: "pasted", speed: "fast",
  }), RangeError);
  deepStrictEqual(session.snapshot(), initial);
  deepStrictEqual(session.redo(), edited);
  strictEqual(session.redo(), null);
});

test("本文の変化がなければ新しい履歴を作らない", () => {
  const session = new EditOperationSession(initial);
  deepStrictEqual(session.apply(initial.text, initial.text, null), initial);
  strictEqual(session.undo(), null);
});

test("同じ文字列の貼り直しは入力元を更新し、属性ごと元に戻せる", () => {
  const session = new EditOperationSession(initial);
  const edited = session.apply(initial.text, initial.text, {
    start: 0, end: 2, text: "ab", kind: "pasted", speed: "unknown",
  });
  deepStrictEqual(edited.spans, [{ start: 0, end: 5, kind: "pasted", speed: "unknown" }]);
  deepStrictEqual(session.undo(), initial);
  deepStrictEqual(session.redo(), edited);
});

test("同じ文字列でも置換結果が一致しなければ拒否する", () => {
  const session = new EditOperationSession(initial);
  throws(() => session.apply(initial.text, initial.text, {
    start: 0, end: 1, text: "X", kind: "pasted", speed: "unknown",
  }), /一致しません/);
  deepStrictEqual(session.snapshot(), initial);
  strictEqual(session.undo(), null);
});
