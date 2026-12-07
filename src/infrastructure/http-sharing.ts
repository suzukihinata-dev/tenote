import type { DocumentTransport } from "./http-document-repository.ts";
import type { ShareMode, SharedDocument } from "../core/shared-document.ts";
import { isDocument } from "../core/validate-document.ts";
export interface ShareSummary { id: string; mode: ShareMode; createdAt: string; revoked: boolean }
function summary(value: unknown): ShareSummary {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid share");
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(item.id) ||
      (item.mode !== "snapshot" && item.mode !== "latest") || typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt)) || typeof item.revoked !== "boolean") throw new Error("invalid share");
  return { id: item.id, mode: item.mode, createdAt: item.createdAt, revoked: item.revoked };
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid response");
  return value as Record<string, unknown>;
}
export class HttpSharing {
  private readonly transport: DocumentTransport;
  constructor(transport: DocumentTransport) { this.transport = transport; }
  private async post(body: object): Promise<Record<string, unknown>> {
    const csrf = await this.transport("/auth/csrf", { method: "GET" });
    if (!csrf.ok) throw new Error("csrf unavailable");
    const token = record(await csrf.json()).csrfToken;
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("invalid csrf");
    const response = await this.transport("/api/shares", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error("share unavailable");
    return record(await response.json());
  }
  async create(documentId: string, mode: ShareMode): Promise<{ token: string; share: ShareSummary }> {
    const data = await this.post({ action: "create", documentId, mode });
    if (typeof data.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.token)) throw new Error("invalid token");
    const share = summary(data.share);
    if (share.mode !== mode || share.revoked) throw new Error("invalid share");
    return { token: data.token, share };
  }
  async list(documentId: string): Promise<ShareSummary[]> {
    const response = await this.transport(`/api/shares?documentId=${encodeURIComponent(documentId)}`, { method: "GET" });
    if (!response.ok) throw new Error("share unavailable");
    const data = record(await response.json());
    if (!Array.isArray(data.shares)) throw new Error("invalid shares");
    return data.shares.map(summary);
  }
  async revoke(shareId: string): Promise<void> {
    const data = await this.post({ action: "revoke", shareId });
    if (data.ok !== true) throw new Error("invalid response");
  }
  async resolve(token: string): Promise<SharedDocument | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const response = await this.transport("/api/shared", { method: "GET", headers: { "X-Share-Token": token } });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("share unavailable");
    const item = record(record(await response.json()).document);
    const document = { id: "shared", title: item.title, text: item.text, spans: item.spans, updatedAt: "2026-01-01T00:00:00.000Z" };
    if (!isDocument(document)) throw new Error("invalid document");
    return { title: document.title, text: document.text, spans: document.spans };
  }
}
