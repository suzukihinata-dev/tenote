import type { SpeedBand } from "../../contracts/document.ts";
import type { EditorViewProps } from "../../contracts/editor.ts";
import { getConfirmedReplacement, type ConfirmedReplacement } from "./observed-edit.ts";
import { getAttributeSegments } from "./attribute-view.ts";
import { ATTRIBUTE_TEXT_COLOR, attributeToneClass, findAttributeCategory } from "./attribute-style.ts";
import { createAttributeToggle } from "./attribute-toggle.ts";
import type { AttributeColorStorage } from "./attribute-preference.ts";
import { createTextExportButton } from "./text-export.ts";
import { createCompositionSpeedTracker, isCompositionCharacterKey } from "../../core/input-speed.ts";

export interface EditorObservation {
  before: string;
  after: string;
  edit: ConfirmedReplacement | null;
  inputType: string;
  isComposing: boolean;
  isTrusted: boolean;
  compositionSpeed?: SpeedBand;
  /** 直前の信頼済みキー操作と確定入力が一致した場合のみ設定する。 */
  directKey?: string;
}

/** 操作を観測する場合、onTextChange は二重適用を避けるため通知用途にとどめる。 */
export interface EditorViewOptions {
  now?: () => number;
  onObservedEdit?(observation: EditorObservation): void;
  /** 入力の色の切り替えの保存先。省略すると localStorage。 */
  attributeColorStorage?: AttributeColorStorage | null;
}

/** 本文欄とラベルを結ぶ ID。同じ画面に複数の編集画面があっても重ならないようにする。 */
let editorCount = 0;

/** 本文の入力欄。保存や文書の生成は呼び出し側が担当する。 */
export function createEditorView(initialProps: EditorViewProps, options: EditorViewOptions = {}): {
  element: HTMLElement;
  update(props: EditorViewProps): void;
  finishCompositionSpeed(time: number, committed: boolean): SpeedBand;
  prepareNextComposition(time: number): void;
  resetCompositionSpeed(): void;
  destroy(): void;
} {
  let props = initialProps;
  let reflectedText = initialProps.state.document?.text ?? "";
  let pending: { before: string; start: number; end: number; inputType: string; isComposing: boolean; isTrusted: boolean } | null = null;
  let compositionBase: { document: NonNullable<EditorViewProps["state"]["document"]>; start: number; end: number } | null = null;
  let compositionSpeed: SpeedBand = "unknown";
  let lastPrintableKeyTime: number | null = null;
  let lastKeyWasPrintable = false;
  const compositionSpeedTracker = createCompositionSpeedTracker();
  const now = options.now ?? (() => performance.now());
  let directKey: string | null = null;
  const element = document.createElement("section");
  const label = document.createElement("label");
  const textarea = document.createElement("textarea");
  const textSurface = document.createElement("span");
  const colorLayer = document.createElement("span");
  // ラベルは入力の色の切り替えと同じ行に置く。切り替えのボタンをラベルの中に入れると、
  // ラベルを押したときにボタンが押されてしまうため、本文欄とは ID で結ぶ。
  textarea.id = `tenote-body-${++editorCount}`;
  label.htmlFor = textarea.id;
  label.textContent = "本文";
  textarea.setAttribute("aria-label", "本文");
  textarea.rows = 15;
  textSurface.className = "editor-text-surface";
  textSurface.style.position = "relative";
  textSurface.style.display = "block";
  // 本文欄をブロックにして、下に行の余白を作らない。余白があると色の層（枠いっぱいに重ねる）が本文欄より高くなり、
  // 長い本文を最後までスクロールしたときに色の層だけ手前で止まり、色の文字とカーソルがずれる。
  textarea.style.display = "block";
  textarea.style.padding = "var(--editor-padding, 2px)";
  textarea.style.width = "100%";
  textarea.style.boxSizing = "border-box";
  textarea.style.font = "inherit";
  textarea.style.position = "relative";
  textarea.style.zIndex = "1";
  textarea.style.color = "transparent";
  textarea.style.caretColor = "#1c2630";
  textarea.style.backgroundColor = "transparent";
  textarea.style.webkitTextFillColor = "transparent";
  colorLayer.setAttribute("aria-hidden", "true");
  colorLayer.dataset.attributeColorLayer = "";
  colorLayer.style.position = "absolute";
  colorLayer.style.inset = "0";
  colorLayer.style.overflow = "hidden";
  colorLayer.style.pointerEvents = "none";
  colorLayer.style.whiteSpace = "pre-wrap";
  colorLayer.style.overflowWrap = "break-word";
  colorLayer.style.font = "inherit";
  // 本文欄と同じ内側の余白（アプリでは CSS の --editor-padding。指定がなければ textarea の既定の 2px）。
  colorLayer.style.padding = "var(--editor-padding, 2px)";
  colorLayer.style.lineHeight = "normal";
  colorLayer.style.tabSize = "8";
  // 色を付けない文字（速度や入力元を測れなかった文字）と貼り付けの文字は、本文の色で描く。
  colorLayer.style.color = ATTRIBUTE_TEXT_COLOR;
  colorLayer.style.border = "1px solid transparent";
  colorLayer.style.boxSizing = "border-box";
  colorLayer.style.zIndex = "0";
  textSurface.append(colorLayer, textarea);
  /** 単色では色の層を隠し、本文欄の文字を通常の色で見せる。本文欄の値・選択範囲・変換中の文字には触れない。 */
  const applyColorMode = (on: boolean): void => {
    textarea.style.color = on ? "transparent" : ATTRIBUTE_TEXT_COLOR;
    textarea.style.webkitTextFillColor = on ? "transparent" : ATTRIBUTE_TEXT_COLOR;
    colorLayer.style.visibility = on ? "visible" : "hidden";
  };
  // 本文欄の右上（「本文」のラベルと同じ行の右側）に、入力の色の切り替えを置く。本文の下には範囲の一覧を出さない。
  // 読み上げの名前は既定の「入力の色」のままにし、同じ画面のプレビューの切り替えには別の名前を付けて区別する
  // （src/ui/app.ts）。本文欄の名前「本文」を他の部品の名前に含めると、音声での操作で「本文」が本文欄に決まらなくなる。
  const toggle = createAttributeToggle({
    context: "editor", target: textSurface, lead: label,
    source: () => props.state.document ?? { text: "", spans: [] },
    onChange: applyColorMode,
    ...(options.attributeColorStorage !== undefined ? { storage: options.attributeColorStorage } : {}),
  });
  applyColorMode(toggle.isOn());
  const saveButton = document.createElement("button");
  saveButton.type = "button";
  saveButton.dataset.editorSave = "";
  saveButton.textContent = "保存";
  const exportButton = createTextExportButton(initialProps.state.document);
  element.append(toggle.element, textSurface, saveButton, exportButton.element);

  const onBeforeInput = (event: InputEvent): void => {
    pending = textarea.value === reflectedText ? {
      before: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd,
      inputType: event.inputType, isComposing: event.isComposing, isTrusted: event.isTrusted,
    } : null;
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const time = now();
    const printableCompositionKey = event.isTrusted && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
      isCompositionCharacterKey(event.key);
    lastKeyWasPrintable = printableCompositionKey;
    if (printableCompositionKey) {
      lastPrintableKeyTime = time;
      if (compositionBase) compositionSpeedTracker.record(time);
    }
    if (compositionBase && event.isTrusted && (event.key === "Process" || event.key === "Unidentified") && /^Key[A-Z]$/.test(event.code)) {
      compositionSpeedTracker.unavailable();
    }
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
    if (!compositionBase) lastPrintableKeyTime = null;
    reflectedText = after;
    if (compositionBase && inputType === "insertCompositionText") {
      const { document: base, start, end } = compositionBase;
      const prefix = base.text.slice(0, start);
      const suffix = base.text.slice(end);
      if (after.length >= prefix.length + suffix.length && after.startsWith(prefix) && after.endsWith(suffix)) {
        const insertedEnd = after.length - suffix.length;
        const delta = insertedEnd - end;
        const spans = [] as typeof base.spans;
        for (const span of base.spans) {
          const leftEnd = Math.min(span.end, start);
          if (span.start < leftEnd) spans.push({ ...span, end: leftEnd });
          const rightStart = Math.max(span.start, end);
          if (span.end > rightStart) spans.push({ ...span, start: rightStart + delta, end: span.end + delta });
        }
        if (insertedEnd > start) spans.push({ start, end: insertedEnd, kind: "ime", speed: compositionSpeed });
        renderColorLayer({ ...base, text: after, spans });
      } else {
        // 変換範囲を確定できない場合は、本文を推測せず全体を不明色で見せる。
        renderColorLayer({ ...base, text: after, spans: [] });
      }
    }
    if (props.state.document) exportButton.update({ ...props.state.document, text: after });
    options.onObservedEdit?.({ before, after, edit, inputType, isComposing: composing, isTrusted: trusted,
      ...(compositionBase ? { compositionSpeed } : {}),
      ...(key ? { directKey: key } : {}) });
    props.onTextChange(after);
  };
  const onSave = (): void => props.onSave();
  const onCompositionStart = (): void => {
    const current = props.state.document;
    if (!current || textarea.value !== current.text) return;
    compositionBase = { document: current, start: textarea.selectionStart, end: textarea.selectionEnd };
    const time = now();
    const firstKeyTime = lastPrintableKeyTime !== null && time >= lastPrintableKeyTime && time - lastPrintableKeyTime < 500
      ? lastPrintableKeyTime : undefined;
    compositionSpeedTracker.start(firstKeyTime);
    compositionSpeed = "unknown";
    lastPrintableKeyTime = null;
  };
  const syncColorLayerScroll = (): void => {
    colorLayer.scrollTop = textarea.scrollTop;
    colorLayer.scrollLeft = textarea.scrollLeft;
  };
  const renderColorLayer = (documentData: NonNullable<EditorViewProps["state"]["document"]> | null): void => {
    colorLayer.replaceChildren();
    if (!documentData || documentData.text.length === 0) return;
    const mirrorStyle = textarea.ownerDocument.defaultView?.getComputedStyle(textarea);
    if (mirrorStyle) {
      for (const property of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing",
        "wordSpacing", "textIndent", "textTransform", "tabSize", "paddingTop", "paddingRight", "paddingBottom",
        "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"] as const) {
        colorLayer.style[property] = mirrorStyle[property];
      }
    }
    // 色は CSS のクラスで付け、祖先（本文欄の枠）の data-attribute-colors が "on" のときだけ見せる。
    // 貼り付けは色の層の背景のハイライトと下線で示す。本文欄は透明なので透けて見える。
    for (const segment of getAttributeSegments(documentData)) {
      const text = document.createElement("span");
      text.className = attributeToneClass(findAttributeCategory(segment.kind, segment.speed).tone);
      text.textContent = segment.text;
      colorLayer.append(text);
    }
    syncColorLayerScroll();
  };
  textarea.addEventListener("input", onInput);
  textarea.addEventListener("beforeinput", onBeforeInput);
  textarea.addEventListener("keydown", onKeyDown);
  textarea.addEventListener("keyup", clearDirectKey);
  textarea.addEventListener("blur", clearDirectKey);
  textarea.addEventListener("compositionstart", clearDirectKey);
  textarea.addEventListener("compositionstart", onCompositionStart);
  textarea.addEventListener("scroll", syncColorLayerScroll);
  saveButton.addEventListener("click", onSave);

  function update(nextProps: EditorViewProps): void {
    if (props.state.document?.id !== nextProps.state.document?.id) compositionSpeedTracker.reset();
    if (props.state.document?.id !== nextProps.state.document?.id ||
        reflectedText !== (nextProps.state.document?.text ?? "")) {
      pending = null;
    }
    props = nextProps;
    const currentDocument = props.state.document;
    compositionBase = null;
    compositionSpeed = "unknown";
    exportButton.update(currentDocument);
    renderColorLayer(currentDocument);
    // 「詳しく」が開いている間だけ、範囲ごとの表示を編集に合わせる（変わった範囲の項目だけを差し替え、スクロール位置を保つ）。
    toggle.refresh();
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
    finishCompositionSpeed(time, committed): SpeedBand {
      if (!committed) { compositionSpeedTracker.cancel(); return "unknown"; }
      return compositionSpeedTracker.commit(time);
    },
    prepareNextComposition(time): void {
      if (lastKeyWasPrintable && lastPrintableKeyTime !== null && time >= lastPrintableKeyTime && time - lastPrintableKeyTime < 50) {
        compositionSpeedTracker.removeLast();
      } else lastPrintableKeyTime = null;
    },
    resetCompositionSpeed(): void { compositionSpeedTracker.reset(); },
    destroy(): void {
      textarea.removeEventListener("input", onInput);
      textarea.removeEventListener("beforeinput", onBeforeInput);
      textarea.removeEventListener("keydown", onKeyDown);
      textarea.removeEventListener("keyup", clearDirectKey);
      textarea.removeEventListener("blur", clearDirectKey);
      textarea.removeEventListener("compositionstart", clearDirectKey);
      textarea.removeEventListener("compositionstart", onCompositionStart);
      textarea.removeEventListener("scroll", syncColorLayerScroll);
      saveButton.removeEventListener("click", onSave);
      exportButton.destroy();
      toggle.destroy();
      element.remove();
    },
  };
}
