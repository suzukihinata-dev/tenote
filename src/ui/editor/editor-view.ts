import type { EditorViewProps } from "../../contracts/editor.ts";

/** 本文の入力欄。保存や文書の生成は呼び出し側が担当する。 */
export function createEditorView(initialProps: EditorViewProps): {
  element: HTMLElement;
  update(props: EditorViewProps): void;
  destroy(): void;
} {
  let props = initialProps;
  const element = document.createElement("section");
  const label = document.createElement("label");
  const textarea = document.createElement("textarea");
  label.textContent = "本文";
  textarea.setAttribute("aria-label", "本文");
  textarea.rows = 15;
  label.append(textarea);
  const saveButton = document.createElement("button");
  saveButton.type = "button";
  saveButton.textContent = "保存";
  element.append(label, saveButton);

  const onInput = (): void => props.onTextChange(textarea.value);
  const onSave = (): void => props.onSave();
  textarea.addEventListener("input", onInput);
  saveButton.addEventListener("click", onSave);

  function update(nextProps: EditorViewProps): void {
    props = nextProps;
    const currentDocument = props.state.document;
    textarea.disabled = currentDocument === null;
    saveButton.disabled = currentDocument === null || props.state.saveStatus === "saving";
    const text = currentDocument?.text ?? "";
    // 同じ値を再代入すると選択範囲や IME の変換を妨げる場合がある。
    if (textarea.value !== text) textarea.value = text;
  }

  update(initialProps);
  return {
    element,
    update,
    destroy(): void {
      textarea.removeEventListener("input", onInput);
      saveButton.removeEventListener("click", onSave);
      element.remove();
    },
  };
}
