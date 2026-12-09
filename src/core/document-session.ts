import type { TenoteDocument } from "../contracts/document.ts";
import type { EditorState } from "../contracts/editor.ts";
import { cloneDocument } from "./clone-document.ts";
import type { CheckedDocumentRepository, CheckedSaveResult } from "./checked-document-repository.ts";

/** 単一文書の編集中状態と保存結果を管理する。画面に依存しない。 */
export class DocumentSession {
  private state: EditorState = { document: null, isDirty: false, saveStatus: "idle" };
  private revision = 0;
  private sessionId = 0;
  private saving = false;
  private readonly repository: CheckedDocumentRepository;
  private baseline: TenoteDocument | null = null;

  constructor(repository: CheckedDocumentRepository) {
    this.repository = repository;
  }

  snapshot(): EditorState {
    return { ...this.state, document: this.state.document ? cloneDocument(this.state.document) : null };
  }

  /** 未保存の変更を破棄するかどうかは呼び出し側が確認する。 */
  setDocument(document: TenoteDocument, isNew = false): void {
    this.sessionId++;
    this.revision = 0;
    this.state = { document: cloneDocument(document), isDirty: isNew, saveStatus: "idle" };
    this.baseline = isNew ? null : cloneDocument(document);
  }

  clear(): void {
    this.sessionId++;
    this.revision = 0;
    this.state = { document: null, isDirty: false, saveStatus: "idle" };
    this.baseline = null;
  }

  /** この画面が保存済み文書を削除した後に残った編集中の内容を、新規保存可能にする。 */
  markDeleted(id: string): void {
    if (this.state.document?.id !== id) return;
    this.baseline = null;
    delete this.state.document.storageVersion;
    this.state.isDirty = true;
    this.state.saveStatus = "idle";
  }

  update(document: TenoteDocument): void {
    if (!this.state.document || document.id !== this.state.document.id) {
      throw new Error("現在開いている文書を更新してください");
    }
    this.revision++;
    const version = this.state.document.storageVersion;
    this.state.document = cloneDocument(document);
    if (version !== undefined) this.state.document.storageVersion = version;
    this.state.isDirty = true;
    if (!this.saving) this.state.saveStatus = "idle";
  }

  async save(): Promise<CheckedSaveResult> {
    if (!this.state.document || this.saving) return { ok: false, error: "unavailable" };
    const document = cloneDocument(this.state.document);
    const sessionId = this.sessionId;
    const revision = this.revision;
    this.saving = true;
    this.state.saveStatus = "saving";
    let result: CheckedSaveResult;
    try {
      result = await this.repository.saveIfUnchanged(document, this.baseline);
    } catch {
      result = { ok: false, error: "unavailable" };
    } finally {
      this.saving = false;
    }
    if (this.sessionId === sessionId) {
      if (result.ok) {
        this.baseline = cloneDocument(result.value);
        if (this.state.document && result.value.storageVersion !== undefined) this.state.document.storageVersion = result.value.storageVersion;
      }
      this.state.saveStatus = result.ok ? (this.revision === revision ? "saved" : "idle") : "error";
      if (result.ok && this.revision === revision) this.state.isDirty = false;
      else this.state.isDirty = true;
    }
    return result;
  }

  /** 現在の編集を別 ID に保存し、編集中の元文書やその基準は変更しない。 */
  async saveCopy(id: string, updatedAt: string): Promise<CheckedSaveResult> {
    if (!this.state.document || this.saving) return { ok: false, error: "unavailable" };
    if (!id || id === this.state.document.id) return { ok: false, error: "invalid_data" };
    const original = cloneDocument(this.state.document);
    const title = original.title.trim() ? original.title : "無題の文書";
    const copy: TenoteDocument = { ...original, id, title: `${title}（コピー）`, updatedAt };
    const sessionId = this.sessionId;
    const revision = this.revision;
    const wasDirty = this.state.isDirty;
    this.saving = true;
    this.state.saveStatus = "saving";
    let result: CheckedSaveResult;
    try {
      result = await this.repository.saveIfUnchanged(copy, null);
    } catch {
      result = { ok: false, error: "unavailable" };
    } finally {
      this.saving = false;
    }
    if (this.sessionId === sessionId) {
      this.state.saveStatus = result.ok ? "idle" : "error";
      // 元文書の未保存状態と、保存中の追加編集はそのまま保持する。
      this.state.isDirty = wasDirty || this.revision !== revision;
    }
    return result;
  }
}
