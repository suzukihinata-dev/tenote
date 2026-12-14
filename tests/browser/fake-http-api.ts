import { createExcerpt } from "../../src/core/excerpt.ts";
import type { TenoteDocument, TextSpan } from "../../src/contracts/document.ts";
import type { DocumentTransport } from "../../src/infrastructure/http-document-repository.ts";

/**
 * 本番の HTTP API（認証・記事・共有・公開記事・プロフィール）を、ブラウザー内だけで模擬する。
 * 状態は sessionStorage に JSON で保存し、再読み込みしても保つ。Neon や実サーバーには接続しない。
 * 応答の形は server/ 以下の実装に合わせる。入力検証は画面の確認に必要な範囲に限る。
 */
export const FAKE_API_KEY = "tenote-fake-api";
/** 失敗の再現用。sessionStorage のこのキーに "deleted-list"（削除一覧の取得）、"restore-conflict"（復元）をコンマ区切りで入れると、その操作が失敗する。 */
export const FAKE_FAILURE_KEY = "tenote-fake-api-failures";
/** 遅い通信の再現用。sessionStorage のこのキーにミリ秒を入れると、公開記事1件の取得をその分だけ遅らせる。 */
export const FAKE_ARTICLE_DELAY_KEY = "tenote-fake-api-article-delay";
const CSRF = "A".repeat(43);

interface StoredDocument { owner: string; document: TenoteDocument; version: string; deleted: boolean; deletedAt: string | null }
interface StoredShare { id: string; owner: string; documentId: string; token: string; mode: "snapshot" | "latest"; createdAt: string; revoked: boolean; snapshot: { title: string; text: string; spans: TextSpan[] } }
interface StoredArticle { owner: string; title: string; text: string; spans: TextSpan[]; tags: string[]; publishedAt: string; isPublic: boolean; sourceVersion: string }

export interface FakeApiState {
  /** ログイン中のユーザー名。null はログアウト状態。 */
  user: string | null;
  /** ユーザー名とパスワード。 */
  users: Record<string, string>;
  documents: Record<string, StoredDocument>;
  shares: StoredShare[];
  articles: Record<string, StoredArticle>;
  profiles: Record<string, { displayName: string; bio: string }>;
}

export function emptyFakeApiState(): FakeApiState {
  return { user: null, users: {}, documents: {}, shares: [], articles: {}, profiles: {} };
}

function excerpt(text: string): string {
  // 本物のサーバーと同じく、一覧も詳細も先頭 1001 文字を読み、1000 文字を超えていれば切って渡す。
  const chars = Array.from(text).slice(0, 1001); const cut = chars.length > 1000;
  return createExcerpt(cut ? chars.slice(0, 1000).join("") : chars.join(""), { truncatedSource: cut });
}

function shareToken(): string {
  // 本番と同じ 43 文字の base64url 形式。共有ごとに異なる値にする。
  return (crypto.randomUUID().replace(/-/g, "") + CSRF).slice(0, 43);
}

/** 模擬 API の通信。呼び出しごとに sessionStorage を読み書きする。 */
export function createFakeTransport(storage: Storage = sessionStorage): DocumentTransport {
  const load = (): FakeApiState => ({ ...emptyFakeApiState(), ...JSON.parse(storage.getItem(FAKE_API_KEY) ?? "null") });
  const save = (state: FakeApiState): void => storage.setItem(FAKE_API_KEY, JSON.stringify(state));
  const json = (body: unknown, status = 200): Response => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const author = (state: FakeApiState, owner: string): string => state.profiles[owner]?.displayName.trim() || "tenote ユーザー";
  const visible = (state: FakeApiState, id: string): StoredArticle | null => {
    const article = state.articles[id];
    const source = state.documents[id];
    return article && article.isPublic && source && !source.deleted ? article : null;
  };

  return async (path, init) => {
    const state = load();
    const url = new URL(path, "https://tenote.invalid");
    const method = init.method;
    const body = (): Record<string, unknown> => JSON.parse(init.body ?? "{}");

    // 認証
    if (url.pathname === "/auth/csrf") return json({ csrfToken: CSRF });
    // 本番と同じく本人のユーザー名を返す。失敗の再現に "session-username" を入れると、ユーザー名を返さない古いサーバーと同じ応答にする。
    if (url.pathname === "/auth/session") {
      const withoutName = storage.getItem(FAKE_FAILURE_KEY)?.split(",").includes("session-username");
      return json(state.user === null ? { authenticated: false } : withoutName ? { authenticated: true } : { authenticated: true, username: state.user });
    }
    if (url.pathname === "/auth/register") {
      const input = body();
      // 本番と同じく、既存ユーザーかどうかを応答で区別しない。
      if (typeof input.username === "string" && typeof input.password === "string" && !(input.username in state.users)) {
        state.users[input.username] = input.password; save(state);
      }
      return json({ accepted: true }, 202);
    }
    if (url.pathname === "/auth/login") {
      const input = body();
      if (typeof input.username !== "string" || state.users[input.username] !== input.password) return json({ error: "ログインできませんでした" }, 401);
      state.user = input.username; save(state);
      return json({ ok: true });
    }
    if (url.pathname === "/auth/logout") { state.user = null; save(state); return json(null, 204); }
    if (url.pathname === "/auth/delete-account") {
      const input = body();
      const user = state.user;
      if (!user) return json({ error: "ログインし直してください" }, 401);
      if (input.username !== user || state.users[user] !== input.password) return json({ error: "本人確認ができませんでした" }, 401);
      delete state.users[user];
      for (const [id, item] of Object.entries(state.documents)) if (item.owner === user) { delete state.documents[id]; delete state.articles[id]; }
      state.shares = state.shares.filter(item => item.owner !== user);
      delete state.profiles[user];
      state.user = null; save(state);
      return json({ ok: true });
    }

    // 共有リンクの閲覧（ログイン不要）
    if (url.pathname === "/api/shared") {
      const token = init.headers?.["X-Share-Token"];
      const share = state.shares.find(item => item.token === token && !item.revoked);
      const source = share ? state.documents[share.documentId] : undefined;
      if (!share || !source || source.deleted) return json({ error: "見つかりません" }, 404);
      const { title, text, spans } = share.mode === "snapshot" ? share.snapshot : source.document;
      return json({ document: { title, text, spans } });
    }

    // 公開記事（一覧・記事・タグはログイン不要）
    if (url.pathname === "/api/articles" && method === "GET" && !url.searchParams.has("status") && !url.searchParams.has("statuses")) {
      if (url.searchParams.has("id")) {
        const wait = Number(storage.getItem(FAKE_ARTICLE_DELAY_KEY) ?? "0");
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        const id = url.searchParams.get("id") ?? "";
        const article = visible(state, id);
        if (!article) return json({ error: "記事が見つかりません" }, 404);
        return json({ article: { id, title: article.title, text: article.text, spans: article.spans, excerpt: excerpt(article.text),
          author: author(state, article.owner), authorBio: state.profiles[article.owner]?.bio ?? "", tags: article.tags, publishedAt: article.publishedAt } });
      }
      const ids = Object.keys(state.articles).filter(id => visible(state, id));
      if (url.searchParams.has("tags")) {
        const after = url.searchParams.get("cursor") ?? "";
        const tags = [...new Set(ids.flatMap(id => state.articles[id].tags))].sort().filter(tag => !after || tag > after);
        return json({ tags: tags.slice(0, 50), nextCursor: tags.length > 50 ? tags[49] : null });
      }
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const tag = url.searchParams.get("tag") ?? "";
      const offset = Number(url.searchParams.get("cursor") ?? "0");
      const matched = ids.filter(id => {
        const article = state.articles[id];
        return (!q || article.title.toLowerCase().includes(q) || article.text.toLowerCase().includes(q)) && (!tag || article.tags.includes(tag));
      }).sort((left, right) => state.articles[right].publishedAt.localeCompare(state.articles[left].publishedAt) || right.localeCompare(left));
      const page = matched.slice(offset, offset + 21);
      return json({
        articles: page.slice(0, 20).map(id => {
          const article = state.articles[id];
          return { id, title: article.title, excerpt: excerpt(article.text), author: author(state, article.owner), tags: article.tags, publishedAt: article.publishedAt };
        }),
        nextCursor: page.length > 20 ? String(offset + 20) : null,
      });
    }

    const user = state.user;
    if (!user) return json({ error: "ログインしてください" }, 401);

    if (url.pathname === "/api/profile") {
      if (method === "GET") return json({ profile: state.profiles[user] ?? { displayName: "", bio: "" } });
      const input = body();
      state.profiles[user] = { displayName: String(input.displayName ?? "").trim(), bio: String(input.bio ?? "") }; save(state);
      return json({ ok: true });
    }

    if (url.pathname === "/api/articles") {
      if (method === "GET") {
        if (url.searchParams.get("statuses") === "1") {
          return json({ publishedIds: Object.keys(state.articles).filter(id => state.articles[id].owner === user && visible(state, id)) });
        }
        const id = url.searchParams.get("status") ?? "";
        const source = state.documents[id];
        if (!source || source.owner !== user || source.deleted) return json({ error: "記事が見つかりません" }, 404);
        const article = state.articles[id];
        return json({ published: Boolean(article?.isPublic), tags: article?.tags ?? [] });
      }
      const input = body();
      const id = String(input.id ?? "");
      const source = state.documents[id];
      if (input.action === "publish") {
        if (!source || source.owner !== user || source.deleted || source.version !== input.version) return json({ error: "保存済みの記事が変更されました。開き直してください。" }, 409);
        state.articles[id] = { owner: user, title: source.document.title, text: source.document.text, spans: source.document.spans,
          tags: Array.isArray(input.tags) ? input.tags.map(String) : [], publishedAt: new Date().toISOString(), isPublic: true, sourceVersion: source.version };
        save(state);
        return json({ ok: true });
      }
      if (input.action === "unpublish") {
        const article = state.articles[id];
        if (!article || article.owner !== user || !article.isPublic) return json({ error: "記事が見つかりません" }, 404);
        article.isPublic = false; save(state);
        return json({ ok: true });
      }
      return json({ error: "入力を確認してください" }, 400);
    }

    if (url.pathname === "/api/shares") {
      if (method === "GET") {
        const id = url.searchParams.get("documentId");
        return json({ shares: state.shares.filter(item => item.owner === user && item.documentId === id).map(({ id, mode, createdAt, revoked }) => ({ id, mode, createdAt, revoked })) });
      }
      const input = body();
      if (input.action === "create") {
        const source = state.documents[String(input.documentId)];
        if (!source || source.owner !== user || source.deleted) return json({ error: "見つかりません" }, 404);
        const mode = input.mode === "latest" ? "latest" : "snapshot";
        const share: StoredShare = { id: crypto.randomUUID(), owner: user, documentId: source.document.id, token: shareToken(), mode,
          createdAt: new Date().toISOString(), revoked: false, snapshot: { title: source.document.title, text: source.document.text, spans: source.document.spans } };
        state.shares.push(share); save(state);
        return json({ token: share.token, share: { id: share.id, mode, createdAt: share.createdAt, revoked: false } }, 201);
      }
      const share = state.shares.find(item => item.id === input.shareId && item.owner === user && !item.revoked);
      if (!share) return json({ error: "見つかりません" }, 404);
      share.revoked = true; save(state);
      return json({ ok: true });
    }

    if (url.pathname === "/api/documents") {
      if (method === "GET") {
        if (url.search === "?deleted=1") {
          if (storage.getItem(FAKE_FAILURE_KEY)?.split(",").includes("deleted-list")) return json({ error: "失敗" }, 500);
          return json({ documents: Object.values(state.documents).filter(item => item.owner === user && item.deleted).map(({ document, version, deletedAt }) => {
            const deleted = deletedAt ?? new Date().toISOString();
            return { id: document.id, title: document.title, version, deletedAt: deleted, expiresAt: new Date(Date.parse(deleted) + 30 * 86_400_000).toISOString() };
          }) });
        }
        const id = url.searchParams.get("id");
        if (id === null) return json({ documents: Object.values(state.documents).filter(item => item.owner === user && !item.deleted).map(({ document, version }) => ({ document, version })) });
        const found = state.documents[id];
        return found && found.owner === user && !found.deleted ? json({ document: found.document, version: found.version }) : json({ error: "見つかりません" }, 404);
      }
      const input = body();
      const document = input.document as TenoteDocument | undefined;
      const id = String(document?.id ?? input.id ?? "");
      const found = state.documents[id];
      if (input.action === "create") {
        if (found || !document) return json({ error: "競合しました" }, 409);
        state.documents[id] = { owner: user, document, version: "0", deleted: false, deletedAt: null };
        save(state);
        return json({ document, version: "0" }, 201);
      }
      if (input.action === "restore" && storage.getItem(FAKE_FAILURE_KEY)?.split(",").includes("restore-conflict")) return json({ error: "競合しました" }, 409);
      if (!found || found.owner !== user || found.version !== input.version || (input.action === "restore" ? !found.deleted : found.deleted)) return json({ error: "競合しました" }, 409);
      found.version = String(Number(found.version) + 1);
      if (input.action === "delete") { found.deleted = true; found.deletedAt = new Date().toISOString(); }
      else if (input.action === "restore") { found.deleted = false; found.deletedAt = null; }
      else if (document) found.document = document;
      save(state);
      return input.action === "delete" || input.action === "restore" ? json({ version: found.version }) : json({ document: found.document, version: found.version });
    }
    return json({ error: "見つかりません" }, 404);
  };
}

/** 区間ごとの入力属性から本文と範囲を作る。種類と速度の組を指定し、画面確認用の記事を用意する。 */
export function composeDocument(parts: ReadonlyArray<readonly [string, TextSpan["kind"] | null, TextSpan["speed"]?]>): { text: string; spans: TextSpan[] } {
  let text = "";
  const spans: TextSpan[] = [];
  for (const [part, kind, speed = "unknown"] of parts) {
    const start = text.length;
    text += part;
    if (kind && part.length > 0) spans.push({ start, end: text.length, kind, speed });
  }
  return { text, spans };
}
