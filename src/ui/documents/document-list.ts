import type { TenoteDocument } from "../../contracts/document.ts";
import type { CheckedDeleteResult } from "../../core/checked-document-repository.ts";

export interface DocumentListActions {
  onCreate(): void;
  onOpen(id: string): void;
  onDelete(expected: TenoteDocument): Promise<CheckedDeleteResult>;
  onRefresh(): void;
  onShare?(document: TenoteDocument): void;
}

export interface DocumentListOptions {
  /** 一覧の見出しの段階。組み込む画面の見出し構造に合わせる。既定は h2。 */
  headingLevel?: "h2" | "h3";
  recoveryAvailable?: boolean;
  articleView?: boolean;
}

/** 端末の時計と設定で表示する。並び順の判定には使わない。 */
function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
  private readonly options: DocumentListOptions;
  private publishedIds: Set<string> | null = null;
  private statusError = false;

  constructor(root: HTMLElement, actions: DocumentListActions, options: DocumentListOptions = {}) {
    this.root = root;
    this.actions = actions;
    this.options = options;
  }

  setDocuments(documents: TenoteDocument[]): void {
    this.documents = structuredClone(documents);
    if (!this.documents.some((doc) => doc.id === this.confirmingId)) this.confirmingId = null;
    this.render();
  }

  setPublishedIds(ids: string[] | null, failed = false): void {
    this.publishedIds = ids === null ? null : new Set(ids);
    this.statusError = failed;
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
    section.className = "document-list";
    section.setAttribute("aria-label", "保存した文書");
    const heading = doc.createElement(this.options.headingLevel ?? "h2");
    heading.textContent = this.options.articleView ? "記事一覧" : "保存した文書";
    section.append(heading);
    const create = this.button(this.options.articleView ? "新規作成" : "新しい文書", () => this.actions.onCreate());
    create.dataset.create = "";
    section.append(create);
    if (this.documents.length === 0) {
      const empty = doc.createElement("p");
      empty.textContent = this.options.articleView ? "記事はまだありません。新規作成から書き始めましょう。" : "保存した文書はありません。";
      section.append(empty);
    } else {
      const list = doc.createElement("ul");
      list.className = "document-list__items";
      for (const document of this.documents) {
        const item = doc.createElement("li");
        const name = document.title.trim() || "無題の文書";
        const open = this.button(name, () => this.actions.onOpen(document.id));
        open.className = "document-list__open";
        item.append(open);
        if (this.options.articleView) {
          const badge = doc.createElement("span");
          badge.className = "document-list__state";
          badge.textContent = this.publishedIds === null ? (this.statusError ? "公開状態を確認できません" : "公開状態を確認中") : this.publishedIds.has(document.id) ? "公開中" : "下書き";
          item.append(badge);
        }
        // 無題の文書を見分けられるよう、更新日時を添える。
        const updated = doc.createElement("time");
        updated.dateTime = document.updatedAt;
        updated.textContent = formatTimestamp(document.updatedAt);
        item.append(updated);
        const excerpt = document.text.replace(/\s+/g, " ").trim();
        if (excerpt) {
          const preview = doc.createElement("p");
          preview.className = "document-list__preview";
          const characters = Array.from(excerpt);
          preview.textContent = characters.slice(0, 90).join("") + (characters.length > 90 ? "…" : "");
          item.append(preview);
        }
        if (this.actions.onShare) {
          const share = this.button("共有", () => this.actions.onShare?.(structuredClone(document)));
          share.setAttribute("aria-label", `「${name}」を共有`);
          item.append(share);
        }
        if (this.confirmingId === document.id) {
          const question = doc.createElement("p");
          question.textContent = this.options.recoveryAvailable ? `「${name}」を削除しますか？ 削除後30日間は復元できます。` : `「${name}」を削除しますか？ 削除後は復元できません。`;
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
