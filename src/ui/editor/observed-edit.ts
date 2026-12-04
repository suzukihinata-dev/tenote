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
 * 単一文字削除・undo 等は選択範囲から確定できないため null を返す。
 * IME や音声入力の識別は未検証のため、貼り付け以外は不明とする。
 */
export function getConfirmedReplacement(edit: ObservedEdit): ConfirmedReplacement | null {
  const { before, after, selectionStart: start, selectionEnd: end } = edit;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > before.length) {
    return null;
  }
  const insertion = edit.inputType === "insertText" || edit.inputType === "insertFromPaste" ||
    edit.inputType === "insertCompositionText";
  const selectedDeletion = start < end && (edit.inputType === "deleteContentBackward" || edit.inputType === "deleteContentForward");
  if (!insertion && !selectedDeletion) return null;
  // 変更がない場合は何も確定せず、選択範囲だけに依存しない。
  if (before === after) return null;
  const prefix = before.slice(0, start);
  const suffix = before.slice(end);
  if (after.length < prefix.length + suffix.length || !after.startsWith(prefix) || !after.endsWith(suffix)) {
    return null;
  }
  const text = after.slice(prefix.length, after.length - suffix.length);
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
