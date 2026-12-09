import type { ArticlePage, PublicArticle, PublicProfile } from "../contracts/publication.ts";
import type { DocumentTransport } from "./http-document-repository.ts";

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("応答が不正です");
  return value as Record<string, unknown>;
}
export class HttpPublications {
  constructor(private readonly transport: DocumentTransport) {}
  private async read(path: string): Promise<Record<string, unknown>> {
    const response = await this.transport(path, { method: "GET" });
    if (!response.ok) throw new Error(response.status === 404 ? "見つかりません" : "読み込めませんでした");
    return object(await response.json());
  }
  private async write(path: string, body: object): Promise<void> {
    const csrf = object(await (await this.transport("/auth/csrf", { method: "GET" })).json()).csrfToken;
    if (typeof csrf !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(csrf)) throw new Error("操作を確認できませんでした");
    const response = await this.transport(path, { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(response.status === 409 ? "文書が更新されています。開き直してください。" : "操作できませんでした");
  }
  async list(q = "", tag = "", cursor = ""): Promise<ArticlePage> {
    const params = new URLSearchParams(); if (q) params.set("q", q); if (tag) params.set("tag", tag); if (cursor) params.set("cursor", cursor);
    const result = await this.read(`/api/articles${params.size ? `?${params}` : ""}`);
    if (!Array.isArray(result.articles) || !(result.nextCursor === null || typeof result.nextCursor === "string")) throw new Error("応答が不正です");
    return result as unknown as ArticlePage;
  }
  async article(id: string): Promise<PublicArticle> { return (await this.read(`/api/articles?id=${encodeURIComponent(id)}`)).article as PublicArticle; }
  async tags(cursor = ""): Promise<{ tags: string[]; nextCursor: string | null }> {
    const params = new URLSearchParams({ tags: "1" }); if (cursor) params.set("cursor", cursor);
    const result = await this.read(`/api/articles?${params}`);
    if (!Array.isArray(result.tags) || !result.tags.every(x => typeof x === "string") || !(result.nextCursor === null || typeof result.nextCursor === "string")) throw new Error("応答が不正です");
    return result as { tags: string[]; nextCursor: string | null };
  }
  async status(id: string): Promise<{ published: boolean; tags: string[] }> {
    const result = await this.read(`/api/articles?status=${encodeURIComponent(id)}`);
    if (typeof result.published !== "boolean" || !Array.isArray(result.tags) || !result.tags.every(x => typeof x === "string")) throw new Error("応答が不正です");
    return result as { published: boolean; tags: string[] };
  }
  async publishedIds(): Promise<string[]> {
    const result = await this.read("/api/articles?statuses=1");
    if (!Array.isArray(result.publishedIds) || !result.publishedIds.every(x => typeof x === "string")) throw new Error("応答が不正です");
    return result.publishedIds as string[];
  }
  async profile(): Promise<PublicProfile> { return (await this.read("/api/profile")).profile as PublicProfile; }
  async setProfile(profile: PublicProfile): Promise<void> { await this.write("/api/profile", profile); }
  async publish(id: string, version: string, tags: string[]): Promise<void> { await this.write("/api/articles", { action: "publish", id, version, tags }); }
  async unpublish(id: string): Promise<void> { await this.write("/api/articles", { action: "unpublish", id }); }
}
