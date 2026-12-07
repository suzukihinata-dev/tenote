import type { TenoteDocument } from "../../contracts/document.ts";
import type { CheckedDeleteResult } from "../../core/checked-document-repository.ts";

export interface DocumentListActions {
  onCreate(): void;
  onOpen(id: string): void;
  onDelete(expected: TenoteDocument): Promise<CheckedDeleteResult>;
  onRefresh(): void;
}

/** 一覧の表示と削除確認。取得、未保存の確認、編集画面への遷移は呼び出し側が担う。 */
export class DocumentList {
  private documents: TenoteDocument[] = [];
  private confirmingId: string | null = null;
  private pending = false;
  private error = "";
  private conflict = false;
  private readonly root: HTMLElement;
  private readonly actions: DocumentListActions;

  constructor(root: HTMLElement, actions: DocumentListActions) {
    this.root = root;
    this.actions = actions;
  }

  setDocuments(documents: TenoteDocument[]): void {
    this.documents = structuredClone(documents);
    if (!this.documents.some((doc) => doc.id === this.confirmingId)) this.confirmingId = null;
    this.render();
  }

  private button(label: string, click: () => void): HTMLButtonElement {
    const button = this.root.ownerDocument.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.disabled = this.pending;
    button.addEventListener("click", click);
    return button;
  }

  private async deleteDocument(document: TenoteDocument): Promise<void> {
    if (this.pending) return;
    this.pending = true;
    this.error = "";
    this.conflict = false;
    this.render();
    let result: CheckedDeleteResult;
    try { result = await this.actions.onDelete(structuredClone(document)); }
    catch { result = { ok: false, error: "unavailable" }; }
    this.pending = false;
    if (result.ok) {
      this.documents = this.documents.filter((doc) => doc.id !== document.id);
      this.confirmingId = null;
    } else {
      this.conflict = result.error === "conflict";
      this.error = this.conflict ? "別の場所で文書が変更または削除されたため、削除しませんでした。一覧を再読み込みしてください。" : "削除できませんでした。もう一度お試しください。";
    }
    this.render();
    this.root.querySelector<HTMLButtonElement>(result.ok ? "[data-create]" : "[data-confirm-delete]")?.focus();
  }

  private render(): void {
    const doc = this.root.ownerDocument;
    const section = doc.createElement("section");
    section.setAttribute("aria-label", "保存した文書");
    const heading = doc.createElement("h2");
    heading.textContent = "保存した文書";
    section.append(heading);
    const create = this.button("新しい文書", () => this.actions.onCreate());
    create.dataset.create = "";
    section.append(create);
    if (this.documents.length === 0) {
      const empty = doc.createElement("p");
      empty.textContent = "保存した文書はありません。";
      section.append(empty);
    } else {
      const list = doc.createElement("ul");
      for (const document of this.documents) {
        const item = doc.createElement("li");
        const name = document.title.trim() || "無題の文書";
        item.append(this.button(name, () => this.actions.onOpen(document.id)));
        if (this.confirmingId === document.id) {
          const question = doc.createElement("p");
          question.textContent = `「${name}」を削除しますか？ 削除後は復元できません。`;
          item.append(question);
          const confirm = this.button("削除する", () => { void this.deleteDocument(document); });
          confirm.dataset.confirmDelete = "";
          item.append(confirm, this.button("キャンセル", () => {
            this.confirmingId = null;
            this.error = "";
            this.conflict = false;
            this.render();
            Array.from(this.root.querySelectorAll<HTMLButtonElement>("button[data-delete-id]"))
              .find((button) => button.dataset.deleteId === document.id)?.focus();
          }));
        } else {
          const remove = this.button("削除", () => {
            this.confirmingId = document.id;
            this.error = "";
            this.conflict = false;
            this.render();
            this.root.querySelector<HTMLButtonElement>("[data-confirm-delete]")?.focus();
          });
          remove.setAttribute("aria-label", `「${name}」を削除`);
          remove.dataset.deleteId = document.id;
          item.append(remove);
        }
        list.append(item);
      }
      section.append(list);
    }
    if (this.error) {
      const error = doc.createElement("p");
      error.setAttribute("role", "alert");
      error.textContent = this.error;
      section.append(error);
      if (this.conflict) section.append(this.button("一覧を再読み込み", () => {
        this.confirmingId = null;
        this.error = "";
        this.conflict = false;
        this.actions.onRefresh();
        this.render();
      }));
    }
    this.root.replaceChildren(section);
  }
}
