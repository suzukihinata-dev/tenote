import type { Result, TenoteDocument } from "../contracts/document.ts";
import { cloneDocument } from "../core/clone-document.ts";
import { sameDocument } from "../core/checked-document-repository.ts";
import type { CheckedDeleteResult, CheckedDocumentRepository, CheckedSaveResult } from "../core/checked-document-repository.ts";

const storeName = "documents";
import { isDocument } from "../core/validate-document.ts";

/** 同じブラウザの保存領域を使用する。書き込み確定後にのみ成功を返す。 */
export class IndexedDbDocumentRepository implements CheckedDocumentRepository {
  private readonly databaseName: string;

  constructor(databaseName = "tenote") {
    this.databaseName = databaseName;
  }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "id" });
      request.onsuccess = () => blocked ? request.result.close() : resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => { blocked = true; reject(new Error("データベースを開けません")); };
    });
  }

  private async run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest, convert: (value: unknown) => Result<T>): Promise<Result<T>> {
    let db: IDBDatabase | undefined;
    try {
      db = await this.open();
      return await new Promise<Result<T>>((resolve) => {
        const transaction = db!.transaction(storeName, mode);
        const request = action(transaction.objectStore(storeName));
        let value: unknown;
        request.onsuccess = () => { value = request.result; };
        transaction.oncomplete = () => resolve(convert(value));
        transaction.onabort = transaction.onerror = () => resolve({ ok: false, error: "unavailable" });
      });
    } catch {
      return { ok: false, error: "unavailable" };
    } finally {
      db?.close();
    }
  }

  list(): Promise<Result<TenoteDocument[]>> {
    return this.run("readonly", (store) => store.getAll(), (value) =>
      Array.isArray(value) && value.every(isDocument) ? { ok: true, value } : { ok: false, error: "invalid_data" });
  }

  get(id: string): Promise<Result<TenoteDocument>> {
    return this.run("readonly", (store) => store.get(id), (value) =>
      value === undefined ? { ok: false, error: "not_found" } : isDocument(value) ? { ok: true, value } : { ok: false, error: "invalid_data" });
  }

  save(document: TenoteDocument): Promise<Result<TenoteDocument>> {
    if (!isDocument(document)) return Promise.resolve({ ok: false, error: "invalid_data" });
    const snapshot: TenoteDocument = {
      id: document.id, title: document.title, text: document.text, updatedAt: document.updatedAt,
      spans: document.spans.map(({ start, end, kind, speed }) => ({ start, end, kind, speed })),
    };
    return this.run("readwrite", (store) => store.put(snapshot), () => ({ ok: true, value: snapshot }));
  }

  async saveIfUnchanged(document: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult> {
    if (!isDocument(document) || (expected !== null && (!isDocument(expected) || expected.id !== document.id))) {
      return { ok: false, error: "invalid_data" };
    }
    const snapshot = cloneDocument(document);
    const baseline = expected === null ? null : cloneDocument(expected);
    let db: IDBDatabase | undefined;
    try {
      db = await this.open();
      return await new Promise<CheckedSaveResult>((resolve) => {
        const transaction = db!.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);
        const request = store.get(snapshot.id);
        let outcome: "saved" | "conflict" | "invalid_data" = "conflict";
        request.onsuccess = () => {
          const existing: unknown = request.result;
          if (existing !== undefined && !isDocument(existing)) {
            outcome = "invalid_data";
          } else if (baseline === null ? existing === undefined : existing !== undefined && sameDocument(existing as TenoteDocument, baseline)) {
            store.put(snapshot);
            outcome = "saved";
          }
        };
        transaction.oncomplete = () => resolve(outcome === "saved" ? { ok: true, value: snapshot } : { ok: false, error: outcome });
        transaction.onabort = transaction.onerror = () => resolve({ ok: false, error: "unavailable" });
      });
    } catch {
      return { ok: false, error: "unavailable" };
    } finally {
      db?.close();
    }
  }

  async delete(id: string): Promise<Result<void>> {
    let db: IDBDatabase | undefined;
    try {
      db = await this.open();
      return await new Promise<Result<void>>((resolve) => {
        const transaction = db!.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);
        const request = store.getKey(id);
        let found = false;
        request.onsuccess = () => {
          found = request.result !== undefined;
          if (found) store.delete(id);
        };
        transaction.oncomplete = () => resolve(found ? { ok: true, value: undefined } : { ok: false, error: "not_found" });
        transaction.onabort = transaction.onerror = () => resolve({ ok: false, error: "unavailable" });
      });
    } catch {
      return { ok: false, error: "unavailable" };
    } finally {
      db?.close();
    }
  }

  async deleteIfUnchanged(expected: TenoteDocument): Promise<CheckedDeleteResult> {
    if (!isDocument(expected)) return { ok: false, error: "invalid_data" };
    const baseline = cloneDocument(expected);
    let db: IDBDatabase | undefined;
    try {
      db = await this.open();
      return await new Promise<CheckedDeleteResult>((resolve) => {
        const transaction = db!.transaction(storeName, "readwrite");
        const store = transaction.objectStore(storeName);
        const request = store.get(baseline.id);
        let outcome: "deleted" | "conflict" | "invalid_data" = "conflict";
        request.onsuccess = () => {
          const existing: unknown = request.result;
          if (existing !== undefined && !isDocument(existing)) {
            outcome = "invalid_data";
          } else if (existing !== undefined && sameDocument(existing as TenoteDocument, baseline)) {
            store.delete(baseline.id);
            outcome = "deleted";
          }
        };
        transaction.oncomplete = () => resolve(outcome === "deleted" ? { ok: true, value: undefined } : { ok: false, error: outcome });
        transaction.onabort = transaction.onerror = () => resolve({ ok: false, error: "unavailable" });
      });
    } catch {
      return { ok: false, error: "unavailable" };
    } finally {
      db?.close();
    }
  }
}
