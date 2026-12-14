import type { Result, TenoteDocument } from "../../contracts/document.ts";
import type { EditorState } from "../../contracts/editor.ts";
import { DocumentSession } from "../../core/document-session.ts";
import type { CheckedDeleteResult, CheckedDocumentRepository } from "../../core/checked-document-repository.ts";
import { DocumentList } from "./document-list.ts";
import { createIcon } from "../icons.ts";

/** 編集画面が提供する接続口。入力属性の計算と編集操作は編集画面側が担う。 */
export interface WorkspaceEditor {
  update(state: EditorState): void;
  destroy(): void;
  /** 保存できるかどうか。編集内容を反映できなくなった編集画面は false を返し、保存を禁じる。 */
  canSave?(): boolean;
}

/** 文書管理が編集画面に渡す部品と通知。 */
export interface WorkspaceEditorTools {
  /**
   * 編集画面の上部に固定するツールバー（戻る・保存状態・保存と、競合時の「別の記事として保存」）。
   * 編集画面は配置を変えない。配置しなければ、編集画面の前に置かれたままになる。
   */
  controls: HTMLElement;
  /** ツールバーの右側の並び。編集画面は、保存ボタンの前後に自分のボタン（プレビュー・公開設定・「…」）を差し込める。 */
  actions: HTMLElement;
  /** ツールバーの保存ボタン。 */
  saveButton: HTMLButtonElement;
  /** 編集画面の保存可否が変わったときに呼ぶ。文書管理が保存ボタンの状態を更新する。 */
  saveabilityChanged(): void;
  /** 保存・削除などの操作中は公開操作を始めない。 */
  isBusy(): boolean;
}

export interface DocumentWorkspaceOptions {
  mountEditor(root: HTMLElement, state: EditorState, onChange: (document: TenoteDocument) => void, tools: WorkspaceEditorTools): WorkspaceEditor;
  /** 未保存の変更を破棄してよいか利用者に尋ねる（アプリ内の確認ダイアログを開くため Promise を返す）。 */
  confirmDiscard(): boolean | Promise<boolean>;
  createId(): string;
  now(): string;
  /** 一覧の見出しの段階。組み込む画面の見出し構造に合わせる。既定は h2。 */
  headingLevel?: "h2" | "h3";
  recoveryAvailable?: boolean;
  onShare?(document: TenoteDocument, opener: HTMLElement): void;
  /** 編集画面を開いている間の記事のタイトル（編集していなければ null）。ブラウザーのタブの題名に使う。 */
  onEditingChange?(title: string | null): void;
  /** 一覧と編集画面を分ける。 */
  focusMode?: boolean;
  loadPublishedIds?(): Promise<string[]>;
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
  private saveShortcut: ((event: KeyboardEvent) => void) | null = null;
  private loading = false;
  private saving = false;
  private saveConflict = false;
  /** 「別の記事として保存」の結果。ツールバーの2行目にも出し、画面の外の状態文だけにしない。 */
  private copyResult = "";
  private deleting = false;
  private confirming = false;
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
    this.listRoot = dom.createElement("div");
    this.editorArea = dom.createElement("section");
    this.editorArea.className = "workspace-editor";
    this.status = dom.createElement("p");
    this.status.setAttribute("role", "status");
    this.retryList = dom.createElement("button");
    this.retryList.type = "button";
    this.retryList.textContent = "一覧の読み込みを再試行";
    this.retryList.hidden = true;
    this.retryList.addEventListener("click", () => { void this.refresh(); });
    root.replaceChildren(this.listRoot, this.editorArea, this.status, this.retryList);
    this.list = new DocumentList(this.listRoot, {
      onCreate: () => { void this.create(); },
      onOpen: (id) => { void this.open(id); },
      onDelete: (expected) => this.delete(expected),
      onRefresh: () => { void this.refresh(); },
      ...(options.onShare ? { onShare: options.onShare } : {}),
    }, { headingLevel: options.headingLevel, recoveryAvailable: options.recoveryAvailable, articleView: options.focusMode });
    this.editorArea.hidden = true;
  }

  private async call<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
    try { return await operation(); }
    catch { return { ok: false, error: "unavailable" }; }
  }

  async refresh(): Promise<void> {
    const revision = ++this.listRevision;
    if (this.options.focusMode) this.list.setPublishedIds(null);
    const result = await this.call(() => this.repository.list());
    if (this.disposed || revision !== this.listRevision) return;
    if (result.ok) {
      // 更新が新しい順に並べる。保存先が返す順序は ID 次第で一定しない。
      this.list.setDocuments([...result.value].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
      if (!this.retryList.hidden) this.status.textContent = "";
      this.retryList.hidden = true;
      if (this.options.focusMode) {
        try {
          const ids = this.options.loadPublishedIds ? await this.options.loadPublishedIds() : [];
          if (!this.disposed && revision === this.listRevision) this.list.setPublishedIds(ids);
        } catch { if (!this.disposed && revision === this.listRevision) this.list.setPublishedIds(null, true); }
      }
    } else {
      this.status.textContent = "記事一覧を読み込めませんでした。";
      this.retryList.hidden = false;
    }
  }

  destroy(): void {
    this.disposed = true;
    this.root.ownerDocument.defaultView?.removeEventListener("beforeunload", this.beforeUnload);
    this.closeEditor();
    this.root.replaceChildren();
  }

  /** 画面やアカウントを閉じられるか。未保存の変更がある間と、保存・削除の進行中は閉じられない。 */
  canClose(): boolean {
    return !this.saving && !this.deleting && !this.session.snapshot().isDirty;
  }

  /** 編集画面を開いているか。別の画面から「記事を書く」で戻るときに、開いていた編集画面へ戻すかの判断に使う。 */
  isEditing(): boolean {
    return this.editor !== null;
  }

  /** 未保存内容を確認して一覧へ戻る。 */
  async showList(): Promise<boolean> {
    if (this.editor) { const leave = this.canLeave(); if (leave !== true && !await leave) return false; }
    this.closeEditor();
    this.session.clear();
    this.status.textContent = "";
    void this.refresh().then(() => {
      if (!this.disposed && !this.root.closest("[hidden]") && this.root.ownerDocument.activeElement === this.root.ownerDocument.body)
        this.listRoot.querySelector<HTMLButtonElement>("[data-create]")?.focus();
    });
    return true;
  }

  /** 編集画面と保存操作を閉じる。 */
  private closeEditor(): void {
    this.editorGeneration++;
    this.editor?.destroy();
    this.editor = null;
    this.editorArea.replaceChildren();
    this.editorArea.hidden = true;
    this.listRoot.hidden = false;
    this.options.onEditingChange?.(null);
    if (this.saveShortcut !== null) {
      this.editorArea.removeEventListener("keydown", this.saveShortcut);
      this.saveShortcut = null;
    }
  }

  /**
   * 今の編集を手放してよいか。未保存の変更がないときは同期で答え（待たずに次の操作へ進める）、
   * あるときだけアプリ内の確認ダイアログの結果を待つ。
   */
  private canLeave(): boolean | Promise<boolean> {
    if (this.saving || this.deleting || this.confirming) return false;
    if (!this.session.snapshot().isDirty) return true;
    // 確認ダイアログの表示中に別の操作が重ねて確認を開かないようにする。
    this.confirming = true;
    return Promise.resolve(this.options.confirmDiscard()).finally(() => { this.confirming = false; });
  }

  private async create(): Promise<void> {
    if (this.loading) return;
    const leave = this.canLeave();
    if (leave !== true && !await leave) return;
    const document: TenoteDocument = { id: this.options.createId(), title: "", text: "", spans: [], updatedAt: this.options.now() };
    this.session.setDocument(document, true);
    this.showEditor();
  }

  private async open(id: string): Promise<void> {
    if (this.loading) return;
    const leave = this.canLeave();
    if (leave !== true && !await leave) return;
    const version = this.editVersion;
    this.loading = true;
    const result = await this.call(() => this.repository.get(id));
    this.loading = false;
    if (this.disposed) return;
    if (version !== this.editVersion || this.saving) {
      this.status.textContent = "読み込み中に変更されたため、記事を切り替えませんでした。";
      return;
    }
    if (!result.ok) {
      this.status.textContent = "記事を開けませんでした。もう一度お試しください。";
      return;
    }
    this.session.setDocument(result.value);
    this.showEditor();
  }

  private async delete(expected: TenoteDocument): Promise<CheckedDeleteResult> {
    const id = expected.id;
    if (this.loading || this.saving || this.deleting) return { ok: false, error: "unavailable" };
    if (this.session.snapshot().document?.id === id) {
      const leave = this.canLeave();
      if (leave !== true && !await leave) return { ok: false, error: "unavailable" };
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
        this.status.textContent = "保存されていた記事を削除しました。削除中の編集は未保存です。";
      } else {
        this.closeEditor();
        this.session.clear();
        this.status.textContent = "記事を削除しました。";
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
    if (this.options.focusMode) this.listRoot.hidden = true;
    const dom = this.root.ownerDocument;
    const editorRoot = dom.createElement("div");
    // 上部に固定するツールバー。左に「← 記事一覧」、右に保存状態・保存（編集画面のボタンは保存の前後に差し込む）。
    const controls = dom.createElement("div");
    controls.dataset.editorControls = "";
    controls.className = "editor-toolbar";
    const bar = dom.createElement("div");
    bar.className = "editor-toolbar__bar";
    if (this.options.focusMode) {
      const back = dom.createElement("button"); back.type = "button"; back.className = "workspace-back";
      back.setAttribute("aria-label", "記事一覧へ戻る");
      back.append(createIcon(dom, "arrowLeft"));
      const backLabel = dom.createElement("span"); backLabel.className = "workspace-back__label"; backLabel.setAttribute("aria-hidden", "true"); backLabel.textContent = "記事一覧";
      back.append(backLabel);
      back.addEventListener("click", () => { void this.showList(); });
      bar.append(back);
    }
    const actions = dom.createElement("div");
    actions.className = "editor-toolbar__actions";
    const state = dom.createElement("p");
    state.dataset.saveStatus = "";
    state.className = "editor-toolbar__status";
    state.setAttribute("role", "status");
    const save = dom.createElement("button");
    save.type = "button";
    save.dataset.save = "";
    save.className = "button--primary";
    save.textContent = "保存";
    save.title = "保存 (⌘S / Ctrl+S)";
    save.setAttribute("aria-keyshortcuts", "Meta+S Control+S");
    save.addEventListener("click", () => { void this.save(); });
    actions.append(state, save);
    bar.append(actions);
    // 長い状態の説明と「別の記事として保存」は、ツールバーの1行目を広げないよう2行目に置く。
    const notice = dom.createElement("div");
    notice.className = "editor-toolbar__notice";
    notice.hidden = true;
    const noticeText = dom.createElement("p");
    noticeText.dataset.saveNotice = "";
    const saveCopy = dom.createElement("button");
    saveCopy.type = "button";
    saveCopy.dataset.saveCopy = "";
    saveCopy.className = "button--secondary";
    saveCopy.textContent = "別の記事として保存";
    saveCopy.hidden = true;
    saveCopy.addEventListener("click", () => { void this.saveCopy(); });
    notice.append(noticeText, saveCopy);
    controls.append(bar, notice);
    this.editorArea.append(controls, editorRoot);
    this.saveShortcut = (event) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      void this.save();
    };
    this.editorArea.addEventListener("keydown", this.saveShortcut);
    this.editor = this.options.mountEditor(editorRoot, this.session.snapshot(), (document) => {
      if (this.disposed || generation !== this.editorGeneration) return;
      this.editVersion++;
      this.session.update({ ...document, updatedAt: this.options.now() });
      this.updateEditorState();
    }, {
      controls, actions, saveButton: save,
      saveabilityChanged: () => { if (generation === this.editorGeneration) this.updateEditorState(); },
      isBusy: () => this.saving || this.deleting || this.loading,
    });
    this.status.textContent = "";
    this.copyResult = "";
    this.updateEditorState();
  }

  private updateEditorState(): void {
    const state = this.session.snapshot();
    this.editor?.update(state);
    if (this.editor) this.options.onEditingChange?.(state.document?.title ?? "");
    const status = this.editorArea.querySelector<HTMLElement>("[data-save-status]");
    if (!status) return;
    const save = this.editorArea.querySelector<HTMLButtonElement>("[data-save]");
    // 編集内容を反映できなくなった編集画面からは保存させない。
    if (save) save.disabled = this.saving || this.deleting || this.editor?.canSave?.() === false;
    const copy = this.editorArea.querySelector<HTMLButtonElement>("[data-save-copy]");
    if (copy) {
      copy.hidden = !this.saveConflict;
      copy.disabled = this.saving || this.deleting || this.editor?.canSave?.() === false;
    }
    // 状態の文字はツールバーに収まる短さにし、長い説明は2行目に出す。
    let detail = "";
    if (state.saveStatus === "saving") status.textContent = "保存しています…";
    else if (this.saveConflict) {
      status.textContent = "保存できません。";
      detail = "別の場所で記事が変更または削除されたため保存できません。編集内容は未保存です。別の記事として保存するか、内容を控えて開き直してください。";
    } else if (state.saveStatus === "error") {
      status.textContent = "保存できませんでした。";
      detail = "保存できませんでした。保存を押して再試行してください。";
    } else status.textContent = state.isDirty ? "未保存の変更があります。" : state.saveStatus === "saved" ? "保存しました。" : "";
    status.dataset.state = state.saveStatus === "saving" ? "saving" : this.saveConflict || state.saveStatus === "error" ? "error" : state.isDirty ? "dirty" : state.saveStatus === "saved" ? "saved" : "idle";
    const notice = this.editorArea.querySelector<HTMLElement>(".editor-toolbar__notice");
    const noticeText = this.editorArea.querySelector<HTMLElement>("[data-save-notice]");
    if (this.copyResult) detail = this.copyResult;
    if (notice && noticeText) { noticeText.textContent = detail; notice.hidden = detail === "" && !this.saveConflict; }
  }

  private async save(): Promise<void> {
    if (this.saving || this.deleting || this.editor?.canSave?.() === false) return;
    const save = this.editorArea.querySelector<HTMLButtonElement>("[data-save]");
    // 保存中はボタンを無効にするため、フォーカスが外れたら保存後にボタンへ戻す。
    const refocus = save !== null && this.root.ownerDocument.activeElement === save;
    this.copyResult = "";
    this.saving = true;
    const pending = this.session.save();
    this.updateEditorState();
    const result = await pending;
    this.saving = false;
    if (this.disposed) return;
    this.saveConflict = !result.ok && result.error === "conflict";
    this.updateEditorState();
    if (result.ok) await this.refresh();
    if (!this.disposed && refocus && this.root.ownerDocument.activeElement === this.root.ownerDocument.body) save?.focus();
  }

  private async saveCopy(): Promise<void> {
    if (!this.saveConflict || this.saving || this.deleting || this.editor?.canSave?.() === false) return;
    const version = this.editVersion;
    let id: string;
    let updatedAt: string;
    try {
      id = this.options.createId();
      updatedAt = this.options.now();
    } catch {
      this.reportCopy("別の記事を作成できませんでした。編集内容は未保存です。");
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
      this.reportCopy("別の記事として保存できませんでした。編集内容は未保存です。");
      return;
    }
    await this.refresh();
    if (this.disposed) return;
    if (!this.retryList.hidden) {
      this.reportCopy("別の記事として保存しましたが、一覧を読み込めませんでした。一覧を再試行してください。");
      return;
    }
    this.reportCopy(version === this.editVersion ?
      "別の記事として保存しました。現在の元の記事の編集は未保存のままです。" :
      "別の記事に保存した後も編集がありました。追加の変更は未保存です。");
  }

  /** 結果を読み上げ用の状態文と、ツールバーの2行目の両方に出す。 */
  private reportCopy(text: string): void {
    this.status.textContent = text;
    this.copyResult = text;
    this.updateEditorState();
  }
}
