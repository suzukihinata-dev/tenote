import { mountEditorSessionPrototype } from "../../src/ui/editor/editor-session-prototype.ts";
import type { TenoteDocument } from "../../src/contracts/document.ts";

const root = document.querySelector<HTMLElement>("#editor")!;
const result = document.querySelector<HTMLElement>("#result")!;
let editor: ReturnType<typeof mountEditorSessionPrototype> | null = null;
let documentData: TenoteDocument;
function show(): void { result.textContent = JSON.stringify(documentData, null, 2); }
function reset(): void {
  editor?.destroy();
  documentData = { id: "test", title: "", text: "前後", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
    { start: 0, end: 1, kind: "typed", speed: "fast" },
    { start: 1, end: 2, kind: "pasted", speed: "unknown" },
  ] };
  editor = mountEditorSessionPrototype(root, { document: documentData, isDirty: false, saveStatus: "idle" }, next => { documentData = next; show(); }, () => {});
  const field = root.querySelector<HTMLTextAreaElement>("textarea")!;
  field.focus(); field.setSelectionRange(1, 1);
  show();
}
document.querySelector<HTMLButtonElement>("#reset")!.addEventListener("click", reset);
document.querySelector<HTMLButtonElement>("#copy")!.addEventListener("click", () => { void navigator.clipboard.writeText(result.textContent ?? ""); });
reset();
