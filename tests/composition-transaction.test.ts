import { test } from "node:test";
import { deepStrictEqual, strictEqual, throws } from "node:assert";
import { CompositionTransaction } from "../src/core/composition-transaction.ts";
import { EditOperationSession } from "../src/core/edit-operation-session.ts";

test("変換確定は選択範囲だけを置換し、前後の属性と履歴を保つ", () => {
  const original = { id: "1", title: "", text: "前かな後", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
    { start: 0, end: 1, kind: "typed" as const, speed: "fast" as const },
    { start: 1, end: 3, kind: "pasted" as const, speed: "unknown" as const },
    { start: 3, end: 4, kind: "typed" as const, speed: "slow" as const },
  ] };
  const transaction = new CompositionTransaction(original.text, 1, 3);
  const edit = transaction.finish("前仮名後")!;
  const session = new EditOperationSession(original);
  const result = session.apply(original.text, "前仮名後", edit);
  deepStrictEqual(result.spans, [
    original.spans[0], { start: 1, end: 3, kind: "ime", speed: "unknown" }, original.spans[2],
  ]);
  deepStrictEqual(session.undo(), original);
  deepStrictEqual(session.redo(), result);
});

test("変換取消しは変更せず、範囲外の変更を推測しない", () => {
  const transaction = new CompositionTransaction("前後", 1, 1);
  strictEqual(transaction.finish("前後"), null);
  throws(() => transaction.finish("別の文"));
  throws(() => new CompositionTransaction("前後", 3, 3));
  const selection = new CompositionTransaction("前かな後", 1, 3);
  strictEqual(selection.finish("前かな後", ""), null);
  deepStrictEqual(selection.finish("前かな後", "かな"),
    { start: 1, end: 3, text: "かな", kind: "ime", speed: "unknown" });
});

test("日本語変換で計測した速度を確定範囲に保存する", () => {
  const edit = new CompositionTransaction("前後", 1, 1).finish("前かな後", "かな", "medium");
  deepStrictEqual(edit, { start: 1, end: 1, text: "かな", kind: "ime", speed: "medium" });
  const session = new EditOperationSession({ id: "2", title: "", text: "前後", updatedAt: "2026-01-01T00:00:00.000Z", spans: [] });
  const result = session.apply("前後", "前かな後", edit!);
  deepStrictEqual(result.spans, [{ start: 1, end: 3, kind: "ime", speed: "medium" }]);
  deepStrictEqual(session.undo()?.text, "前後");
  deepStrictEqual(session.redo()?.spans, result.spans);
});
