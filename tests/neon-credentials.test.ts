import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresCredentialRepository, type CredentialQuery } from "../server/auth/neon-credentials.ts";

test("検索はパラメータ化し、記号を含むユーザー名をそのまま渡す", async () => {
  const calls: { sql: string; values: string[] }[] = [];
  const username = "x' OR TRUE; --";
  const query: CredentialQuery = async (sql, values) => {
    calls.push({ sql, values });
    return [{ id: "a", username, password_hash: "$argon2id$example" }];
  };
  const result = await createPostgresCredentialRepository(query).findByUsername(username);
  assert.deepEqual(result, { id: "a", username, passwordHash: "$argon2id$example" });
  assert.match(calls[0].sql, /WHERE username = \$1/);
  assert.equal(calls[0].sql.includes(username), false);
  assert.deepEqual(calls[0].values, [username]);
});

test("登録は UUID とパラメータを使う単一 INSERT で重複を処理する", async () => {
  let calls = 0;
  const query: CredentialQuery = async (sql, values) => {
    calls++;
    assert.match(sql, /ON CONFLICT \(username\) DO NOTHING RETURNING id/);
    assert.match(values[0], /^[0-9a-f-]{36}$/);
    assert.deepEqual(values.slice(1), ["x';--", "hash"]);
    assert.equal(sql.includes("x';--"), false);
    return calls === 1 ? [{ id: values[0] }] : [];
  };
  const repository = createPostgresCredentialRepository(query);
  assert.match((await repository.create("x';--", "hash"))!.id, /^[0-9a-f-]{36}$/);
  assert.equal(await repository.create("x';--", "hash"), null);
  assert.equal(calls, 2);
});

test("不存在を区別し、異常な応答や保存先エラーを握りつぶさない", async () => {
  const empty = createPostgresCredentialRepository(async () => []);
  assert.equal(await empty.findByUsername("nobody"), null);
  const malformed = createPostgresCredentialRepository(async () => [{ id: "1", username: "other", password_hash: "hash" }]);
  await assert.rejects(() => malformed.findByUsername("name"), /不正/);
  await assert.rejects(() => malformed.create("name", "hash"), /不正/);
  const unavailable = createPostgresCredentialRepository(async () => { throw new Error("unavailable"); });
  await assert.rejects(() => unavailable.findByUsername("name"), /unavailable/);
  await assert.rejects(() => unavailable.create("name", "hash"), /unavailable/);
});

test("ID からのユーザー名の検索は id_text をパラメータで比べ、パスワードのハッシュを読まない", async () => {
  const calls: { sql: string; values: string[] }[] = [];
  const repository = createPostgresCredentialRepository(async (sql, values) => { calls.push({ sql, values }); return [{ username: "木村" }]; });
  assert.equal(await repository.findUsernameById!("11111111-1111-4111-8111-111111111111"), "木村");
  assert.match(calls[0].sql, /^SELECT username FROM tenote_credentials WHERE id_text = \$1 LIMIT 1$/);
  assert.equal(calls[0].sql.includes("password_hash"), false);
  assert.deepEqual(calls[0].values, ["11111111-1111-4111-8111-111111111111"]);
  assert.equal(await createPostgresCredentialRepository(async () => []).findUsernameById!("x"), null);
  await assert.rejects(() => createPostgresCredentialRepository(async () => [{ username: 1 }]).findUsernameById!("x"), /不正/);
});
