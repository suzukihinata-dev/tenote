import { confirmDialog } from "../../src/ui/confirm-dialog.ts";
import { IndexedDbDocumentRepository } from "../../src/infrastructure/indexeddb-document-repository.ts";
import { DocumentWorkspace } from "../../src/ui/documents/document-workspace.ts";

const root = document.querySelector<HTMLElement>("#workspace");
if (!root) throw new Error("検証画面が見つかりません");
const workspace = new DocumentWorkspace(root, new IndexedDbDocumentRepository("tenote-workspace-test"), {
  createId: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
  confirmDiscard: () => confirmDialog(document, { title: "変更を破棄しますか？", message: "未保存の変更を破棄しますか？", confirmLabel: "破棄する", danger: true }),
  mountEditor(editorRoot, initial, onChange) {
    let current = initial.document!;
    const titleLabel = document.createElement("label");
    titleLabel.textContent = "タイトル";
    const title = document.createElement("input");
    title.value = current.title;
    titleLabel.append(title);
    const textLabel = document.createElement("label");
    textLabel.textContent = "本文";
    const text = document.createElement("textarea");
    text.value = current.text;
    textLabel.append(text);
    editorRoot.append(titleLabel, textLabel);
    const changed = () => {
      current = { ...current, title: title.value, text: text.value, spans: text.value === current.text ? current.spans : [] };
      onChange(current);
    };
    title.addEventListener("input", changed);
    text.addEventListener("input", changed);
    return { update(state) { current = state.document!; }, destroy() { editorRoot.replaceChildren(); } };
  },
});
void workspace.refresh();
