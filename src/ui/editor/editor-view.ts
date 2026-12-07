import type { EditorViewProps } from "../../contracts/editor.ts";
import { getConfirmedReplacement, type ConfirmedReplacement } from "./observed-edit.ts";
import { createTextExportButton } from "./text-export.ts";

export interface EditorObservation {
  before: string;
  after: string;
  edit: ConfirmedReplacement | null;
  inputType: string;
  isComposing: boolean;
  isTrusted: boolean;
  /** 直前の信頼済みキー操作と確定入力が一致した場合のみ設定する。 */
  directKey?: string;
}

/** 操作を観測する場合、onTextChange は二重適用を避けるため通知用途にとどめる。 */
export interface EditorViewOptions {
  onObservedEdit?(observation: EditorObservation): void;
}

/** 本文の入力欄。保存や文書の生成は呼び出し側が担当する。 */
export function createEditorView(initialProps: EditorViewProps, options: EditorViewOptions = {}): {
  element: HTMLElement;
  update(props: EditorViewProps): void;
  destroy(): void;
} {
  let props = initialProps;
  let reflectedText = initialProps.state.document?.text ?? "";
  let pending: { before: string; start: number; end: number; inputType: string; isComposing: boolean; isTrusted: boolean } | null = null;
  let directKey: string | null = null;
  const element = document.createElement("section");
  const label = document.createElement("label");
  const textarea = document.createElement("textarea");
  label.textContent = "本文";
  textarea.setAttribute("aria-label", "本文");
  textarea.rows = 15;
  // ラベルを入力欄の上に置く。インラインのままだと後続のボタンが入力欄に重なる。
  label.style.display = "grid";
  label.style.gap = ".25rem";
  textarea.style.width = "100%";
  textarea.style.boxSizing = "border-box";
  textarea.style.font = "inherit";
  label.append(textarea);
  const saveButton = document.createElement("button");
  saveButton.type = "button";
  saveButton.textContent = "保存";
  const exportButton = createTextExportButton(initialProps.state.document);
  element.append(label, saveButton, exportButton.element);

  const onBeforeInput = (event: InputEvent): void => {
    pending = textarea.value === reflectedText ? {
      before: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd,
      inputType: event.inputType, isComposing: event.isComposing, isTrusted: event.isTrusted,
    } : null;
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    directKey = event.isTrusted && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
      /^[\x20-\x7e]$/.test(event.key) ? event.key : null;
  };
  const clearDirectKey = (): void => { directKey = null; };
  const onInput = (event: Event): void => {
    const input = "inputType" in event ? event as InputEvent : null;
    const before = reflectedText;
    const after = textarea.value;
    const captured = pending;
    pending = null;
    const inputType = input?.inputType ?? "";
    const matches = captured !== null && captured.before === before && captured.inputType === inputType;
    const composing = Boolean(input?.isComposing || (matches && captured.isComposing));
    const trusted = Boolean(event.isTrusted && matches && captured.isTrusted);
    const edit = matches ? getConfirmedReplacement({ before, after, selectionStart: captured.start,
      selectionEnd: captured.end, inputType, isComposing: composing, isTrusted: trusted }) : null;
    const key = trusted && !composing && inputType === "insertText" && directKey !== null &&
      input?.data === directKey && edit?.text === directKey ? directKey : null;
    directKey = null;
    reflectedText = after;
    if (props.state.document) exportButton.update({ ...props.state.document, text: after });
    options.onObservedEdit?.({ before, after, edit, inputType, isComposing: composing, isTrusted: trusted,
      ...(key ? { directKey: key } : {}) });
    props.onTextChange(after);
  };
  const onSave = (): void => props.onSave();
  textarea.addEventListener("input", onInput);
  textarea.addEventListener("beforeinput", onBeforeInput);
  textarea.addEventListener("keydown", onKeyDown);
  textarea.addEventListener("keyup", clearDirectKey);
  textarea.addEventListener("blur", clearDirectKey);
  textarea.addEventListener("compositionstart", clearDirectKey);
  saveButton.addEventListener("click", onSave);

  function update(nextProps: EditorViewProps): void {
    if (props.state.document?.id !== nextProps.state.document?.id ||
        reflectedText !== (nextProps.state.document?.text ?? "")) {
      pending = null;
    }
    props = nextProps;
    const currentDocument = props.state.document;
    exportButton.update(currentDocument);
    textarea.disabled = currentDocument === null;
    saveButton.disabled = currentDocument === null || props.state.saveStatus === "saving";
    const text = currentDocument?.text ?? "";
    reflectedText = text;
    // 同じ値を再代入すると選択範囲や IME の変換を妨げる場合がある。
    if (textarea.value !== text) textarea.value = text;
  }

  update(initialProps);
  return {
    element,
    update,
    destroy(): void {
      textarea.removeEventListener("input", onInput);
      textarea.removeEventListener("beforeinput", onBeforeInput);
      textarea.removeEventListener("keydown", onKeyDown);
      textarea.removeEventListener("keyup", clearDirectKey);
      textarea.removeEventListener("blur", clearDirectKey);
      textarea.removeEventListener("compositionstart", clearDirectKey);
      saveButton.removeEventListener("click", onSave);
      exportButton.destroy();
      element.remove();
    },
  };
}
