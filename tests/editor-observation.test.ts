import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { Window } from "happy-dom";
import { createEditorView, type EditorObservation } from "../src/ui/editor/editor-view.ts";
import type { EditorViewProps } from "../src/contracts/editor.ts";

const doc = { id: "d", title: "", text: "abc", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
test("入力前後を観測し、合成された入力元を推測しない", async () => {
  const win = new Window();
  const previous = globalThis.document;
  Object.defineProperty(globalThis, "document", { value: win.document, configurable: true, writable: true });
  try {
    const observed: EditorObservation[] = [];
    const texts: string[] = [];
    const props: EditorViewProps = { state: { document: doc, isDirty: false, saveStatus: "idle" }, onTextChange: (text) => texts.push(text), onSave() {} };
    const view = createEditorView(props, { onObservedEdit: (item) => observed.push(item) });
    const field = view.element.querySelector("textarea")!;
    field.setSelectionRange(1, 2);
    field.dispatchEvent(new win.InputEvent("beforeinput", { inputType: "insertFromPaste" }) as unknown as Event);
    field.value = "a日本c";
    field.dispatchEvent(new win.InputEvent("input", { inputType: "insertFromPaste" }) as unknown as Event);
    deepStrictEqual(observed[0], { before: "abc", after: "a日本c", edit: { start: 1, end: 2, text: "日本", kind: "unknown" }, inputType: "insertFromPaste", isComposing: false, isTrusted: false });
    deepStrictEqual(texts, ["a日本c"]);
    field.value = "変更";
    field.dispatchEvent(new win.InputEvent("input", { inputType: "historyUndo" }) as unknown as Event);
    strictEqual(observed[1].before, "a日本c");
    strictEqual(observed[1].edit, null);
    strictEqual(observed[1].inputType, "historyUndo");
    view.update({ ...props, state: { ...props.state, document: { ...doc, id: "other", text: "別" } } });
    field.value = "追加";
    field.dispatchEvent(new win.InputEvent("input", { inputType: "insertText", isComposing: true }) as unknown as Event);
    strictEqual(observed[2].before, "別");
    strictEqual(observed[2].isComposing, true);
    strictEqual(observed[2].edit, null);
    view.destroy();
    field.dispatchEvent(new win.InputEvent("input", { inputType: "insertText" }) as unknown as Event);
    strictEqual(observed.length, 3);
  } finally {
    Object.defineProperty(globalThis, "document", { value: previous, configurable: true, writable: true });
    await win.happyDOM.close();
  }
});
