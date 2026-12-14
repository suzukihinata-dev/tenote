import { createEditorView } from "../src/ui/editor/editor-view.ts";
import type { EditorViewProps, SaveStatus } from "../src/contracts/editor.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const result = document.querySelector<HTMLElement>("#result")!;
const doc: TenoteDocument = { id: "1", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00Z" };
let firstCalls = 0;
let secondCalls = 0;
const props = (selected: TenoteDocument | null, saveStatus: SaveStatus, onSave: () => void): EditorViewProps => ({
  state: { document: selected, saveStatus, isDirty: true }, onTextChange: () => {}, onSave,
});
const assert = (condition: boolean, message: string): void => { if (!condition) throw new Error(message); };

try {
  const first = () => { firstCalls++; };
  const second = () => { secondCalls++; };
  const view = createEditorView(props(null, "idle", first));
  document.body.append(view.element);
  // 最初のボタンは入力の色の切り替えなので、保存ボタンを名指しで探す。
  const button = view.element.querySelector<HTMLButtonElement>("[data-editor-save]")!;
  button.click();
  assert(button.disabled && firstCalls === 0, "disabled without document");
  view.update(props(doc, "idle", first));
  button.focus();
  button.click();
  assert(!button.disabled && document.activeElement === button && firstCalls === 1, "focus and save");
  view.update(props(doc, "saving", second));
  button.click();
  assert(button.disabled && secondCalls === 0, "disabled while saving");
  view.update(props(doc, "error", second));
  button.click();
  assert(!button.disabled && secondCalls === 1 && firstCalls === 1, "retry uses latest callback");
  view.destroy();
  button.click();
  assert(secondCalls === 1, "destroy removes save listener");
  result.textContent = "PASS: 5 checks";
} catch (error) {
  result.textContent = `FAIL: ${String(error)}`;
}
