import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createPostgresDocumentRepository } from "../../server/documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "../../server/documents/postgres-recovery.ts";
import { createPostgresShareRepository } from "../../server/documents/postgres-shares.ts";
import { createShareHttpHandler } from "../../server/documents/share-http-prototype.ts";
import type { TenoteDocument } from "../../src/contracts/document.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL にローカル専用テスト DB を指定してください");
const url = new URL(address);
if (url.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/tenote_test") {
  throw new Error("このテストはローカルの tenote_test DB だけで実行できます");
}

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
    await first.query(await readFile(new URL("../../server/documents/sql/documents.candidate.sql", import.meta.url), "utf8"));
    await first.query(await readFile(new URL("../../server/documents/sql/shares.candidate.sql", import.meta.url), "utf8"));
    const query = (client: pg.Client) => async (sql: string, values: string[]) => (await client.query(sql, values)).rows;
    const repo = createPostgresDocumentRepository(query(first));
    const otherRepo = createPostgresDocumentRepository(query(second));
    const recovery = createPostgresRecoveryRepository(query(first));
    const doc: TenoteDocument = { id: "doc", title: "日本語", text: "a😀貼付", spans: [{ start: 0, end: 3, kind: "typed", speed: "fast" }, { start: 3, end: 5, kind: "pasted", speed: "unknown" }], updatedAt: "2026-12-07T00:00:00.000Z" };
    assert.deepEqual(await repo.create("alice", doc), { document: doc, version: "0" });
    assert.equal(await otherRepo.create("bob", doc), null);
    assert.deepEqual(await otherRepo.list("bob"), []);
    assert.equal(await otherRepo.get("bob", "doc"), null);
    assert.equal(await otherRepo.update("bob", doc, "0"), null);
    assert.equal(await recovery.markDeleted("bob", "doc", "0"), null);
    const attempts = await Promise.all([
      repo.update("alice", { ...doc, title: "一方" }, "0"),
      otherRepo.update("alice", { ...doc, title: "他方" }, "0"),
    ]);
    assert.equal(attempts.filter(Boolean).length, 1);
    const current = await repo.get("alice", "doc");
    assert.equal(current?.version, "1");
    assert.deepEqual(current?.document.spans, doc.spans);
    assert.equal(await recovery.markDeleted("alice", "doc", "0"), null);
    assert.equal(await recovery.markDeleted("alice", "doc", "1"), "2");
    assert.equal(await repo.get("alice", "doc"), null);
    assert.equal((await recovery.listDeleted("alice")).length, 1);
    assert.deepEqual(await recovery.listDeleted("bob"), []);
    assert.equal(await recovery.restore("bob", "doc", "2"), null);
    assert.equal(await recovery.restore("alice", "doc", "2"), "3");
    assert.equal((await repo.get("alice", "doc"))?.version, "3");
    assert.equal(await recovery.markDeleted("alice", "doc", "3"), "4");
    await first.query("UPDATE tenote_documents SET deleted_at = clock_timestamp() - interval '720 hours' WHERE id = $1", ["doc"]);
    assert.deepEqual(await recovery.listDeleted("alice"), []);
    assert.equal(await recovery.restore("alice", "doc", "4"), null);
    const sharedDoc = { ...doc, id: "share-doc" };
    await repo.create("alice", sharedDoc);
    const shares = createPostgresShareRepository(query(first));
    assert.equal(await shares.create("bob", "share-doc", "latest"), null);
    const fixed = await shares.create("alice", "share-doc", "snapshot");
    const latest = await shares.create("alice", "share-doc", "latest");
    assert.ok(fixed && latest);
    assert.notEqual(fixed.token, latest.token);
    assert.equal((await shares.list("bob", "share-doc")).length, 0);
    assert.equal((await shares.list("alice", "share-doc")).length, 2);
    const stored = await first.query("SELECT token_hash FROM tenote_shares WHERE id = $1", [fixed.share.id]);
    assert.notEqual(stored.rows[0].token_hash, fixed.token);
    await repo.update("alice", { ...sharedDoc, title: "変更後" }, "0");
    assert.equal((await shares.resolve(fixed.token))?.title, "日本語");
    assert.equal((await shares.resolve(latest.token))?.title, "変更後");
    assert.deepEqual(Object.keys((await shares.resolve(latest.token))!).sort(), ["spans", "text", "title"]);
    assert.deepEqual((await shares.resolve(latest.token))?.spans, doc.spans);
    assert.equal(await shares.resolve("invalid"), null);
    assert.equal(await recovery.markDeleted("alice", "share-doc", "1"), "2");
    assert.equal(await shares.resolve(fixed.token), null);
    assert.equal(await shares.resolve(latest.token), null);
    assert.equal(await recovery.restore("alice", "share-doc", "2"), "3");
    assert.equal((await shares.resolve(fixed.token))?.title, "日本語");
    assert.equal(await shares.revoke("bob", fixed.share.id), false);
    assert.equal(await shares.revoke("alice", fixed.share.id), true);
    assert.equal(await shares.resolve(fixed.token), null);
    assert.equal((await shares.resolve(latest.token))?.title, "変更後");
    const token = Buffer.alloc(32, 3).toString("base64url");
    const csrf = Buffer.alloc(32, 4).toString("base64url");
    const handler = createShareHttpHandler({ origin: "https://tenote.test", shares, sessions: { async authenticate(value) { return value === token ? { userId: "alice" } : null; } } });
    const publicRequest = (shareToken: string) => handler(new Request("https://tenote.test/api/shared", { headers: { "x-share-token": shareToken } }));
    assert.equal((await publicRequest(latest.token)).status, 200);
    assert.equal((await publicRequest(fixed.token)).status, 404);
    assert.equal((await handler(new Request("https://tenote.test/api/shares?documentId=share-doc"))).status, 401);
    const adminHeaders = { origin: "https://tenote.test", cookie: `__Host-tenote-session=${token}; __Host-tenote-csrf=${csrf}`, "x-csrf-token": csrf, "content-type": "application/json" };
    assert.equal((await handler(new Request("https://tenote.test/api/shares", { method: "POST", headers: adminHeaders, body: JSON.stringify({ action: "revoke", shareId: latest.share.id }) }))).status, 200);
    assert.equal((await publicRequest(latest.token)).status, 404);
  } finally {
    await first.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await Promise.all([first.end(), second.end()]);
  }
});
