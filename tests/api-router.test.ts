import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiRouter } from "../server/api-router.ts";

test("document and share API requests use the source rate limit", async () => {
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
  const documentsRead = await router(new Request("https://tenote.test/api/documents"));
  const documentsWrite = await router(new Request("https://tenote.test/api/documents", { method: "POST" }));
  const accountDelete = await router(new Request("https://tenote.test/api/auth-delete-account", { method: "POST", headers: { origin: "https://tenote.test" } }));

  assert.deepEqual([publicRead.status, managementRead.status, managementWrite.status, documentsRead.status, documentsWrite.status, accountDelete.status], [429, 429, 429, 429, 429, 429]);
  assert.equal(limited.length, 6);
});
