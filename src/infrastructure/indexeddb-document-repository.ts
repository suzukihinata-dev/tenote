import type { Result, TenoteDocument } from "../contracts/document.ts";
import { cloneDocument } from "../core/clone-document.ts";
import { sameDocument } from "../core/checked-document-repository.ts";
import type { CheckedDeleteResult, CheckedDocumentRepository, CheckedSaveResult } from "../core/checked-document-repository.ts";

const storeName = "documents";
const kinds = new Set(["typed", "pasted", "unknown"]);
const speeds = new Set(["slow", "medium", "fast", "unknown"]);

/** UTC の日付時刻として解釈でき、存在しない日付を正規化していないことを確認する。 */
function isUtcTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]00:00)$/.exec(value);
  if (!match) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 19) === match[1];
}

function isDocument(value: unknown): value is TenoteDocument {
  if (typeof value !== "object" || value === null) return false;
  const doc = value as Record<string, unknown>;
  if (typeof doc.id !== "string" || !doc.id || typeof doc.title !== "string" || typeof doc.text !== "string" ||
      !isUtcTimestamp(doc.updatedAt) || !Array.isArray(doc.spans)) return false;
  const text = doc.text;
  const ranges: { start: number; end: number }[] = [];
  const valid = doc.spans.every((span: unknown) => {
    if (typeof span !== "object" || span === null) return false;
    const part = span as Record<string, unknown>;
    if (typeof part.start !== "number" || typeof part.end !== "number" || !Number.isInteger(part.start) ||
        !Number.isInteger(part.end) || part.start < 0 || part.start >= part.end || part.end > text.length ||
        typeof part.kind !== "string" || !kinds.has(part.kind) || typeof part.speed !== "string" || !speeds.has(part.speed) ||
        (part.kind !== "typed" && part.speed !== "unknown")) return false;
    ranges.push({ start: part.start, end: part.end });
    return true;
  });
  ranges.sort((a, b) => a.start - b.start);
  return valid && ranges.every((range, index) => index === 0 || ranges[index - 1].end <= range.start);
}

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
