import type { Result, TenoteDocument } from "../../contracts/document.ts";
import type { EditorState } from "../../contracts/editor.ts";
import { DocumentSession } from "../../core/document-session.ts";
import type { CheckedDeleteResult, CheckedDocumentRepository } from "../../core/checked-document-repository.ts";
import { DocumentList } from "./document-list.ts";

/** 編集画面が提供する接続口。入力属性の計算と編集操作は編集画面側が担う。 */
export interface WorkspaceEditor {
  update(state: EditorState): void;
  destroy(): void;
}

export interface DocumentWorkspaceOptions {
  mountEditor(root: HTMLElement, state: EditorState, onChange: (document: TenoteDocument) => void): WorkspaceEditor;
  confirmDiscard(): boolean;
  createId(): string;
  now(): string;
}

/** 保存先・文書一覧・編集画面を結び、未保存の変更と操作結果を管理する。 */
export class DocumentWorkspace {
  private readonly root: HTMLElement;
  private readonly repository: CheckedDocumentRepository;
  private readonly options: DocumentWorkspaceOptions;
  private readonly session: DocumentSession;
  private readonly listRoot: HTMLElement;
  private readonly editorArea: HTMLElement;
  private readonly status: HTMLElement;
  private readonly retryList: HTMLButtonElement;
  private readonly list: DocumentList;
  private editor: WorkspaceEditor | null = null;
  private loading = false;
  private saving = false;
  private saveConflict = false;
  private deleting = false;
  private editVersion = 0;
  private editorGeneration = 0;
  private listRevision = 0;
  private disposed = false;
  private readonly beforeUnload: (event: BeforeUnloadEvent) => void;

  constructor(root: HTMLElement, repository: CheckedDocumentRepository, options: DocumentWorkspaceOptions) {
    this.root = root;
    this.repository = repository;
    this.options = options;
    this.session = new DocumentSession(repository);
    this.beforeUnload = (event) => {
      if (this.session.snapshot().isDirty || this.saving) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    root.ownerDocument.defaultView?.addEventListener("beforeunload", this.beforeUnload);
    const dom = root.ownerDocument;
    const explanation = dom.createElement("p");
    explanation.textContent = "文書はこのブラウザ内に保存されます。共有端末では他の利用者が読める場合があります。ブラウザのデータ削除や端末の故障により失われることがあります。";
    this.listRoot = dom.createElement("div");
    this.editorArea = dom.createElement("section");
    this.status = dom.createElement("p");
    this.status.setAttribute("role", "status");
    this.retryList = dom.createElement("button");
    this.retryList.type = "button";
    this.retryList.textContent = "一覧の読み込みを再試行";
    this.retryList.hidden = true;
    this.retryList.addEventListener("click", () => { void this.refresh(); });
    root.replaceChildren(explanation, this.listRoot, this.editorArea, this.status, this.retryList);
    this.list = new DocumentList(this.listRoot, {
      onCreate: () => { void this.create(); },
      onOpen: (id) => { void this.open(id); },
      onDelete: (expected) => this.delete(expected),
      onRefresh: () => { void this.refresh(); },
    });
    this.editorArea.hidden = true;
  }

  private async call<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
    try { return await operation(); }
    catch { return { ok: false, error: "unavailable" }; }
  }

  async refresh(): Promise<void> {
    const revision = ++this.listRevision;
    const result = await this.call(() => this.repository.list());
    if (this.disposed || revision !== this.listRevision) return;
    if (result.ok) {
      this.list.setDocuments(result.value);
      if (!this.retryList.hidden) this.status.textContent = "";
      this.retryList.hidden = true;
    } else {
      this.status.textContent = "文書一覧を読み込めませんでした。";
      this.retryList.hidden = false;
    }
  }

  destroy(): void {
    this.disposed = true;
    this.editorGeneration++;
    this.root.ownerDocument.defaultView?.removeEventListener("beforeunload", this.beforeUnload);
    this.editor?.destroy();
    this.editor = null;
    this.root.replaceChildren();
  }

  private canLeave(): boolean {
    return !this.saving && !this.deleting && (!this.session.snapshot().isDirty || this.options.confirmDiscard());
  }

  private async create(): Promise<void> {
    if (this.loading || !this.canLeave()) return;
    const document: TenoteDocument = { id: this.options.createId(), title: "", text: "", spans: [], updatedAt: this.options.now() };
    this.session.setDocument(document, true);
    this.showEditor();
  }

  private async open(id: string): Promise<void> {
    if (this.loading || !this.canLeave()) return;
    const version = this.editVersion;
    this.loading = true;
    const result = await this.call(() => this.repository.get(id));
    this.loading = false;
    if (this.disposed) return;
    if (version !== this.editVersion || this.saving) {
      this.status.textContent = "読み込み中に変更されたため、文書を切り替えませんでした。";
      return;
    }
    if (!result.ok) {
      this.status.textContent = "文書を開けませんでした。もう一度お試しください。";
      return;
    }
    this.session.setDocument(result.value);
    this.showEditor();
  }

  private async delete(expected: TenoteDocument): Promise<CheckedDeleteResult> {
    const id = expected.id;
    if (this.loading || this.saving || this.deleting || (this.session.snapshot().document?.id === id && !this.canLeave())) {
      return { ok: false, error: "unavailable" };
    }
    const version = this.editVersion;
    this.deleting = true;
    this.updateEditorState();
    let result: CheckedDeleteResult;
    try { result = await this.repository.deleteIfUnchanged(expected); }
    catch { result = { ok: false, error: "unavailable" }; }
    this.deleting = false;
    if (this.disposed) return result;
    if (result.ok) this.listRevision++;
    if (result.ok && this.session.snapshot().document?.id === id) {
      if (version !== this.editVersion) {
        this.session.markDeleted(id);
        this.saveConflict = false;
        this.status.textContent = "保存されていた文書を削除しました。削除中の編集は未保存です。";
      } else {
        this.editorGeneration++;
        this.editor?.destroy();
        this.editor = null;
        this.editorArea.replaceChildren();
        this.editorArea.hidden = true;
        this.session.clear();
        this.status.textContent = "文書を削除しました。";
      }
    }
    this.updateEditorState();
    return result;
  }

  private showEditor(): void {
    this.saveConflict = false;
    const generation = ++this.editorGeneration;
    this.editor?.destroy();
    this.editorArea.replaceChildren();
    this.editorArea.hidden = false;
    const dom = this.root.ownerDocument;
    const editorRoot = dom.createElement("div");
    const save = dom.createElement("button");
    save.type = "button";
    save.dataset.save = "";
    save.textContent = "保存";
    save.addEventListener("click", () => { void this.save(); });
    const saveCopy = dom.createElement("button");
    saveCopy.type = "button";
    saveCopy.dataset.saveCopy = "";
    saveCopy.textContent = "別の文書として保存";
    saveCopy.hidden = true;
    saveCopy.addEventListener("click", () => { void this.saveCopy(); });
    const state = dom.createElement("p");
    state.dataset.saveStatus = "";
    state.setAttribute("role", "status");
    this.editorArea.append(editorRoot, save, saveCopy, state);
    this.editor = this.options.mountEditor(editorRoot, this.session.snapshot(), (document) => {
      if (this.disposed || generation !== this.editorGeneration) return;
      this.editVersion++;
      this.session.update({ ...document, updatedAt: this.options.now() });
      this.updateEditorState();
    });
    this.status.textContent = "";
    this.updateEditorState();
  }

  private updateEditorState(): void {
    const state = this.session.snapshot();
    this.editor?.update(state);
    const status = this.editorArea.querySelector<HTMLElement>("[data-save-status]");
    if (!status) return;
    const save = this.editorArea.querySelector<HTMLButtonElement>("[data-save]");
    if (save) save.disabled = this.saving || this.deleting;
    const copy = this.editorArea.querySelector<HTMLButtonElement>("[data-save-copy]");
    if (copy) {
      copy.hidden = !this.saveConflict;
      copy.disabled = this.saving || this.deleting;
    }
    status.textContent = state.saveStatus === "saving" ? "保存中…" : this.saveConflict ?
      "別の場所で文書が変更または削除されたため保存できません。編集内容は未保存です。別の文書として保存するか、内容を控えて開き直してください。" :
      state.saveStatus === "error" ? "保存できませんでした。保存を押して再試行してください。" :
      state.isDirty ? "未保存の変更があります。" : state.saveStatus === "saved" ? "保存しました。" : "";
  }

  private async save(): Promise<void> {
    if (this.saving || this.deleting) return;
    this.saving = true;
    const pending = this.session.save();
    this.updateEditorState();
    const result = await pending;
    this.saving = false;
    if (this.disposed) return;
    this.saveConflict = !result.ok && result.error === "conflict";
    this.updateEditorState();
    if (result.ok) await this.refresh();
  }

  private async saveCopy(): Promise<void> {
    if (!this.saveConflict || this.saving || this.deleting) return;
    const version = this.editVersion;
    let id: string;
    let updatedAt: string;
    try {
      id = this.options.createId();
      updatedAt = this.options.now();
    } catch {
      this.status.textContent = "別の文書を作成できませんでした。編集内容は未保存です。";
      return;
    }
    this.saving = true;
    const pending = this.session.saveCopy(id, updatedAt);
    this.updateEditorState();
    const result = await pending;
    this.saving = false;
    if (this.disposed) return;
    this.updateEditorState();
    if (!result.ok) {
      this.status.textContent = "別の文書として保存できませんでした。編集内容は未保存です。";
      return;
    }
    await this.refresh();
    if (this.disposed) return;
    if (!this.retryList.hidden) {
      this.status.textContent = "別の文書として保存しましたが、一覧を読み込めませんでした。一覧を再試行してください。";
      return;
    }
    this.status.textContent = version === this.editVersion ?
      "別の文書として保存しました。現在の元文書の編集は未保存のままです。" :
      "別の文書に保存した後も編集がありました。追加の変更は未保存です。";
  }
}
