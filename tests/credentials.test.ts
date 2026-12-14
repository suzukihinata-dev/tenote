import test from "node:test";
import assert from "node:assert/strict";
import { parseOptions, verify } from "@node-rs/argon2";
import { createCredentialService, type CredentialRecord, type CredentialRepository } from "../server/auth/credentials.ts";

function createRepository() {
  const records = new Map<string, CredentialRecord>();
  const repository: CredentialRepository = {
    async findByUsername(name) { return records.get(name) ?? null; },
    async create(name, passwordHash) {
      if (records.has(name)) return null;
      const id = `id-${records.size + 1}`;
      records.set(name, { id, username: name, passwordHash });
      return { id };
    },
  };
  return { records, repository };
}

test("メール不要のユーザー名で登録・認証し、パスワードを Argon2id で保存する", async () => {
  const { records, repository } = createRepository();
  const service = await createCredentialService(repository);
  const result = await service.register("木村", "秘密のパスワード");
  assert.deepEqual(result, { id: "id-1" });
  const saved = records.get("木村")!;
  assert.notEqual(saved.passwordHash, "秘密のパスワード");
  const { algorithm, memoryCost, timeCost, parallelism } = parseOptions(saved.passwordHash);
  assert.deepEqual({ algorithm, memoryCost, timeCost, parallelism }, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  assert.equal(await verify(saved.passwordHash, "秘密のパスワード"), true);
  assert.deepEqual(await service.authenticate("木村", "秘密のパスワード"), result);
  assert.equal(await service.authenticate("木村", "間違い"), null);
  assert.equal(await service.authenticate("存在しない", "秘密のパスワード"), null);
  assert.equal(await service.register("木村", "別のパスワード"), null);
  await service.register("別の利用者", "秘密のパスワード");
  assert.notEqual(records.get("別の利用者")!.passwordHash, saved.passwordHash);
});

test("空文字・不正な型・過大入力を拒否し、保存先障害は握りつぶさない", async () => {
  const { records, repository } = createRepository();
  const service = await createCredentialService(repository);
  for (const [name, password] of [["", "pass"], ["a\0b", "pass"], ["a".repeat(129), "pass"], ["user", ""], ["user", "x".repeat(1025)], [null, "pass"]]) {
    assert.equal(await service.register(name, password), null);
    assert.equal(await service.authenticate(name, password), null);
  }
  assert.equal(records.size, 0);
  const broken = await createCredentialService({ ...repository, async findByUsername() { throw new Error("storage unavailable"); } });
  await assert.rejects(() => broken.authenticate("user", "password"), /storage unavailable/);
});

test("usernameOf は保存先の ID から本人のユーザー名を返し、保存先が対応していなければ null", async () => {
  const { repository } = createRepository();
  const service = await createCredentialService(repository);
  await service.register("木村", "秘密のパスワード");
  assert.equal(await service.usernameOf("id-1"), null);
  const withLookup = await createCredentialService({ ...repository, async findUsernameById(id) { return id === "id-1" ? "木村" : null; } });
  assert.equal(await withLookup.usernameOf("id-1"), "木村");
  assert.equal(await withLookup.usernameOf("id-2"), null);
  assert.equal(await withLookup.usernameOf(""), null);
});
