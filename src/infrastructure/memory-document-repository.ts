import type { Result, TenoteDocument } from "../contracts/document.ts";
import { sameDocument } from "../core/checked-document-repository.ts";
import type { CheckedDeleteResult, CheckedDocumentRepository, CheckedSaveResult } from "../core/checked-document-repository.ts";

/** 動作確認用。ページ再読み込みで内容は消える。 */
export class MemoryDocumentRepository implements CheckedDocumentRepository {
  private readonly documents = new Map<string, TenoteDocument>();

  async list(): Promise<Result<TenoteDocument[]>> {
    return { ok: true, value: structuredClone([...this.documents.values()]) };
  }

  async get(id: string): Promise<Result<TenoteDocument>> {
    const document = this.documents.get(id);
    return document
      ? { ok: true, value: structuredClone(document) }
      : { ok: false, error: "not_found" };
  }

  async save(document: TenoteDocument): Promise<Result<TenoteDocument>> {
    this.documents.set(document.id, structuredClone(document));
    return { ok: true, value: structuredClone(document) };
  }

  async saveIfUnchanged(document: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult> {
    if (expected !== null && expected.id !== document.id) return { ok: false, error: "invalid_data" };
    const existing = this.documents.get(document.id);
    if (expected === null ? existing !== undefined : !existing || !sameDocument(existing, expected)) {
      return { ok: false, error: "conflict" };
    }
    const snapshot = structuredClone(document);
    this.documents.set(snapshot.id, snapshot);
    return { ok: true, value: structuredClone(snapshot) };
  }

  async delete(id: string): Promise<Result<void>> {
    return this.documents.delete(id)
      ? { ok: true, value: undefined }
      : { ok: false, error: "not_found" };
  }

  async deleteIfUnchanged(expected: TenoteDocument): Promise<CheckedDeleteResult> {
    const existing = this.documents.get(expected.id);
    if (!existing || !sameDocument(existing, expected)) return { ok: false, error: "conflict" };
    this.documents.delete(expected.id);
    return { ok: true, value: undefined };
  }
}
