import type { EditorState, EditorViewProps } from "../../contracts/editor.ts";
import type { TenoteDocument } from "../../contracts/document.ts";
import { EditOperationSession } from "../../core/edit-operation-session.ts";
import { CompositionTransaction } from "../../core/composition-transaction.ts";
import { createInputSpeedTracker } from "../../core/input-speed.ts";
import { createAttributeDetails } from "./attribute-view.ts";
import type { AttributeColorStorage } from "./attribute-preference.ts";
import { createEditorView } from "./editor-view.ts";

export interface EditorSessionOptions {
  now?: () => number;
  /**
   * 入力の特徴を別の画面（アプリの「入力の特徴」）にも表示する場合の表示先。中身は本文欄の「詳しく」と同じ部品。
   * 省略しても本文の下には一覧を出さない（範囲ごとの表示は本文欄の右上の「詳しく」で確かめる）。
   */
  attributeRoot?: HTMLElement;
  /** 入力の色の切り替えの保存先。省略すると localStorage。 */
  attributeColorStorage?: AttributeColorStorage | null;
  /** 呼び出し側が用意した保存操作など。本文と入力欄の操作の直後に置く。 */
  controls?: HTMLElement;
  /** 編集内容を反映できなくなったときに呼ぶ。呼び出し側は保存を禁じる。 */
  onRecovery?: () => void;
}

/**
 * 編集と履歴を結ぶ。変換中の文字は確定するまで文書に反映しない。
 * タイトルと本文を編集し、変更を文書全体で通知する。保存は呼び出し側が担う。
 */
export function mountEditorSessionPrototype(
  root: HTMLElement, initial: EditorState,
  onChange: (document: TenoteDocument) => void, onSave: () => void,
  options: EditorSessionOptions = {},
): { update(state: EditorState): void; inRecovery(): boolean; destroy(): void } {
  let state = initial;
  let session = initial.document ? new EditOperationSession(initial.document) : null;
  let alive = true;
  let recovery = false;
  let composition: CompositionTransaction | null = null;
  let compositionTimer: ReturnType<typeof setTimeout> | null = null;
  let compositionCommittedText = "";
  let compositionCommitTime = 0;
  const speed = createInputSpeedTracker();
  const now = options.now ?? (() => performance.now());
  const dom = root.ownerDocument;
  const titleLabel = dom.createElement("label");
  titleLabel.textContent = "タイトル";
  const titleField = dom.createElement("input");
  titleField.type = "text";
  titleField.setAttribute("aria-label", "タイトル");
  titleField.style.font = "inherit";
  titleField.value = initial.document?.title ?? "";
  // ラベルを入力欄の上に置く。
  titleLabel.style.display = "grid";
  titleLabel.style.gap = ".25rem";
  titleLabel.append(titleField);
  const error = dom.createElement("p");
  error.setAttribute("role", "status");
  const attributeRoot = options.attributeRoot ?? null;
  const props = (): EditorViewProps => ({ state, onTextChange() {}, onSave });
  const colorStorage = options.attributeColorStorage !== undefined ? { attributeColorStorage: options.attributeColorStorage } : {};
  const view = createEditorView(props(), { now, ...colorStorage, onObservedEdit(observation) {
    if (!alive || !session) return;
    if (recovery) return;
    if (composition) {
      return;
    }
    if (!observation.edit && observation.before === observation.after) return;
    try {
      view.resetCompositionSpeed();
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
  const onTitleInput = (): void => {
    if (!alive || !session || recovery) return;
    // タイトルは本文と属性の編集履歴に含めない。元に戻す・やり直しの対象にもしない。
    session.rename(titleField.value);
    const renamed = session.snapshot();
    state = { ...state, document: renamed, isDirty: true };
    view.update(props());
    onChange(renamed);
  };
  titleField.addEventListener("input", onTitleInput);
  // タイトルは本文の上に、呼び出し側が用意した保存操作は本文と入力欄の操作の下に置き、同じ枠にまとめる。
  view.element.prepend(titleLabel);
  if (options.controls) view.element.append(options.controls);
  root.replaceChildren(view.element, error);

  /** アプリの「入力の特徴」画面の中身。本文欄の「詳しく」と同じ部品に見出しを付ける。 */
  function attributeScreen(current: TenoteDocument): HTMLElement {
    const section = dom.createElement("section");
    const title = dom.createElement("h2");
    title.textContent = "入力の特徴";
    section.append(title, createAttributeDetails(dom, current));
    return section;
  }
  function render(): void {
    const current = state.document;
    // 同じ値を再代入すると入力中の変換やカーソルを妨げるため、変わったときだけ合わせる。
    if (current && titleField.value !== current.title) titleField.value = current.title;
    view.update(props());
    attributeRoot?.replaceChildren(...(current ? [attributeScreen(current)] : []));
  }
  function enterRecovery(): void {
    recovery = true;
    error.textContent = "編集内容を反映できませんでした。入力欄の本文をコピーしてください。";
    // 最初のボタンは入力の色の切り替えなので、編集画面自身の保存ボタンを名指しで止める。
    const save = view.element.querySelector<HTMLButtonElement>("[data-editor-save]");
    if (save) save.disabled = true;
    options.onRecovery?.();
  }
  function history(redo: boolean): void {
    if (!alive || !session || recovery || composition) return;
    speed.reset();
    view.resetCompositionSpeed();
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
        view.prepareNextComposition(compositionCommitTime);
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
      const speedBand = view.finishCompositionSpeed(compositionCommitTime, Boolean(edit && edit.text));
      if (!edit) { render(); return; }
      edit.speed = speedBand;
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
    compositionCommitTime = now();
    // compositionend の後に同じ確定文字の input が届く環境もある。
    compositionTimer = setTimeout(finishComposition, 0);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    // 確定の直後に別のキー操作が来たら、確定を先に反映してから次の入力を扱う。
    // 待っている間の入力は確定文字に含まれ、直接入力として扱われなくなる。
    if (composition !== null && compositionTimer !== null && event.isTrusted && !event.isComposing) {
      clearTimeout(compositionTimer);
      finishComposition();
    }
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
        JSON.stringify(current.spans) !== JSON.stringify(doc.spans)) {
        session = new EditOperationSession(doc);
        speed.reset();
        view.resetCompositionSpeed();
      } else if (current.title !== doc.title) session?.rename(doc.title);
      state = next;
      render();
    },
    inRecovery(): boolean { return recovery; },
    destroy(): void {
      alive = false;
      if (compositionTimer !== null) clearTimeout(compositionTimer);
      titleField.removeEventListener("input", onTitleInput);
      input.removeEventListener("keydown", onKeyDown, true);
      input.removeEventListener("beforeinput", onBeforeInput, true);
      input.removeEventListener("compositionstart", onCompositionStart, true);
      input.removeEventListener("compositionend", onCompositionEnd, true);
      view.destroy();
      attributeRoot?.replaceChildren();
      root.replaceChildren();
    },
  };
}
