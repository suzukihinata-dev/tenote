import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresRecoveryRepository, type RecoveryQuery } from "../server/documents/postgres-recovery.ts";

test("削除は所有者・文書・版の条件を含むパラメータ付き単一更新で、本文と属性を更新しない", async () => {
  let capturedSql = "";
  let capturedParameters: string[] = [];
  const query: RecoveryQuery = async (sql, parameters) => {
    capturedSql = sql;
    capturedParameters = parameters;
    return [{ version: "8" }];
  };
  const maliciousId = "document' OR true --";
  const result = await createPostgresRecoveryRepository(query).markDeleted("owner", maliciousId, "7");
  assert.equal(result, "8");
  assert.deepEqual(capturedParameters, ["owner", maliciousId, "7"]);
  assert.ok(!capturedSql.includes(maliciousId));
  assert.match(capturedSql, /owner_id = \$1 AND id = \$2 AND version = \$3::bigint AND deleted_at IS NULL/);
  assert.match(capturedSql, /SET deleted_at = clock_timestamp\(\), version = version \+ 1/);
  assert.doesNotMatch(capturedSql, /SET[^]*\b(?:title|text_body|spans)\s*=/i);
});

test("復元はロックした所有文書に版とサーバー時刻の期限を適用し、本文と属性を更新しない", async () => {
  let capturedSql = "";
  const query: RecoveryQuery = async (sql, parameters) => {
    capturedSql = sql;
    assert.deepEqual(parameters, ["owner", "doc", "8"]);
    return [{ version: "9" }];
  };
  assert.equal(await createPostgresRecoveryRepository(query).restore("owner", "doc", "8"), "9");
  assert.match(capturedSql, /WHERE owner_id = \$1 AND id = \$2 AND version = \$3::bigint FOR UPDATE/);
  assert.match(capturedSql, /clock_timestamp\(\) >= deleted_at AND clock_timestamp\(\) < deleted_at \+ interval '720 hours'/);
  assert.match(capturedSql, /SET deleted_at = NULL, version = d\.version \+ 1/);
  assert.doesNotMatch(capturedSql, /SET[^]*\b(?:title|text_body|spans)\s*=/i);
});

test("権限不一致・競合・期限切れ等による更新対象なしは同じ null を返す", async () => {
  const repository = createPostgresRecoveryRepository(async () => []);
  assert.equal(await repository.markDeleted("other", "doc", "0"), null);
  assert.equal(await repository.restore("owner", "doc", "4"), null);
});

test("不正な識別子や版は問い合わせず、異常な DB 応答と障害を握りつぶさない", async () => {
  let calls = 0;
  const repository = createPostgresRecoveryRepository(async () => { calls++; return []; });
  for (const version of ["-1", "01", "1.5", "NaN", "9223372036854775807", "12345678901234567890"]) {
    assert.equal(await repository.restore("owner", "doc", version), null);
  }
  assert.equal(await repository.markDeleted("", "doc", "0"), null);
  assert.equal(await repository.markDeleted("owner", "", "0"), null);
  assert.equal(calls, 0);
  await assert.rejects(createPostgresRecoveryRepository(async () => [{ version: "wrong" }]).restore("owner", "doc", "0"));
  await assert.rejects(createPostgresRecoveryRepository(async () => [{ version: "2" }]).markDeleted("owner", "doc", "0"));
  await assert.rejects(createPostgresRecoveryRepository(async () => { throw new Error("database unavailable"); }).restore("owner", "doc", "0"));
});

test("復元可能な一覧は所有者とサーバー時刻の30日期限で絞り、本文を返さない", async () => {
  let captured = "";
  const repo = createPostgresRecoveryRepository(async (sql, parameters) => {
    captured = sql;
    assert.deepEqual(parameters, ["owner"]);
    return [{ id: "doc", title: "題", version: "3", deleted_at: "2026-12-07T00:00:00.000Z", expires_at: "2027-01-06T00:00:00.000Z" }];
  });
  assert.deepEqual(await repo.listDeleted("owner"), [{ id: "doc", title: "題", version: "3", deletedAt: "2026-12-07T00:00:00.000Z", expiresAt: "2027-01-06T00:00:00.000Z" }]);
  assert.match(captured, /owner_id = \$1/);
  assert.match(captured, /clock_timestamp\(\) < deleted_at \+ interval '720 hours'/);
  assert.doesNotMatch(captured, /text_body|spans/);
  await assert.rejects(repo.listDeleted(""));
  await assert.rejects(createPostgresRecoveryRepository(async () => [{ id: "doc", title: "", version: "x" }]).listDeleted("owner"));
});
