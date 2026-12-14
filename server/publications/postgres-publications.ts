import type { ArticleCard, ArticlePage, PublicArticle, PublicProfile } from "../../src/contracts/publication.ts";
import { createExcerpt } from "../../src/core/excerpt.ts";
import { isDocument } from "../../src/core/validate-document.ts";
import { normalizeTags, validPublicProfile } from "../../src/core/publication-validation.ts";

type Row = Record<string, unknown>;
export type PublicationQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;
const validId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 256 && !value.includes("\0");
const validVersion = (value: unknown): value is string => typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n;
const fields = `a.document_id AS id, a.title, a.text_body, a.spans, a.tags,
  COALESCE(NULLIF(p.display_name, ''), 'tenote ユーザー') AS author, COALESCE(p.bio, '') AS author_bio,
  to_char(a.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS published_at`;
const cardFields = `a.document_id AS id, a.title, left(a.text_body, 1001) AS excerpt_source, a.tags,
  COALESCE(NULLIF(p.display_name, ''), 'tenote ユーザー') AS author,
  to_char(a.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS published_at`;
/** 先頭 1001 文字までの本文から抜粋を作る。1000 文字を超えていたら 1000 文字で切り、途中で切ったことを反映する。 */
function excerptOf(head: string): string {
  const chars = Array.from(head).slice(0, 1001);
  const cut = chars.length > 1000;
  return createExcerpt(cut ? chars.slice(0, 1000).join("") : chars.join(""), { truncatedSource: cut });
}
function article(row: Row): PublicArticle {
  const document = { id: row.id, title: row.title, text: row.text_body, spans: row.spans, updatedAt: row.published_at };
  const tags = normalizeTags(row.tags);
  if (!isDocument(document) || !tags || !Array.isArray(row.tags) || tags.length !== row.tags.length ||
    typeof row.author !== "string" || !row.author || typeof row.author_bio !== "string" || typeof row.published_at !== "string") throw new Error("公開記事が不正です");
  // 抜粋は先頭 1001 文字だけから作る（一覧と同じ）。全文を字句解析すると巨大な記事で遅く、深い入れ子で失敗する。
  return { id: document.id, title: document.title, text: document.text, spans: document.spans,
    excerpt: excerptOf(document.text.slice(0, 4004)), author: row.author, authorBio: row.author_bio, tags, publishedAt: row.published_at };
}
function card(row: Row): ArticleCard {
  const tags = normalizeTags(row.tags);
  if (!validId(row.id) || typeof row.title !== "string" || typeof row.excerpt_source !== "string" ||
    typeof row.author !== "string" || !row.author || typeof row.published_at !== "string" || !Number.isFinite(Date.parse(row.published_at)) ||
    !tags || !Array.isArray(row.tags) || tags.length !== row.tags.length) throw new Error("公開記事が不正です");
  // 一覧は先頭 1001 文字だけ読む。
  return { id: row.id, title: row.title, excerpt: excerptOf(row.excerpt_source),
    author: row.author, tags, publishedAt: row.published_at };
}
/** 公開内容は保存済み版の写し。所有者と版を SQL 内で確認する。 */
export function createPostgresPublicationRepository(query: PublicationQuery) {
  return {
    async publishedIds(owner: string): Promise<string[]> {
      if (!validId(owner)) throw new Error("所有者が不正です");
      const rows = await query(`SELECT a.document_id FROM tenote_public_articles a JOIN tenote_documents d
        ON d.id = a.document_id AND d.owner_id = a.owner_id
        WHERE a.owner_id = $1 AND a.is_public AND d.deleted_at IS NULL`, [owner]);
      return rows.map(row => { if (!validId(row.document_id)) throw new Error("記事が不正です"); return row.document_id; });
    },
    async profile(owner: string): Promise<PublicProfile> {
      if (!validId(owner)) throw new Error("所有者が不正です");
      const rows = await query("SELECT display_name, bio FROM tenote_public_profiles WHERE owner_id = $1", [owner]);
      if (!rows.length) return { displayName: "", bio: "" };
      const profile = { displayName: rows[0].display_name, bio: rows[0].bio };
      if (!validPublicProfile(profile)) throw new Error("プロフィールが不正です");
      return profile;
    },
    async updateProfile(owner: string, profile: PublicProfile): Promise<void> {
      if (!validId(owner) || !validPublicProfile(profile)) throw new Error("プロフィールが不正です");
      await query(`INSERT INTO tenote_public_profiles (owner_id, display_name, bio) VALUES ($1, $2, $3)
        ON CONFLICT (owner_id) DO UPDATE SET display_name = EXCLUDED.display_name, bio = EXCLUDED.bio`,
      [owner, profile.displayName.trim(), profile.bio]);
    },
    async publish(owner: string, id: string, version: string, rawTags: unknown): Promise<boolean> {
      const tags = normalizeTags(rawTags);
      if (!validId(owner) || !validId(id) || !validVersion(version) || !tags) return false;
      const rows = await query(`WITH locked AS MATERIALIZED (
        SELECT id, owner_id, title, text_body, spans, version FROM tenote_documents
        WHERE owner_id = $1 AND id = $2 AND version = $3::bigint AND deleted_at IS NULL FOR UPDATE
      ) INSERT INTO tenote_public_articles (document_id, owner_id, title, text_body, spans, tags, source_version, is_public, published_at)
        SELECT id, owner_id, title, text_body, spans, ARRAY(SELECT jsonb_array_elements_text($4::jsonb)), version, true, clock_timestamp() FROM locked
        ON CONFLICT (document_id) DO UPDATE SET title = EXCLUDED.title, text_body = EXCLUDED.text_body,
          spans = EXCLUDED.spans, tags = EXCLUDED.tags, source_version = EXCLUDED.source_version,
          is_public = true, published_at = EXCLUDED.published_at
        WHERE tenote_public_articles.owner_id = EXCLUDED.owner_id RETURNING document_id`, [owner, id, version, JSON.stringify(tags)]);
      return rows.length === 1;
    },
    async unpublish(owner: string, id: string): Promise<boolean> {
      if (!validId(owner) || !validId(id)) return false;
      return (await query("UPDATE tenote_public_articles SET is_public = false WHERE owner_id = $1 AND document_id = $2 AND is_public RETURNING document_id", [owner, id])).length === 1;
    },
    async status(owner: string, id: string): Promise<{ published: boolean; tags: string[] } | null> {
      if (!validId(owner) || !validId(id)) return null;
      const rows = await query(`SELECT a.is_public, a.tags FROM tenote_documents d LEFT JOIN tenote_public_articles a
        ON a.document_id = d.id AND a.owner_id = d.owner_id WHERE d.owner_id = $1 AND d.id = $2 AND d.deleted_at IS NULL`, [owner, id]);
      if (!rows.length) return null;
      const tags = rows[0].tags === null ? [] : normalizeTags(rows[0].tags);
      if (!tags) throw new Error("タグが不正です");
      return { published: rows[0].is_public === true, tags };
    },
    async list(search: string, tag: string, offset: number): Promise<ArticlePage> {
      if (typeof search !== "string" || Array.from(search).length > 100 || search.includes("\0") ||
          typeof tag !== "string" || (tag !== "" && !normalizeTags([tag])) || !Number.isInteger(offset) || offset < 0 || offset > 10000) throw new Error("検索条件が不正です");
      const normalizedTag = tag ? normalizeTags([tag])![0] : "";
      const rows = await query(`SELECT ${cardFields} FROM tenote_public_articles a JOIN tenote_documents d ON d.id = a.document_id AND d.owner_id = a.owner_id
        LEFT JOIN tenote_public_profiles p ON p.owner_id = a.owner_id WHERE a.is_public AND d.deleted_at IS NULL
        AND ($1 = '' OR position(lower($1) IN lower(a.title)) > 0 OR position(lower($1) IN lower(a.text_body)) > 0)
        AND ($2 = '' OR $2 = ANY(a.tags)) ORDER BY a.published_at DESC, a.document_id DESC LIMIT 21 OFFSET $3::int`, [search.trim(), normalizedTag, String(offset)]);
      return { articles: rows.slice(0, 20).map(card), nextCursor: rows.length > 20 && offset < 10000 ? String(offset + 20) : null };
    },
    async get(id: string): Promise<PublicArticle | null> {
      if (!validId(id)) return null;
      const rows = await query(`SELECT ${fields} FROM tenote_public_articles a JOIN tenote_documents d ON d.id = a.document_id AND d.owner_id = a.owner_id
        LEFT JOIN tenote_public_profiles p ON p.owner_id = a.owner_id WHERE a.document_id = $1 AND a.is_public AND d.deleted_at IS NULL`, [id]);
      return rows.length ? article(rows[0]) : null;
    },
    async tags(after = ""): Promise<{ tags: string[]; nextCursor: string | null }> {
      if (after && !normalizeTags([after])) throw new Error("タグが不正です");
      const rows = await query(`SELECT DISTINCT tag FROM tenote_public_articles a JOIN tenote_documents d ON d.id = a.document_id AND d.owner_id = a.owner_id
        CROSS JOIN LATERAL unnest(a.tags) AS tag WHERE a.is_public AND d.deleted_at IS NULL AND ($1 = '' OR tag > $1) ORDER BY tag LIMIT 51`, [after]);
      const tags = rows.slice(0, 50).map(row => { if (typeof row.tag !== "string" || !normalizeTags([row.tag])) throw new Error("タグが不正です"); return row.tag; });
      return { tags, nextCursor: rows.length > 50 ? tags[tags.length - 1] : null };
    },
  };
}
