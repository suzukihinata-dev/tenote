import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createPostgresDocumentRepository } from "../../server/documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "../../server/documents/postgres-recovery.ts";
import type { TenoteDocument } from "../../src/contracts/document.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL にローカル専用テスト DB を指定してください");
const url = new URL(address);
if (url.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/tenote_test") {
  throw new Error("このテストはローカルの tenote_test DB だけで実行できます");
}

test("実 PostgreSQL で所有者分離、原子的な競合制御、削除と30日以内の復元を確認する", async () => {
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
  } finally {
    await first.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await Promise.all([first.end(), second.end()]);
  }
});
