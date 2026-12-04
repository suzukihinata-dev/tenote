import { createEditorView } from "../src/ui/editor/editor-view.ts";
import type { EditorViewProps } from "../src/contracts/editor.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const result = document.querySelector<HTMLElement>("#result")!;
const calls: string[] = [];
const documentData: TenoteDocument = {
  id: "1", title: "", text: "abc", spans: [], updatedAt: "2026-01-01T00:00:00.000Z",
};
const props = (doc: TenoteDocument | null): EditorViewProps => ({
  state: { document: doc, saveStatus: "idle", isDirty: false },
  onTextChange: (text) => calls.push(text),
  onSave: () => {},
});
function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}
try {
  const view = createEditorView(props(documentData));
  document.body.append(view.element);
  const textarea = view.element.querySelector("textarea")!;
  assert(textarea.value === "abc" && !textarea.disabled, "initial document");
  textarea.focus();
  textarea.setSelectionRange(1, 2);
  assert(document.execCommand("insertText", false, "日本語"), "insertText supported");
  assert(textarea.value === "a日本語c" && calls.at(-1) === "a日本語c", "replace and notify");
  textarea.setSelectionRange(2, 2);
  view.update(props({ ...documentData, text: textarea.value }));
  assert(textarea.selectionStart === 2 && textarea.selectionEnd === 2, "selection survives matching update");
  view.update(props(null));
  assert(textarea.disabled && textarea.value === "", "no document disables input");
  view.update(props({ ...documentData, text: "別文書" }));
  assert(!textarea.disabled && textarea.value === "別文書", "switch document");
  const callCount = calls.length;
  view.destroy();
  textarea.dispatchEvent(new Event("input"));
  assert(!view.element.isConnected && calls.length === callCount, "destroy removes listener and element");
  result.textContent = "PASS: 6 checks";
} catch (error) {
  result.textContent = `FAIL: ${String(error)}`;
}
