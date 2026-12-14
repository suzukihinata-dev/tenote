import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createPostgresPublicationRepository } from "../../server/publications/postgres-publications.ts";
import { createPublicationHttpHandler } from "../../server/publications/http.ts";
import { createPostgresDocumentRepository } from "../../server/documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "../../server/documents/postgres-recovery.ts";
import { validateTestDatabase } from "./validate-test-database.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL が必要です");
validateTestDatabase(address);
test("公開記事は本人の保存で更新され、未公開や他人の文書を漏らさない", async () => {
  const schema = `tenote_test_${randomUUID().replaceAll("-", "")}`;
  const client = new pg.Client({ connectionString: address }); await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`); await client.query(`SET search_path TO "${schema}"`);
    for (const file of ["../../server/auth/sql/credentials.candidate.sql", "../../server/documents/sql/documents.candidate.sql", "../../server/publications/sql/public-feed.candidate.sql"]) {
      await client.query(await readFile(new URL(file, import.meta.url), "utf8"));
    }
    const alice = randomUUID(), bob = randomUUID();
    await client.query("INSERT INTO tenote_credentials (id, username, password_hash) VALUES ($1, 'alice', 'secret-a'), ($2, 'bob', 'secret-b')", [alice, bob]);
    const query = async (sql: string, values: string[]) => (await client.query(sql, values)).rows;
    const articles = createPostgresPublicationRepository(query);
    const docs = createPostgresDocumentRepository(query);
    const recovery = createPostgresRecoveryRepository(query);
    const doc = { id: "alice-doc", title: "公開前の記事", text: "元の本文", spans: [{ start: 0, end: 4, kind: "typed" as const, speed: "fast" as const }], updatedAt: "2026-12-08T00:00:00.000Z" };
    assert.ok(await docs.create(alice, doc));
    assert.ok(await docs.create(bob, { ...doc, id: "bob-private", title: "秘密の文書" }));
    assert.deepEqual((await articles.list("", "", 0)).articles, []);
    assert.equal(await articles.get("alice-doc"), null);
    assert.equal(await articles.publish(bob, "alice-doc", "0", ["盗用"]), false);
    assert.equal(await articles.publish(alice, "alice-doc", "0", [" ＡＩ ", "AI", "日本語"]), true);
    assert.deepEqual(await articles.publishedIds(alice), ["alice-doc"]);
    assert.deepEqual(await articles.publishedIds(bob), []);
    assert.deepEqual(await articles.tags(), { tags: ["AI", "日本語"], nextCursor: null });
    await articles.updateProfile(alice, { displayName: "筆者", bio: "紹介" });
    const first = await articles.get("alice-doc"); assert.ok(first);
    assert.equal(first.author, "筆者"); assert.equal(first.text, "元の本文");
    assert.deepEqual(first.tags, ["AI", "日本語"]);
    assert.deepEqual(Object.keys(first).sort(), ["author", "authorBio", "excerpt", "id", "publishedAt", "spans", "tags", "text", "title"].sort());
    assert.equal(first.authorBio, "紹介");
    assert.equal((await articles.list("秘密", "", 0)).articles.length, 0);
    assert.equal((await articles.list("公開前", "AI", 0)).articles.length, 1);
    assert.equal((await articles.list("公開前", "別タグ", 0)).articles.length, 0);
    assert.ok(await docs.update(alice, { ...doc, title: "下書きの変更" }, "0"));
    assert.equal((await articles.get("alice-doc"))?.title, "下書きの変更");
    assert.equal(await articles.publish(alice, "alice-doc", "0", []), false);
    assert.equal(await articles.publish(alice, "alice-doc", "1", ["更新"]), true);
    assert.equal((await articles.get("alice-doc"))?.title, "下書きの変更");
    assert.equal(await articles.unpublish(bob, "alice-doc"), false);
    assert.equal(await articles.unpublish(alice, "alice-doc"), true);
    assert.equal(await articles.get("alice-doc"), null);
    assert.equal((await articles.list("", "", 0)).articles.length, 0);
    assert.equal(await articles.publish(alice, "alice-doc", "1", []), true);
    assert.equal(await recovery.markDeleted(alice, "alice-doc", "1"), "2");
    assert.equal(await articles.get("alice-doc"), null);
    assert.equal(await recovery.restore(alice, "alice-doc", "2"), "3");
    assert.equal(await articles.get("alice-doc"), null);
    assert.deepEqual(await articles.status(alice, "alice-doc"), { published: false, tags: [] });
    // 抜粋の境界：1000 文字ちょうどは「…」なし、1001 文字は「…」あり、1000 文字目にサロゲートペアがまたがっても壊れない。
    const excerptCases = [
      { id: "ex-1000", text: "あ".repeat(1000), ellipsis: false },
      { id: "ex-1001", text: "あ".repeat(1001), ellipsis: true },
      { id: "ex-pair", text: "あ".repeat(999) + "😀" + "い", ellipsis: true }
    ];
    for (const item of excerptCases) {
      assert.ok(await docs.create(alice, { ...doc, id: item.id, title: item.id, text: item.text, spans: [] }));
      assert.equal(await articles.publish(alice, item.id, "0", []), true);
    }
    const listed = (await articles.list("ex-", "", 0)).articles;
    for (const item of excerptCases) {
      const fromList = listed.find(entry => entry.id === item.id), fromGet = await articles.get(item.id);
      assert.ok(fromList && fromGet);
      for (const excerpt of [fromList.excerpt, fromGet.excerpt]) {
        assert.equal(excerpt.endsWith("…"), true, `${item.id} は 140 文字を超えるので…が付く`);
        assert.equal(excerpt.includes("\ufffd"), false);
      }
      assert.equal(fromList.excerpt, fromGet.excerpt, `${item.id} は一覧と詳細で同じ抜粋`);
    }
    for (const item of excerptCases) assert.equal(await articles.unpublish(alice, item.id), true);
    const token = Buffer.alloc(32, 3).toString("base64url"), csrf = Buffer.alloc(32, 4).toString("base64url");
    const handler = createPublicationHttpHandler({ origin: "https://tenote.test", publications: articles, sessions: { async authenticate(value) { return value === token ? { userId: alice } : null; } } });
    const get = (path: string) => handler(new Request(`https://tenote.test${path}`));
    assert.equal((await get("/api/articles?id=alice-doc")).status, 404);
    assert.equal((await get("/api/profile")).status, 401);
    assert.equal((await get("/api/articles?statuses=1")).status, 401);
    const headers = { origin: "https://tenote.test", cookie: `__Host-tenote-session=${token}; __Host-tenote-csrf=${csrf}`, "x-csrf-token": csrf, "content-type": "application/json" };
    const ownStatuses = await handler(new Request("https://tenote.test/api/articles?statuses=1", { headers }));
    assert.deepEqual(await ownStatuses.json(), { publishedIds: [] });
    const post = (path: string, body: object, h = headers) => handler(new Request(`https://tenote.test${path}`, { method: "POST", headers: h, body: JSON.stringify(body) }));
    assert.equal((await post("/api/articles", { action: "publish", id: "alice-doc", version: "3", tags: ["タグ"] })).status, 200);
    const publiclyVisible = await (await get("/api/articles?id=alice-doc")).json();
    assert.equal(publiclyVisible.article.title, "下書きの変更");
    assert.equal(JSON.stringify(publiclyVisible).includes("secret-a"), false);
    assert.equal((await post("/api/articles", { action: "unpublish", id: "alice-doc" }, { ...headers, origin: "https://evil.test" })).status, 403);
    assert.equal((await post("/api/profile", { displayName: "x", bio: "", password: "leak" })).status, 400);
    assert.equal((await get("/api/articles?q=x&q=y")).status, 400);
    assert.equal((await get("/api/articles?cursor=10001")).status, 400);
    for (let i = 0; i < 23; i++) {
      const id = `page-${String(i).padStart(2, "0")}`;
      assert.ok(await docs.create(bob, { ...doc, id, title: `ページ検証 ${i}` }));
      assert.equal(await articles.publish(bob, id, "0", ["ページ検証"]), true);
    }
    const page1 = await articles.list("ページ検証", "ページ検証", 0);
    assert.equal(page1.articles.length, 20); assert.equal(page1.nextCursor, "20");
    const page2 = await articles.list("ページ検証", "ページ検証", 20);
    assert.equal(page2.articles.length, 3); assert.equal(page2.nextCursor, null);
    assert.equal(new Set([...page1.articles, ...page2.articles].map(item => item.id)).size, 23);
    assert.ok(page1.articles.every(item => !Object.hasOwn(item, "text") && !Object.hasOwn(item, "spans")));
    for (let i = 0; i < 6; i++) {
      const id = `tag-page-${i}`;
      assert.ok(await docs.create(bob, { ...doc, id }));
      assert.equal(await articles.publish(bob, id, "0", Array.from({ length: 10 }, (_, n) => `tag-${String(i * 10 + n).padStart(2, "0")}`)), true);
    }
    const tags1 = await articles.tags(); assert.equal(tags1.tags.length, 50); assert.ok(tags1.nextCursor);
    const tags2 = await articles.tags(tags1.nextCursor!); assert.equal(tags2.nextCursor, null);
    assert.equal(new Set([...tags1.tags, ...tags2.tags]).size, 62);
    await client.query("DELETE FROM tenote_credentials WHERE id = $1", [bob]);
    assert.equal((await articles.list("ページ検証", "", 0)).articles.length, 0);
    assert.ok(await articles.get("alice-doc"));
    await client.query("DELETE FROM tenote_credentials WHERE id = $1", [alice]);
    assert.equal(await articles.get("alice-doc"), null);
    assert.equal((await client.query("SELECT count(*)::int AS count FROM tenote_public_profiles")).rows[0].count, 0);
  } finally { await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await client.end(); }
});
