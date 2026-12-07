import assert from "node:assert/strict";
import test from "node:test";
import { getConfirmedReplacement, type ObservedEdit } from "../src/ui/editor/observed-edit.ts";

const base: ObservedEdit = {
  before: "A😀B", after: "A貼\n付B", selectionStart: 1, selectionEnd: 3,
  inputType: "insertFromPaste", isComposing: false, isTrusted: true,
};

test("選択範囲への複数行貼り付けを UTF-16 単位で特定する", () => {
  assert.deepEqual(getConfirmedReplacement(base), { start: 1, end: 3, text: "貼\n付", kind: "pasted" });
});

test("IME・合成イベント・通常入力の入力元を推測しない", () => {
  for (const edit of [
    { ...base, isComposing: true }, { ...base, isTrusted: false },
    { ...base, inputType: "insertText" }, { ...base, inputType: "insertCompositionText" },
  ]) assert.equal(getConfirmedReplacement(edit)?.kind, "unknown");
});

test("前後の一致しない操作、範囲不正、undo、選択のない削除は確定しない", () => {
  for (const edit of [
    { ...base, after: "X貼\n付B" }, { ...base, selectionEnd: 99 },
    { ...base, selectionStart: 1.5 }, { ...base, inputType: "historyUndo" },
    { ...base, selectionEnd: 1, inputType: "deleteContentBackward" },
    { ...base, after: base.before, isTrusted: false },
  ]) assert.equal(getConfirmedReplacement(edit), null);
});

test("同じ文字列の信頼された貼り直しを入力元の変更として検出する", () => {
  assert.deepEqual(getConfirmedReplacement({ ...base, after: base.before }),
    { start: 1, end: 3, text: "😀", kind: "pasted" });
  assert.equal(getConfirmedReplacement({ ...base, after: base.before, isComposing: true }), null);
});

test("選択範囲の削除を扱う", () => {
  assert.deepEqual(getConfirmedReplacement({ ...base, after: "AB", inputType: "deleteContentBackward" }),
    { start: 1, end: 3, text: "", kind: "unknown" });
});

test("改行だけの挿入・置換を特定し、前後の文字を変更する操作は拒否する", () => {
  const edit = { ...base, before: "前後", after: "前\n後", selectionStart: 1, selectionEnd: 1, inputType: "insertLineBreak" };
  assert.deepEqual(getConfirmedReplacement(edit), { start: 1, end: 1, text: "\n", kind: "unknown" });
  assert.equal(getConfirmedReplacement({ ...edit, after: "前異常後" }), null);
});

test("カーソルからの削除を本文と方向が一致するときのみ確定する", () => {
  assert.deepEqual(getConfirmedReplacement({ ...base, after: "AB", selectionStart: 3, selectionEnd: 3, inputType: "deleteContentBackward" }),
    { start: 1, end: 3, text: "", kind: "unknown" });
  assert.deepEqual(getConfirmedReplacement({ ...base, after: "AB", selectionStart: 1, selectionEnd: 1, inputType: "deleteContentForward" }),
    { start: 1, end: 3, text: "", kind: "unknown" });
  assert.equal(getConfirmedReplacement({ ...base, after: "A😀", selectionStart: 3, selectionEnd: 3, inputType: "deleteContentBackward" }), null);
});
