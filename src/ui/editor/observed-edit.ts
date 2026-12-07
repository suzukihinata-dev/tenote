import type { InputKind } from "../../contracts/document.ts";

/** 操作前の選択範囲と、操作後の文字列を比較するための観測値。 */
export interface ObservedEdit {
  before: string;
  after: string;
  selectionStart: number;
  selectionEnd: number;
  inputType: string;
  isComposing: boolean;
  isTrusted: boolean;
}

export interface ConfirmedReplacement {
  start: number;
  end: number;
  text: string;
  kind: InputKind;
}

/**
 * 選択範囲以外が変化していないことを確認し、置換を抽出する。
 * 削除範囲は方向、カーソル位置、前後の本文が一致する場合のみ確定する。
 * undo 等の操作は null を返す。
 * IME や音声入力の識別は未検証のため、貼り付け以外は不明とする。
 */
export function getConfirmedReplacement(edit: ObservedEdit): ConfirmedReplacement | null {
  const { before, after } = edit;
  let { selectionStart: start, selectionEnd: end } = edit;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > before.length) {
    return null;
  }
  const insertion = edit.inputType === "insertText" || edit.inputType === "insertFromPaste" ||
    edit.inputType === "insertCompositionText" || edit.inputType === "insertLineBreak" || edit.inputType === "insertParagraph";
  const isDeletion = edit.inputType === "deleteContentBackward" || edit.inputType === "deleteContentForward";
  if (isDeletion && start === end) {
    const removed = before.length - after.length;
    if (removed <= 0) return null;
    if (edit.inputType === "deleteContentBackward") start -= removed;
    else end += removed;
    if (start < 0 || end > before.length) return null;
  }
  const selectedDeletion = start < end && isDeletion;
  if (!insertion && !selectedDeletion) return null;
  // 同じ本文への貼り直しでも、選択範囲の入力元が変わり得る。
  if (before === after && !(edit.inputType === "insertFromPaste" && edit.isTrusted && !edit.isComposing && start < end)) return null;
  const prefix = before.slice(0, start);
  const suffix = before.slice(end);
  if (after.length < prefix.length + suffix.length || !after.startsWith(prefix) || !after.endsWith(suffix)) {
    return null;
  }
  const text = after.slice(prefix.length, after.length - suffix.length);
  if ((edit.inputType === "insertLineBreak" || edit.inputType === "insertParagraph") && text !== "\n") return null;
  if (selectedDeletion && text !== "") return null;
  return {
    start,
    end,
    text,
    kind: edit.isTrusted && !edit.isComposing && edit.inputType === "insertFromPaste" && text.length > 0
      ? "pasted"
      : "unknown",
  };
}
