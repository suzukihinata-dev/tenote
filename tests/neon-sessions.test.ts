import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresSessionRepository, type SessionQuery } from "../server/auth/neon-sessions.ts";
import { createSessionService } from "../server/auth/sessions.ts";

const hash = "a".repeat(64);
const user = "ea54483c-3324-4376-99f7-d4974e662f6c";

test("セッションはハッシュと所有者・期限を SQL パラメータとして保存する", async () => {
  const query: SessionQuery = async (sql, params) => {
    assert.equal(sql.includes(hash), false);
    assert.match(sql, /VALUES \(\$1, \$2, \$3\) RETURNING token_hash/);
    assert.deepEqual(params, [hash, user, "1700000000000"]);
    return [{ token_hash: hash }];
  };
  await createPostgresSessionRepository(query).create({ tokenHash: hash, userId: user, expiresAt: 1700000000000 });
});

test("bigint 文字列を安全に読み、削除もパラメータ化する", async () => {
  const calls: string[] = [];
  const query: SessionQuery = async (sql, params) => {
    calls.push(sql);
    assert.deepEqual(params, [hash]);
    assert.equal(sql.includes(hash), false);
    if (sql.startsWith("SELECT")) return [{ token_hash: hash, user_id: user, expires_at_ms: "1700000000000" }];
    assert.match(sql, /DELETE .* WHERE token_hash = \$1/);
    return [];
  };
  const repo = createPostgresSessionRepository(query);
  assert.deepEqual(await repo.findByTokenHash(hash), { tokenHash: hash, userId: user, expiresAt: 1700000000000 });
  await repo.deleteByTokenHash(hash);
  assert.equal(calls.length, 2);
});

test("セッション状態は保存先と連携し、期限と失効はサービス側で確認する", async () => {
  const records = new Map<string, { token_hash: string; user_id: string; expires_at_ms: string }>();
  const query: SessionQuery = async (sql, params) => {
    if (sql.startsWith("INSERT")) {
      records.set(params[0], { token_hash: params[0], user_id: params[1], expires_at_ms: params[2] });
      return [{ token_hash: params[0] }];
    }
    if (sql.startsWith("SELECT")) return records.has(params[0]) ? [records.get(params[0])!] : [];
    if (sql.startsWith("DELETE")) { records.delete(params[0]); return []; }
    throw new Error("unexpected query");
  };
  let now = 1000;
  const service = createSessionService(createPostgresSessionRepository(query), () => now);
  const first = await service.issue(user, 100);
  assert.deepEqual(await service.authenticate(first.token), { userId: user });
  now = 1100;
  assert.equal(await service.authenticate(first.token), null);
  const second = await service.issue(user, 100);
  await service.revoke(second.token);
  assert.equal(await service.authenticate(second.token), null);
});

test("不正な保存結果・期限・保存先障害をエラーにする", async () => {
  const wrong = createPostgresSessionRepository(async () => [{ token_hash: "wrong", user_id: user, expires_at_ms: "1" }]);
  await assert.rejects(() => wrong.findByTokenHash(hash), /不正/);
  await assert.rejects(() => wrong.create({ tokenHash: hash, userId: user, expiresAt: 1 }), /不正/);
  for (const expires of ["-1", "1.1", "9007199254740992", "", null]) {
    const invalid = createPostgresSessionRepository(async () => [{ token_hash: hash, user_id: user, expires_at_ms: expires }]);
    await assert.rejects(() => invalid.findByTokenHash(hash), /不正/);
  }
  const unavailable = createPostgresSessionRepository(async () => { throw new Error("unavailable"); });
  await assert.rejects(() => unavailable.findByTokenHash(hash), /unavailable/);
  await assert.rejects(() => unavailable.deleteByTokenHash(hash), /unavailable/);
});
