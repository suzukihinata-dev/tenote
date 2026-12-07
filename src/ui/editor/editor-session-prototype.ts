import type { EditorState, EditorViewProps } from "../../contracts/editor.ts";
import type { TenoteDocument } from "../../contracts/document.ts";
import { EditOperationSession } from "../../core/edit-operation-session.ts";
import { CompositionTransaction } from "../../core/composition-transaction.ts";
import { createInputSpeedTracker } from "../../core/input-speed.ts";
import { createAttributeView } from "./attribute-view.ts";
import { createEditorView } from "./editor-view.ts";

/** 編集と履歴を結ぶ。変換中の文字は確定するまで文書に反映しない。 */
export function mountEditorSessionPrototype(
  root: HTMLElement, initial: EditorState,
  onChange: (document: TenoteDocument) => void, onSave: () => void,
  options: { now?: () => number } = {},
): { update(state: EditorState): void; destroy(): void } {
  let state = initial;
  let session = initial.document ? new EditOperationSession(initial.document) : null;
  let alive = true;
  let recovery = false;
  let composition: CompositionTransaction | null = null;
  let compositionTimer: ReturnType<typeof setTimeout> | null = null;
  let compositionCommittedText = "";
  const speed = createInputSpeedTracker();
  const now = options.now ?? (() => performance.now());
  const error = root.ownerDocument.createElement("p");
  error.setAttribute("role", "status");
  const display = root.ownerDocument.createElement("div");
  const props = (): EditorViewProps => ({ state, onTextChange() {}, onSave });
  const view = createEditorView(props(), { onObservedEdit(observation) {
    if (!alive || !session) return;
    if (recovery) return;
    if (composition) return;
    if (!observation.edit && observation.before === observation.after) return;
    try {
      const direct = Boolean(observation.directKey && observation.edit);
      const band = direct ? speed.recordDirectInput(now()) : (speed.reset(), "unknown" as const);
      const edit = observation.edit ? { ...observation.edit, kind: direct ? "typed" as const : observation.edit.kind, speed: band } : null;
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
    if (!alive || !session || recovery || composition) return;
    speed.reset();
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
  const onCompositionStart = (): void => {
    if (recovery || !session) return;
    speed.reset();
    try {
      if (compositionTimer !== null) {
        clearTimeout(compositionTimer);
        compositionTimer = null;
        finishComposition();
      }
      const before = session.snapshot().text;
      if (input.value !== before) throw new Error("入力欄と編集中の文書が一致しません");
      composition = new CompositionTransaction(before, input.selectionStart, input.selectionEnd);
      compositionCommittedText = "";
    } catch { enterRecovery(); }
  };
  function finishComposition(): void {
    const pending = composition;
    composition = null;
    compositionTimer = null;
    if (!alive || recovery || !session || !pending) return;
    try {
      const edit = pending.finish(input.value, compositionCommittedText);
      if (!edit) { render(); return; }
      const next = session.apply(pending.before, input.value, edit);
      state = { ...state, document: next, isDirty: true };
      error.textContent = "";
      render();
      onChange(next);
    } catch { enterRecovery(); }
  }
  const onCompositionEnd = (event: CompositionEvent): void => {
    if (!composition || recovery) return;
    compositionCommittedText = event.data;
    // compositionend の後に同じ確定文字の input が届く環境もある。
    compositionTimer = setTimeout(finishComposition, 0);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (recovery || composition || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && !(key === "y" && !event.metaKey)) return;
    event.preventDefault();
    history(key === "y" || event.shiftKey);
  };
  const onBeforeInput = (event: InputEvent): void => {
    if (recovery || composition) return;
    if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return;
    if (!event.cancelable) return;
    event.preventDefault();
    history(event.inputType === "historyRedo");
  };
  input.addEventListener("keydown", onKeyDown, true);
  input.addEventListener("beforeinput", onBeforeInput, true);
  input.addEventListener("compositionstart", onCompositionStart, true);
  input.addEventListener("compositionend", onCompositionEnd, true);
  render();
  return {
    update(next): void {
      if (!alive || recovery) return;
      // 外部の状態更新で変換途中の入力欄を上書きしない。
      if (composition) return;
      const current = session?.snapshot();
      const doc = next.document;
      if (!doc) session = null;
      else if (!current || current.id !== doc.id || current.text !== doc.text ||
        current.title !== doc.title || JSON.stringify(current.spans) !== JSON.stringify(doc.spans)) {
        session = new EditOperationSession(doc);
        speed.reset();
      }
      state = next;
      render();
    },
    destroy(): void {
      alive = false;
      if (compositionTimer !== null) clearTimeout(compositionTimer);
      input.removeEventListener("keydown", onKeyDown, true);
      input.removeEventListener("beforeinput", onBeforeInput, true);
      input.removeEventListener("compositionstart", onCompositionStart, true);
      input.removeEventListener("compositionend", onCompositionEnd, true);
      view.destroy();
      root.replaceChildren();
    },
  };
}
