import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiRouter } from "../server/api-router.ts";

test("share reads and management requests use the source rate limit", async () => {
  const limited: string[] = [];
  const router = await createApiRouter({
    origin: "https://tenote.test",
    secret: Buffer.alloc(32, 7),
    sessionTtlMs: 60_000,
    clientIdentity: async () => "192.0.2.10",
    query: async (sql) => {
      if (sql.includes("INSERT INTO tenote_auth_limits")) {
        limited.push(sql);
        return [];
      }
      throw new Error("予期しないデータベース問い合わせ");
    },
  });

  const publicRead = await router(new Request("https://tenote.test/api/shared", { headers: { "x-share-token": "invalid" } }));
  const managementRead = await router(new Request("https://tenote.test/api/shares?documentId=doc"));
  const managementWrite = await router(new Request("https://tenote.test/api/shares", { method: "POST" }));

  assert.deepEqual([publicRead.status, managementRead.status, managementWrite.status], [429, 429, 429]);
  assert.equal(limited.length, 3);
});
