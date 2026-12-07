import type { Result, TenoteDocument } from "../contracts/document.ts";
import type { CheckedDeleteResult, CheckedDocumentRepository, CheckedSaveResult } from "../core/checked-document-repository.ts";
import { sameDocument } from "../core/checked-document-repository.ts";
import { cloneDocument } from "../core/clone-document.ts";
import { isDocument } from "../core/validate-document.ts";
import type { DeletedDocument, DocumentRecovery } from "../contracts/recovery.ts";

export type DocumentTransport = (path: string, init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string }) => Promise<Response>;
type Baseline = { document: TenoteDocument; version: string };
const maxVersion = 9223372036854775807n;
function parseVersion(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= maxVersion;
}
function parseEntry(value: unknown): Baseline | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entry = value as Record<string, unknown>;
  return isDocument(entry.document) && parseVersion(entry.version) ? { document: cloneDocument(entry.document), version: entry.version } : null;
}

/**
 * 未公開の HTTP 接続部品。本文の SHA-256 指紋と版番号だけを保持する。
 * 同じ本文に異なる版を観測した場合は区別できないため、上書きせず競合にする。
 * ログアウト時にはこのインスタンスを破棄し、他アカウントと共有しないこと。
 */
export class HttpDocumentRepository implements CheckedDocumentRepository, DocumentRecovery {
  private readonly transport: DocumentTransport;
  private readonly baselines = new Map<string, string | null>();
  private saturated = false;
  private static readonly maxBaselines = 10_000;
  constructor(transport: DocumentTransport) { this.transport = transport; }
  private async fingerprint(document: TenoteDocument): Promise<string> {
    // 同値判定と同じ項目・順序のみを使う。JSON.stringify は孤立サロゲートも区別して表す。
    const data = JSON.stringify([document.id, document.title, document.text, document.updatedAt,
      document.spans.map(span => [span.start, span.end, span.kind, span.speed])]);
    const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  private async remember(entry: Baseline): Promise<TenoteDocument> {
    const document = cloneDocument(entry.document);
    const key = await this.fingerprint(document);
    if (this.baselines.has(key)) {
      if (this.baselines.get(key) !== entry.version) this.baselines.set(key, null);
    } else if (this.baselines.size < HttpDocumentRepository.maxBaselines) {
      this.baselines.set(key, entry.version);
    } else {
      // 履歴を捨てると同一内容の古い版を新しい版と誤認し得るため、以降は保存を拒否する。
      this.saturated = true;
    }
    return document;
  }
  private async version(document: TenoteDocument): Promise<string | null> {
    const key = await this.fingerprint(cloneDocument(document));
    return this.saturated ? null : this.baselines.get(key) ?? null;
  }
  private async mutate(body: object): Promise<Response> {
    const result = await this.transport("/auth/csrf", { method: "GET" });
    if (!result.ok) throw new Error("csrf unavailable");
    const data: unknown = await result.json();
    if (!data || typeof data !== "object" || !("csrfToken" in data) || typeof data.csrfToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.csrfToken)) throw new Error("bad csrf");
    return this.transport("/api/documents", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": data.csrfToken }, body: JSON.stringify(body) });
  }
  async list(): Promise<Result<TenoteDocument[]>> {
    try {
      const response = await this.transport("/api/documents", { method: "GET" });
      if (!response.ok) return { ok: false, error: "unavailable" };
      const body: unknown = await response.json();
      if (!body || typeof body !== "object" || !("documents" in body) || !Array.isArray(body.documents)) return { ok: false, error: "invalid_data" };
      const entries = body.documents.map(parseEntry);
      if (entries.some(entry => entry === null)) return { ok: false, error: "invalid_data" };
      return { ok: true, value: await Promise.all((entries as Baseline[]).map(entry => this.remember(entry))) };
    } catch { return { ok: false, error: "unavailable" }; }
  }
  async get(id: string): Promise<Result<TenoteDocument>> {
    try {
      const response = await this.transport(`/api/documents?id=${encodeURIComponent(id)}`, { method: "GET" });
      if (response.status === 404) return { ok: false, error: "not_found" };
      if (!response.ok) return { ok: false, error: "unavailable" };
      const entry = parseEntry(await response.json());
      if (!entry || entry.document.id !== id) return { ok: false, error: "invalid_data" };
      return { ok: true, value: await this.remember(entry) };
    } catch { return { ok: false, error: "unavailable" }; }
  }
  // 無条件の上書き・削除は提供しない。画面は必ず比較付きの操作を使う。
  async save(_document: TenoteDocument): Promise<Result<TenoteDocument>> { return { ok: false, error: "unavailable" }; }
  async delete(_id: string): Promise<Result<void>> { return { ok: false, error: "unavailable" }; }
  async saveIfUnchanged(document: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult> {
    if (!isDocument(document) || new Date(document.updatedAt).toISOString() !== document.updatedAt ||
        (expected !== null && (!isDocument(expected) || expected.id !== document.id))) return { ok: false, error: "invalid_data" };
    const snapshot = cloneDocument(document);
    const previous = expected === null ? null : cloneDocument(expected);
    try {
      if (this.saturated) return { ok: false, error: "conflict" };
      const baseline = previous === null ? null : await this.version(previous);
      if (previous !== null && baseline === null) return { ok: false, error: "conflict" };
      const response = await this.mutate(previous === null ? { action: "create", document: snapshot } : { action: "update", document: snapshot, version: baseline });
      if (response.status === 409) return { ok: false, error: "conflict" };
      if (!response.ok) return { ok: false, error: "unavailable" };
      const entry = parseEntry(await response.json());
      const nextVersion = baseline === null ? "0" : String(BigInt(baseline) + 1n);
      if (!entry || entry.document.id !== snapshot.id || entry.version !== nextVersion || !sameDocument(entry.document, snapshot)) return { ok: false, error: "invalid_data" };
      return { ok: true, value: await this.remember(entry) };
    } catch { return { ok: false, error: "unavailable" }; }
  }
  async deleteIfUnchanged(expected: TenoteDocument): Promise<CheckedDeleteResult> {
    if (!isDocument(expected)) return { ok: false, error: "invalid_data" };
    const snapshot = cloneDocument(expected);
    try {
      const version = await this.version(snapshot);
      if (version === null) return { ok: false, error: "conflict" };
      const response = await this.mutate({ action: "delete", id: snapshot.id, version });
      if (response.status === 409) return { ok: false, error: "conflict" };
      if (!response.ok) return { ok: false, error: "unavailable" };
      const value: unknown = await response.json();
      if (!value || typeof value !== "object" || !("version" in value) || value.version !== String(BigInt(version) + 1n)) return { ok: false, error: "invalid_data" };
      return { ok: true, value: undefined };
    } catch { return { ok: false, error: "unavailable" }; }
  }
  async listDeleted(): Promise<Result<DeletedDocument[]>> {
    try {
      const result = await this.transport("/api/documents?deleted=1", { method: "GET" });
      if (!result.ok) return { ok: false, error: "unavailable" };
      const body: unknown = await result.json();
      if (!body || typeof body !== "object" || !("documents" in body) || !Array.isArray(body.documents)) return { ok: false, error: "invalid_data" };
      const values: unknown[] = body.documents;
      if (!values.every(value => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return false;
        const doc = value as Record<string, unknown>;
        return typeof doc.id === "string" && doc.id.length > 0 && typeof doc.title === "string" && parseVersion(doc.version) &&
          typeof doc.deletedAt === "string" && Number.isFinite(Date.parse(doc.deletedAt)) &&
          typeof doc.expiresAt === "string" && Number.isFinite(Date.parse(doc.expiresAt));
      })) return { ok: false, error: "invalid_data" };
      return { ok: true, value: (values as DeletedDocument[]).map(({ id, title, version, deletedAt, expiresAt }) => ({ id, title, version, deletedAt, expiresAt })) };
    } catch { return { ok: false, error: "unavailable" }; }
  }
  async restore(document: DeletedDocument): Promise<CheckedDeleteResult> {
    if (!document || typeof document.id !== "string" || !document.id || !parseVersion(document.version) || BigInt(document.version) === maxVersion) return { ok: false, error: "invalid_data" };
    try {
      const result = await this.mutate({ action: "restore", id: document.id, version: document.version });
      if (result.status === 409) return { ok: false, error: "conflict" };
      if (!result.ok) return { ok: false, error: "unavailable" };
      const body: unknown = await result.json();
      if (!body || typeof body !== "object" || !("version" in body) || body.version !== String(BigInt(document.version) + 1n)) return { ok: false, error: "invalid_data" };
      return { ok: true, value: undefined };
    } catch { return { ok: false, error: "unavailable" }; }
  }
}
