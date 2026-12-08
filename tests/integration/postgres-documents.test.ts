import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { neon } from "@neondatabase/serverless";
import { createPostgresDocumentRepository } from "../../server/documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "../../server/documents/postgres-recovery.ts";
import { createPostgresShareRepository } from "../../server/documents/postgres-shares.ts";
import { createShareHttpHandler } from "../../server/documents/share-http-prototype.ts";
import { createDocumentHttpHandler } from "../../server/documents/http-prototype.ts";
import { createPostgresCredentialRepository } from "../../server/auth/neon-credentials.ts";
import { createPostgresAccountDeletion } from "../../server/auth/neon-account-deletion.ts";
import { createPostgresSessionRepository } from "../../server/auth/neon-sessions.ts";
import { createCredentialService } from "../../server/auth/credentials.ts";
import { createSessionService } from "../../server/auth/sessions.ts";
import { createAuthHttpHandler } from "../../server/auth/http-prototype.ts";
import { createPostgresAuthRateLimiter, type AuthLimitPolicies } from "../../server/auth/postgres-rate-limit.ts";
import { createPostgresCleanup } from "../../server/documents/postgres-cleanup.ts";
import { validateTestDatabase } from "./validate-test-database.ts";
import type { TenoteDocument } from "../../src/contracts/document.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL にローカル専用テスト DB を指定してください");
validateTestDatabase(address);

test("Neon の HTTP ドライバーでパラメータ付き問い合わせを実行する", { skip: !process.env.TENOTE_TEST_ISOLATED_NEON_HOST }, async () => {
  const sql = neon(address);
  const rows = await sql.query("SELECT $1::text AS value", ["tenote-接続確認"]);
  assert.equal(rows[0].value, "tenote-接続確認");
});

test("実 PostgreSQL で所有者分離、競合、削除・復元と共有を確認する", async () => {
  const schema = `tenote_test_${randomUUID().replaceAll("-", "")}`;
  const first = new pg.Client({ connectionString: address });
  const second = new pg.Client({ connectionString: address });
  await first.connect();
  try {
    await second.connect();
    await first.query(`CREATE SCHEMA "${schema}"`);
    await first.query(`SET search_path TO "${schema}"`);
    await second.query(`SET search_path TO "${schema}"`);
    await first.query(await readFile(new URL("../../server/auth/sql/credentials.candidate.sql", import.meta.url), "utf8"));
    await first.query(await readFile(new URL("../../server/auth/sql/sessions.candidate.sql", import.meta.url), "utf8"));
    await first.query(await readFile(new URL("../../server/documents/sql/documents.candidate.sql", import.meta.url), "utf8"));
    await first.query(await readFile(new URL("../../server/documents/sql/shares.candidate.sql", import.meta.url), "utf8"));
    await first.query(await readFile(new URL("../../server/auth/sql/rate-limit.candidate.sql", import.meta.url), "utf8"));
    const aliceOwner = randomUUID();
    const bobOwner = randomUUID();
    await first.query("INSERT INTO tenote_credentials (id, username, password_hash) VALUES ($1, 'alice-fixture', 'unused'), ($2, 'bob-fixture', 'unused')", [aliceOwner, bobOwner]);
    const query = (client: pg.Client) => async (sql: string, values: string[]) => (await client.query(sql, values)).rows;
    const repo = createPostgresDocumentRepository(query(first));
    const otherRepo = createPostgresDocumentRepository(query(second));
    const recovery = createPostgresRecoveryRepository(query(first));
    const doc: TenoteDocument = { id: "doc", title: "日本語", text: "a😀貼付", spans: [{ start: 0, end: 3, kind: "typed", speed: "fast" }, { start: 3, end: 5, kind: "pasted", speed: "unknown" }], updatedAt: "2026-12-07T00:00:00.000Z" };
    assert.deepEqual(await repo.create(aliceOwner, doc), { document: doc, version: "0" });
    assert.equal(await otherRepo.create(bobOwner, doc), null);
    assert.deepEqual(await otherRepo.list(bobOwner), []);
    assert.equal(await otherRepo.get(bobOwner, "doc"), null);
    assert.equal(await otherRepo.update(bobOwner, doc, "0"), null);
    assert.equal(await recovery.markDeleted(bobOwner, "doc", "0"), null);
    const attempts = await Promise.all([
      repo.update(aliceOwner, { ...doc, title: "一方" }, "0"),
      otherRepo.update(aliceOwner, { ...doc, title: "他方" }, "0"),
    ]);
    assert.equal(attempts.filter(Boolean).length, 1);
    const current = await repo.get(aliceOwner, "doc");
    assert.equal(current?.version, "1");
    assert.deepEqual(current?.document.spans, doc.spans);
    assert.equal(await recovery.markDeleted(aliceOwner, "doc", "0"), null);
    assert.equal(await recovery.markDeleted(aliceOwner, "doc", "1"), "2");
    assert.equal(await repo.get(aliceOwner, "doc"), null);
    assert.equal((await recovery.listDeleted(aliceOwner)).length, 1);
    assert.deepEqual(await recovery.listDeleted(bobOwner), []);
    assert.equal(await recovery.restore(bobOwner, "doc", "2"), null);
    assert.equal(await recovery.restore(aliceOwner, "doc", "2"), "3");
    assert.equal((await repo.get(aliceOwner, "doc"))?.version, "3");
    assert.equal(await recovery.markDeleted(aliceOwner, "doc", "3"), "4");
    await first.query("UPDATE tenote_documents SET deleted_at = clock_timestamp() - interval '720 hours' WHERE id = $1", ["doc"]);
    assert.deepEqual(await recovery.listDeleted(aliceOwner), []);
    assert.equal(await recovery.restore(aliceOwner, "doc", "4"), null);
    const sharedDoc = { ...doc, id: "share-doc" };
    await repo.create(aliceOwner, sharedDoc);
    const shares = createPostgresShareRepository(query(first));
    assert.equal(await shares.create(bobOwner, "share-doc", "latest"), null);
    const fixed = await shares.create(aliceOwner, "share-doc", "snapshot");
    const latest = await shares.create(aliceOwner, "share-doc", "latest");
    assert.ok(fixed && latest);
    assert.notEqual(fixed.token, latest.token);
    assert.equal((await shares.list(bobOwner, "share-doc")).length, 0);
    assert.equal((await shares.list(aliceOwner, "share-doc")).length, 2);
    const sharesOnSecondConnection = createPostgresShareRepository(query(second));
    const concurrent = await Promise.all([
      shares.create(aliceOwner, "share-doc", "latest"),
      sharesOnSecondConnection.create(aliceOwner, "share-doc", "latest"),
    ]);
    assert.ok(concurrent[0] && concurrent[1]);
    assert.notEqual(concurrent[0].share.id, concurrent[1].share.id);
    const stored = await first.query("SELECT token_hash FROM tenote_shares WHERE id = $1", [fixed.share.id]);
    assert.notEqual(stored.rows[0].token_hash, fixed.token);
    await repo.update(aliceOwner, { ...sharedDoc, title: "変更後" }, "0");
    assert.equal((await shares.resolve(fixed.token))?.title, "日本語");
    assert.equal((await shares.resolve(latest.token))?.title, "変更後");
    assert.deepEqual(Object.keys((await shares.resolve(latest.token))!).sort(), ["spans", "text", "title"]);
    assert.deepEqual((await shares.resolve(latest.token))?.spans, doc.spans);
    assert.equal(await shares.resolve("invalid"), null);
    assert.equal(await recovery.markDeleted(aliceOwner, "share-doc", "1"), "2");
    assert.equal(await shares.resolve(fixed.token), null);
    assert.equal(await shares.resolve(latest.token), null);
    assert.equal(await recovery.restore(aliceOwner, "share-doc", "2"), "3");
    assert.equal((await shares.resolve(fixed.token))?.title, "日本語");
    assert.equal(await shares.revoke(bobOwner, fixed.share.id), false);
    assert.equal(await shares.revoke(aliceOwner, fixed.share.id), true);
    assert.equal(await shares.resolve(fixed.token), null);
    assert.equal((await shares.resolve(latest.token))?.title, "変更後");
    const repeatedRevocation = await Promise.all([
      shares.revoke(aliceOwner, concurrent[0]!.share.id),
      sharesOnSecondConnection.revoke(aliceOwner, concurrent[0]!.share.id),
    ]);
    assert.equal(repeatedRevocation.filter(Boolean).length, 1);
    assert.equal(await shares.resolve(concurrent[0]!.token), null);
    const token = Buffer.alloc(32, 3).toString("base64url");
    const csrf = Buffer.alloc(32, 4).toString("base64url");
    const handler = createShareHttpHandler({ origin: "https://tenote.test", shares, sessions: { async authenticate(value) { return value === token ? { userId: aliceOwner } : null; } } });
    const publicRequest = (shareToken: string) => handler(new Request("https://tenote.test/api/shared", { headers: { "x-share-token": shareToken } }));
    assert.equal((await publicRequest(latest.token)).status, 200);
    assert.equal((await publicRequest(fixed.token)).status, 404);
    assert.equal((await handler(new Request("https://tenote.test/api/shares?documentId=share-doc"))).status, 401);
    const adminHeaders = { origin: "https://tenote.test", cookie: `__Host-tenote-session=${token}; __Host-tenote-csrf=${csrf}`, "x-csrf-token": csrf, "content-type": "application/json" };
    assert.equal((await handler(new Request("https://tenote.test/api/shares", { method: "POST", headers: adminHeaders, body: JSON.stringify({ action: "revoke", shareId: latest.share.id }) }))).status, 200);
    assert.equal((await publicRequest(latest.token)).status, 404);
    // 認証・セッション・文書・共有の各 HTTP 処理を実 PostgreSQL とつなぐ。
    // 通信は Request/Response を直接呼び出すため、実ネットワークやブラウザの Cookie 検証ではない。
    const sessions = createSessionService(createPostgresSessionRepository(query(first)));
    const credentials = await createCredentialService(createPostgresCredentialRepository(query(first)));
    const accountDeletion = createPostgresAccountDeletion(query(first));
    const auth = createAuthHttpHandler({ origin: "https://tenote.test", credentials, sessions, deleteAccount: id => accountDeletion.delete(id), sessionTtlMs: 600_000, rateLimiter: { async allow() { return true; }, async allowCredentials() { return true; } } });
    const documentHttp = createDocumentHttpHandler({ origin: "https://tenote.test", documents: repo, recovery, sessions });
    const shareHttp = createShareHttpHandler({ origin: "https://tenote.test", shares, sessions });
    function browser() {
      const cookies = new Map<string, string>();
      let csrfToken = "";
      return async (path: string, body?: object, extra: Record<string, string> = {}) => {
        const headers = new Headers(extra);
        if (cookies.size) headers.set("cookie", [...cookies].map(([name, value]) => `${name}=${value}`).join("; "));
        if (body) { headers.set("origin", "https://tenote.test"); headers.set("content-type", "application/json"); headers.set("x-csrf-token", csrfToken); }
        const request = new Request(`https://tenote.test${path}`, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined });
        const response = await (path.startsWith("/auth/") ? auth(request) : path.startsWith("/api/documents") ? documentHttp(request) : shareHttp(request));
        const cookie = response.headers.get("set-cookie");
        if (cookie) { const [name, value] = cookie.split(";")[0].split("="); if (cookie.includes("Max-Age=0")) cookies.delete(name); else cookies.set(name, value); }
        if (path === "/auth/csrf" && response.ok) csrfToken = (await response.clone().json()).csrfToken;
        return response;
      };
    }
    const alice = browser();
    const bob = browser();
    const viewer = browser();
    for (const [client, username] of [[alice, "alice-test"], [bob, "bob-test"]] as const) {
      assert.equal((await client("/auth/csrf")).status, 200);
      assert.equal((await client("/auth/register", { username, password: "test-only-password" })).status, 202);
      assert.equal((await client("/auth/login", { username, password: "test-only-password" })).status, 200);
      assert.deepEqual(await (await client("/auth/session")).json(), { authenticated: true });
    }
    const owned = { ...doc, id: "http-doc" };
    assert.equal((await alice("/api/documents", { action: "create", document: owned })).status, 201);
    assert.equal((await bob("/api/documents?id=http-doc")).status, 404);
    assert.equal((await bob("/api/documents", { action: "delete", id: "http-doc", version: "0" })).status, 409);
    const shareResponse = await alice("/api/shares", { action: "create", documentId: "http-doc", mode: "snapshot" });
    assert.equal(shareResponse.status, 201);
    const shared = await shareResponse.json();
    assert.equal((await viewer("/api/shared", undefined, { "x-share-token": shared.token })).status, 200);
    assert.equal((await bob("/api/shares", { action: "revoke", shareId: shared.share.id })).status, 404);
    assert.equal((await alice("/api/documents", { action: "delete", id: "http-doc", version: "0" })).status, 200);
    assert.equal((await viewer("/api/shared", undefined, { "x-share-token": shared.token })).status, 404);
    assert.equal((await alice("/api/documents", { action: "restore", id: "http-doc", version: "1" })).status, 200);
    assert.equal((await viewer("/api/shared", undefined, { "x-share-token": shared.token })).status, 200);
    assert.equal((await alice("/api/shares", { action: "revoke", shareId: shared.share.id })).status, 200);
    assert.equal((await viewer("/api/shared", undefined, { "x-share-token": shared.token })).status, 404);
    assert.equal((await alice("/auth/logout", {})).status, 204);
    assert.equal((await alice("/api/documents")).status, 401);
    const limitPolicy: AuthLimitPolicies = { source: Object.fromEntries(["csrf", "register", "login", "session", "logout", "delete-account", "documents", "share"].map(key => [key, { max: 2, seconds: 300 }])) as AuthLimitPolicies["source"], credential: { login: { max: 2, seconds: 300 }, register: { max: 2, seconds: 300 } } };
    const limiterA = createPostgresAuthRateLimiter(query(first), async () => "trusted-client", Buffer.alloc(32, 1), limitPolicy);
    const limiterB = createPostgresAuthRateLimiter(query(second), async () => "trusted-client", Buffer.alloc(32, 1), limitPolicy);
    const limitRequest = new Request("https://tenote.test/auth/login");
    const outcomes = await Promise.all([limiterA.allow(limitRequest, "login"), limiterB.allow(limitRequest, "login"), limiterA.allow(limitRequest, "login"), limiterB.allow(limitRequest, "login")]);
    assert.equal(outcomes.filter(Boolean).length, 2);
    assert.equal(await limiterA.allowCredentials(limitRequest, "login", "some-user"), true);
    assert.equal(await limiterB.allowCredentials(limitRequest, "login", "some-user"), true);
    assert.equal(await limiterA.allowCredentials(limitRequest, "login", "some-user"), false);
    assert.equal(await limiterA.allowCredentials(limitRequest, "login", "other-user"), true);
    assert.deepEqual(await Promise.all([limiterA.allow(limitRequest, "share"), limiterB.allow(limitRequest, "share"), limiterA.allow(limitRequest, "share")]), [true, true, false]);
    const limitRows = await first.query("SELECT bucket_key FROM tenote_auth_limits");
    assert.ok(limitRows.rows.every(row => /^[a-f0-9]{64}$/.test(row.bucket_key) && !row.bucket_key.includes("some-user")));
    await first.query("UPDATE tenote_auth_limits SET expires_at = clock_timestamp() - interval '1 second'");
    assert.equal(await limiterA.allow(limitRequest, "login"), true);

    await first.query(`INSERT INTO tenote_documents (id, owner_id, title, text_body, spans, updated_at, deleted_at) VALUES
      ('cleanup-old', $1, 'old', '', '[]', clock_timestamp(), clock_timestamp() - interval '721 hours'),
      ('cleanup-recent', $1, 'recent', '', '[]', clock_timestamp(), clock_timestamp() - interval '719 hours')`, [aliceOwner]);
    await first.query("INSERT INTO tenote_shares (id, owner_id, document_id, token_hash, mode, snapshot) VALUES ($1, $2, 'cleanup-old', $3, 'snapshot', '{}'::jsonb)", [randomUUID(), aliceOwner, Buffer.alloc(32, 5).toString("hex")]);
    const aliceId = (await first.query("SELECT id::text AS id FROM tenote_credentials WHERE username = 'alice-test'")).rows[0].id as string;
    await first.query("INSERT INTO tenote_sessions (token_hash, user_id, expires_at_ms) VALUES ($1, $2, $3), ($4, $2, $5)", [Buffer.alloc(32, 6).toString("hex"), aliceId, String(Date.now() - 1000), Buffer.alloc(32, 7).toString("hex"), String(Date.now() + 60_000)]);
    await first.query("INSERT INTO tenote_auth_limits (bucket_key, attempts, expires_at) VALUES ($1, 1, clock_timestamp() - interval '1 second'), ($2, 1, clock_timestamp() + interval '1 hour')", ["8".repeat(64), "9".repeat(64)]);
    const cleanup = createPostgresCleanup(query(first));
    const counts = await cleanup.run();
    assert.ok(counts.documents >= 1 && counts.sessions >= 1 && counts.limits >= 1);
    assert.equal((await first.query("SELECT id FROM tenote_documents WHERE id = 'cleanup-old'")).rowCount, 0);
    assert.equal((await first.query("SELECT id FROM tenote_documents WHERE id = 'cleanup-recent'")).rowCount, 1);
    assert.equal((await first.query("SELECT id FROM tenote_shares WHERE document_id = 'cleanup-old'")).rowCount, 0);
    assert.equal((await first.query("SELECT token_hash FROM tenote_sessions WHERE token_hash = $1", [Buffer.alloc(32, 6).toString("hex")])).rowCount, 0);
    assert.equal((await first.query("SELECT token_hash FROM tenote_sessions WHERE token_hash = $1", [Buffer.alloc(32, 7).toString("hex")])).rowCount, 1);

    assert.equal((await alice("/auth/login", { username: "alice-test", password: "test-only-password" })).status, 200);
    assert.equal((await alice("/auth/delete-account", { username: "alice-test", password: "wrong" })).status, 401);
    const deleted = await alice("/auth/delete-account", { username: "alice-test", password: "test-only-password" });
    assert.equal(deleted.status, 200);
    assert.deepEqual(await (await alice("/auth/session")).json(), { authenticated: false });
    assert.equal((await first.query("SELECT id FROM tenote_credentials WHERE id = $1", [aliceId])).rowCount, 0);
    assert.equal((await first.query("SELECT id FROM tenote_documents WHERE owner_id = $1", [aliceId])).rowCount, 0);
    assert.equal((await first.query("SELECT id FROM tenote_shares WHERE owner_id = $1", [aliceId])).rowCount, 0);
    assert.equal((await first.query("SELECT token_hash FROM tenote_sessions WHERE user_id = $1", [aliceId])).rowCount, 0);
  } finally {
    await first.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await Promise.all([first.end(), second.end()]);
  }
});
