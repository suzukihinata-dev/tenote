import type { TenoteDocument } from "../../contracts/document.ts";
import type { CheckedDeleteResult } from "../../core/checked-document-repository.ts";
import { createExcerpt } from "../../core/excerpt.ts";
import { createIcon, type IconName } from "../icons.ts";

export interface DocumentListActions {
  onCreate(): void;
  onOpen(id: string): void;
  onDelete(expected: TenoteDocument): Promise<CheckedDeleteResult>;
  onRefresh(): void;
  /** 共有のダイアログを開く。閉じたときにフォーカスを戻せるよう、押したボタンも渡す。 */
  onShare?(document: TenoteDocument, opener: HTMLElement): void;
}

export interface DocumentListOptions {
  /** 一覧の見出しの段階。組み込む画面の見出し構造に合わせる。既定は h2。 */
  headingLevel?: "h2" | "h3";
  recoveryAvailable?: boolean;
  articleView?: boolean;
}

function pad(value: number): string { return String(value).padStart(2, "0"); }

/**
 * 完全な日時（「2026/12/14 09:05」）。一覧のツールチップ、削除した記事の復元期限、共有の一覧で使う。
 * 時刻は端末の時間帯で、書式はブラウザーの言語設定に左右されない。並び順の判定には使わない。
 */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 一覧の1行に収める短い日時。今日は時刻、今年は月/日、それ以外は年/月/日。 */
export function formatShortTimestamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  if (date.getFullYear() === now.getFullYear()) return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

/** 無題の記事を見分けるための、本文の冒頭（記号を除いた平文）。 */
function leadOf(document: TenoteDocument): string {
  // 長い本文を全部解析しない。先頭だけを使い、切ったことは createExcerpt に伝える。
  const head = document.text.slice(0, 600);
  return createExcerpt(head, { limit: 30, truncatedSource: head.length < document.text.length });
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

  /** 文字を持たないアイコンのボタン。名前は aria-label が担い、ツールチップは短い文字（data-tip）で出す。 */
  private iconButton(icon: IconName, label: string, tip: string, click: () => void): HTMLButtonElement {
    const button = this.root.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "icon-button";
    button.setAttribute("aria-label", label);
    button.dataset.tip = tip;
    button.disabled = this.pending;
    button.append(createIcon(this.root.ownerDocument, icon));
    button.addEventListener("click", click);
    return button;
  }

  /** 公開状態のアイコン。読み上げ用の名前と、マウス用の title を持つ。 */
  private stateMark(documentId: string): HTMLElement {
    const doc = this.root.ownerDocument;
    let icon: IconName;
    let label: string;
    if (this.publishedIds === null) {
      icon = this.statusError ? "triangleAlert" : "circleDashed";
      label = this.statusError ? "公開状態を確認できません" : "公開状態を確認中";
    } else if (this.publishedIds.has(documentId)) { icon = "globe"; label = "公開中"; }
    else { icon = "filePenLine"; label = "下書き"; }
    const mark = doc.createElement("span");
    mark.className = "document-list__state";
    mark.dataset.state = this.publishedIds === null ? (this.statusError ? "error" : "checking") : this.publishedIds.has(documentId) ? "published" : "draft";
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", label);
    mark.title = label;
    mark.append(createIcon(doc, icon));
    return mark;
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
      this.error = this.conflict ? "別の場所で記事が変更または削除されたため、削除しませんでした。一覧を再読み込みしてください。" : "削除できませんでした。もう一度お試しください。";
    }
    this.render();
    this.root.querySelector<HTMLButtonElement>(result.ok ? "[data-create]" : "[data-confirm-delete]")?.focus();
  }

  /** 描き直しの前に、フォーカスのある操作を見分ける目印（属性名と値）を控える（描き直しで要素が置き換わるため）。 */
  private focusKey(): [string, string] | null {
    const active = this.root.ownerDocument.activeElement;
    if (!active || !this.root.contains(active)) return null;
    for (const name of ["data-create", "data-confirm-delete", "data-cancel-delete", "data-delete-id", "data-share-id", "data-open-id"]) {
      const value = active.getAttribute(name);
      if (value !== null) return [name, value];
    }
    return null;
  }

  private render(): void {
    // 公開状態の取得などで一覧が描き直されても、キーボードの操作位置を失わない。
    const focusKey = this.focusKey();
    const doc = this.root.ownerDocument;
    const section = doc.createElement("section");
    section.className = "document-list";
    section.setAttribute("aria-label", "保存した記事");
    const heading = doc.createElement(this.options.headingLevel ?? "h2");
    heading.textContent = this.options.articleView ? "記事一覧" : "保存した記事";
    section.append(heading);
    if (this.documents.length === 0) {
      const empty = doc.createElement("p");
      empty.className = "document-list__empty";
      empty.textContent = this.options.articleView ? "記事はまだありません。" : "保存した記事はありません。";
      section.append(empty);
    }
    const list = doc.createElement("ul");
    list.className = "document-list__items";
    for (const document of this.documents) {
      const item = doc.createElement("li");
      item.className = "document-list__row";
      const title = document.title.trim();
      // 無題の記事は、本文の冒頭を薄い色で示す。読み上げでは「無題の記事：冒頭」と分かるようにする。
      const lead = title ? "" : leadOf(document);
      const name = title || (lead ? `無題の記事：${lead}` : "無題の記事");
      if (this.options.articleView) item.append(this.stateMark(document.id));
      const open = doc.createElement("button");
      open.type = "button";
      open.className = "document-list__open";
      open.disabled = this.pending;
      if (title) open.textContent = title;
      else if (lead) {
        // 見た目は薄い色の冒頭だけ。読み上げでは「無題の記事：」を前に付ける（aria-label は見える文字を含む）。
        const excerpt = doc.createElement("span");
        excerpt.className = "document-list__lead";
        excerpt.textContent = lead;
        open.append(excerpt);
        open.setAttribute("aria-label", name);
      } else open.textContent = "無題の記事";
      open.dataset.openId = document.id;
      open.addEventListener("click", () => this.actions.onOpen(document.id));
      item.append(open);
      const updated = doc.createElement("time");
      updated.dateTime = document.updatedAt;
      updated.textContent = formatShortTimestamp(document.updatedAt);
      updated.title = `${formatTimestamp(document.updatedAt)} 更新`;
      item.append(updated);
      if (this.actions.onShare) {
        const share = this.iconButton("share2", `「${name}」を共有`, "共有", () => this.actions.onShare?.(structuredClone(document), share));
        // 一覧が描き直されても、閉じたダイアログから戻るボタンを見つけられるようにする。
        share.dataset.shareId = document.id;
        item.append(share);
      }
      const remove = this.iconButton("trash2", `「${name}」を削除`, "削除", () => {
        this.confirmingId = document.id;
        this.error = "";
        this.conflict = false;
        this.render();
        // 元に戻せない操作なので、最初のフォーカスは「キャンセル」に置く（アプリ内の確認ダイアログと同じ）。
        this.root.querySelector<HTMLButtonElement>("[data-cancel-delete]")?.focus();
      });
      remove.dataset.deleteId = document.id;
      item.append(remove);
      if (this.confirmingId === document.id) {
        item.classList.add("document-list__row--confirming");
        const confirmArea = doc.createElement("div");
        confirmArea.className = "document-list__confirm";
        const question = doc.createElement("p");
        question.id = `delete-question-${document.id}`;
        question.textContent = this.options.recoveryAvailable ? `「${name}」を削除しますか？ 削除後30日間は復元できます。` : `「${name}」を削除しますか？ 削除後は復元できません。`;
        const confirm = this.button("削除する", () => { void this.deleteDocument(document); });
        confirm.dataset.confirmDelete = "";
        confirm.className = "button--danger";
        // 質問文を、確認とキャンセルのボタンの説明として読み上げる。
        confirm.setAttribute("aria-describedby", question.id);
        const cancel = this.button("キャンセル", () => {
          this.confirmingId = null;
          this.error = "";
          this.conflict = false;
          this.render();
          Array.from(this.root.querySelectorAll<HTMLButtonElement>("button[data-delete-id]"))
            .find((button) => button.dataset.deleteId === document.id)?.focus();
        });
        cancel.dataset.cancelDelete = "";
        cancel.setAttribute("aria-describedby", question.id);
        // Esc でキャンセルできる（確認ダイアログと同じ）。
        confirmArea.addEventListener("keydown", (event) => {
          if (event.key !== "Escape" || cancel.disabled) return;
          event.preventDefault();
          cancel.click();
        });
        confirmArea.append(question, confirm, cancel);
        item.append(confirmArea);
      }
      list.append(item);
    }
    // 「新規作成」は一覧の最後の行にする（空のときは、空であることを伝える文言の下になる）。
    const createItem = doc.createElement("li");
    createItem.className = "document-list__create";
    const create = this.button("", () => this.actions.onCreate());
    create.className = "button--primary";
    create.dataset.create = "";
    const plus = createIcon(doc, "plus");
    create.append(plus, doc.createTextNode("新規作成"));
    createItem.append(create);
    list.append(createItem);
    section.append(list);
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
    if (focusKey) Array.from(this.root.querySelectorAll<HTMLElement>(`[${focusKey[0]}]`)).find((element) => element.getAttribute(focusKey[0]) === focusKey[1])?.focus();
  }
}
