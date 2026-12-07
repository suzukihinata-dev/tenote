import test from "node:test";
import assert from "node:assert/strict";
import { createSessionService, type SessionRecord, type SessionRepository } from "../server/auth/sessions.ts";

function createRepository() {
  const records = new Map<string, SessionRecord>();
  const repository: SessionRepository = {
    async create(record) {
      if (records.has(record.tokenHash)) throw new Error("duplicate");
      records.set(record.tokenHash, { ...record });
    },
    async findByTokenHash(hash) { return records.get(hash) ?? null; },
    async deleteByTokenHash(hash) { records.delete(hash); },
  };
  return { records, repository };
}

test("乱数トークンを発行し、保存先にはハッシュのみ記録し認証・失効できる", async () => {
  const { records, repository } = createRepository();
  const service = createSessionService(repository, () => 1000);
  const first = await service.issue("user-a", 100);
  const second = await service.issue("user-a", 100);
  assert.notEqual(first.token, second.token);
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(first.expiresAt, 1100);
  assert.equal(records.size, 2);
  for (const [key, record] of records) {
    assert.match(key, /^[a-f0-9]{64}$/);
    assert.notEqual(key, first.token);
    assert.equal(record.tokenHash, key);
    assert.equal(JSON.stringify(record).includes(first.token), false);
  }
  assert.deepEqual(await service.authenticate(first.token), { userId: "user-a" });
  await service.revoke(first.token);
  assert.equal(await service.authenticate(first.token), null);
  assert.deepEqual(await service.authenticate(second.token), { userId: "user-a" });
  await service.revoke(first.token);
});

test("期限直前は有効、期限時点以降は無効で、サーバー時計を用いる", async () => {
  const { repository } = createRepository();
  let now = 1000;
  const service = createSessionService(repository, () => now);
  const { token } = await service.issue("user-a", 100);
  now = 1099;
  assert.deepEqual(await service.authenticate(token), { userId: "user-a" });
  now = 1100;
  assert.equal(await service.authenticate(token), null);
  now = 1101;
  assert.equal(await service.authenticate(token), null);
});

test("不正トークンや不正期限は拒否し、保存障害を握りつぶさない", async () => {
  const { repository } = createRepository();
  const service = createSessionService(repository, () => 1000);
  for (const token of [null, "", "a".repeat(42), "a".repeat(44), "!".repeat(43), "A".repeat(42) + "B"]) {
    assert.equal(await service.authenticate(token), null);
    await service.revoke(token);
  }
  for (const ttl of [0, -1, 0.5, Number.MAX_SAFE_INTEGER, Infinity]) {
    await assert.rejects(() => service.issue("user-a", ttl));
  }
  await assert.rejects(() => service.issue("", 10));
  const broken = createSessionService({ ...repository, async create() { throw new Error("storage unavailable"); } });
  await assert.rejects(() => broken.issue("user-a", 10), /storage unavailable/);
  const valid = await service.issue("user-a", 10);
  const badRecord = createSessionService({ ...repository, async findByTokenHash(hash) {
    return { tokenHash: hash, userId: "user-a", expiresAt: NaN };
  } }, () => 1000);
  await assert.rejects(() => badRecord.authenticate(valid.token), /不正/);
  const badClock = createSessionService(repository, () => NaN);
  await assert.rejects(() => badClock.authenticate(valid.token), /時刻/);
});
