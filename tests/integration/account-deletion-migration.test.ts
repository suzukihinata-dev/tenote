import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { validateTestDatabase } from "./validate-test-database.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL にローカル専用テスト DB を指定してください");
validateTestDatabase(address);

test("既存スキーマの移行後はアカウント削除で関連データも削除される", async () => {
  const schema = `tenote_account_delete_${randomUUID().replaceAll("-", "")}`;
  const client = new pg.Client({ connectionString: address });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`CREATE TABLE tenote_credentials (id uuid PRIMARY KEY, username text NOT NULL UNIQUE, password_hash text NOT NULL);
      CREATE TABLE tenote_sessions (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES tenote_credentials(id), expires_at_ms bigint NOT NULL);
      CREATE TABLE tenote_documents (id text PRIMARY KEY, owner_id text NOT NULL);
      CREATE TABLE tenote_shares (id uuid PRIMARY KEY, owner_id text NOT NULL, document_id text NOT NULL REFERENCES tenote_documents(id) ON DELETE CASCADE);`);
    await client.query(await readFile(new URL("../../server/auth/sql/account-deletion.candidate.sql", import.meta.url), "utf8"));

    const ownerId = randomUUID();
    await client.query("INSERT INTO tenote_credentials (id, username, password_hash) VALUES ($1, 'test-user', 'unused')", [ownerId]);
    await client.query("INSERT INTO tenote_sessions (token_hash, user_id, expires_at_ms) VALUES ($1, $2, $3)", ["a".repeat(64), ownerId, String(Date.now() + 60_000)]);
    await client.query("INSERT INTO tenote_documents (id, owner_id) VALUES ('document', $1)", [ownerId]);
    await client.query("INSERT INTO tenote_shares (id, owner_id, document_id) VALUES ($1, $2, 'document')", [randomUUID(), ownerId]);
    assert.equal((await client.query("DELETE FROM tenote_credentials WHERE id = $1", [ownerId])).rowCount, 1);
    for (const table of ["tenote_sessions", "tenote_documents", "tenote_shares"]) {
      assert.equal((await client.query(`SELECT 1 FROM ${table}`)).rowCount, 0, `${table} should be empty after account deletion`);
    }
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
