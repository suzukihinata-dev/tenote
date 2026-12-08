import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresAccountDeletion } from "../server/auth/neon-account-deletion.ts";

const id = "123e4567-e89b-42d3-a456-426614174000";

test("credential 削除を外部キー連鎖の起点にする", async () => {
  let statement = "";
  let parameters: string[] = [];
  const deletion = createPostgresAccountDeletion(async (sql, values) => {
    statement = sql;
    parameters = values;
    return [{ id }];
  });
  assert.equal(await deletion.delete(id), true);
  assert.match(statement, /DELETE FROM tenote_credentials WHERE id = \$1::uuid RETURNING id::text AS id/);
  assert.deepEqual(parameters, [id]);
});

test("不正な ID と存在しないアカウントは削除しない", async () => {
  let queries = 0;
  const deletion = createPostgresAccountDeletion(async () => { queries += 1; return []; });
  assert.equal(await deletion.delete("alice"), false);
  assert.equal(await deletion.delete(id), false);
  assert.equal(queries, 1);
});

test("DB が違う ID を返した場合は結果を拒否する", async () => {
  const deletion = createPostgresAccountDeletion(async () => [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]);
  await assert.rejects(deletion.delete(id));
});
