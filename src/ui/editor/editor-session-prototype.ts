import type { EditorState, EditorViewProps } from "../../contracts/editor.ts";
import type { TenoteDocument } from "../../contracts/document.ts";
import { EditOperationSession } from "../../core/edit-operation-session.ts";
import { createAttributeView } from "./attribute-view.ts";
import { createEditorView } from "./editor-view.ts";

/** 試作用。未確定操作では既存 core に従い全属性が不明になる。 */
export function mountEditorSessionPrototype(
  root: HTMLElement, initial: EditorState,
  onChange: (document: TenoteDocument) => void, onSave: () => void,
): { update(state: EditorState): void; destroy(): void } {
  let state = initial;
  let session = initial.document ? new EditOperationSession(initial.document) : null;
  let alive = true;
  let recovery = false;
  const error = root.ownerDocument.createElement("p");
  error.setAttribute("role", "status");
  const display = root.ownerDocument.createElement("div");
  const props = (): EditorViewProps => ({ state, onTextChange() {}, onSave });
  const view = createEditorView(props(), { onObservedEdit(observation) {
    if (!alive || !session) return;
    if (recovery) return;
    if (!observation.edit && observation.before === observation.after) return;
    try {
      const edit = observation.edit ? { ...observation.edit, speed: "unknown" as const } : null;
      const next = session.apply(observation.before, observation.after, edit);
      state = { ...state, document: next, isDirty: true };
      if (!edit && observation.before !== observation.after) {
        error.textContent = "入力操作を特定できなかったため、入力属性を不明にしました。";
      } else error.textContent = "";
      render();
      onChange(next);
    } catch {
      // 失敗時に既存状態を再描画すると入力直後の本文が消えるため、欄を保つ。
      // 試作のため復旧中の外部更新は反映せず、利用者が本文をコピーできるようにする。
      enterRecovery();
    }
  } });
  root.replaceChildren(view.element, error, display);

  function render(): void {
    view.update(props());
    display.replaceChildren(...(state.document ? [createAttributeView(state.document)] : []));
  }
  function enterRecovery(): void {
    recovery = true;
    error.textContent = "編集内容を反映できませんでした。入力欄の本文をコピーしてください。";
    const save = view.element.querySelector<HTMLButtonElement>("button");
    if (save) save.disabled = true;
  }
  function history(redo: boolean): void {
    if (!alive || !session || recovery) return;
    const original = state;
    try {
      const next = redo ? session.redo() : session.undo();
      if (!next) return;
      state = { ...state, document: next, isDirty: true };
      error.textContent = "";
      render();
      onChange(next);
    } catch {
      // 履歴操作の通知に失敗した場合、操作直前の本文を入力欄に戻す。
      state = original;
      view.update(props());
      enterRecovery();
    }
  }
  const input = view.element.querySelector("textarea")!;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (recovery || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && !(key === "y" && !event.metaKey)) return;
    event.preventDefault();
    history(key === "y" || event.shiftKey);
  };
  const onBeforeInput = (event: InputEvent): void => {
    if (recovery) return;
    if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return;
    if (!event.cancelable) return;
    event.preventDefault();
    history(event.inputType === "historyRedo");
  };
  input.addEventListener("keydown", onKeyDown, true);
  input.addEventListener("beforeinput", onBeforeInput, true);
  render();
  return {
    update(next): void {
      if (!alive || recovery) return;
      const current = session?.snapshot();
      const doc = next.document;
      if (!doc) session = null;
      else if (!current || current.id !== doc.id || current.text !== doc.text ||
        current.title !== doc.title || JSON.stringify(current.spans) !== JSON.stringify(doc.spans)) {
        session = new EditOperationSession(doc);
      }
      state = next;
      render();
    },
    destroy(): void {
      alive = false;
      input.removeEventListener("keydown", onKeyDown, true);
      input.removeEventListener("beforeinput", onBeforeInput, true);
      view.destroy();
      root.replaceChildren();
    },
  };
}
