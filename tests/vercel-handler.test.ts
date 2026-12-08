import test from "node:test";
import assert from "node:assert/strict";
import api from "../server/vercel-handler.ts";
import cleanup from "../server/vercel-cleanup-handler.ts";

const keys = ["VERCEL", "TENOTE_SERVER_ENABLED", "DATABASE_URL", "TENOTE_ORIGIN", "TENOTE_RATE_SECRET", "CRON_SECRET"] as const;
type EnvSnapshot = Partial<Record<typeof keys[number], string>>;

async function isolatedEnv(values: EnvSnapshot, run: () => Promise<void>): Promise<void> {
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]])) as EnvSnapshot;
  for (const key of keys) {
    const value = values[key];
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  try { await run(); }
  finally { for (const key of keys) { const value = previous[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
}

test("Vercel API は未設定なら一般的な503を返し、設定値を漏らさない", async () => {
  await isolatedEnv({ VERCEL: "1", TENOTE_SERVER_ENABLED: "false", DATABASE_URL: "postgresql://secret.invalid/db", TENOTE_ORIGIN: "https://secret.example", TENOTE_RATE_SECRET: "f".repeat(64) }, async () => {
    const response = await api.fetch(new Request("https://tenote.example/api/documents"));
    assert.equal(response.status, 503);
    const body = await response.text();
    assert.match(body, /現在利用できません/);
    assert.doesNotMatch(body, /secret|postgresql/);
    assert.equal(response.headers.get("cache-control"), "no-store");
  });
});

test("期限処理は不正な呼び出しを拒否し、秘密を応答に含めない", async () => {
  await isolatedEnv({ VERCEL: "1", TENOTE_SERVER_ENABLED: "true", CRON_SECRET: "cron-secret-value-at-least-32-characters-long", DATABASE_URL: "postgresql://secret.invalid/db" }, async () => {
    const wrong = await cleanup.fetch(new Request("https://tenote.example/api/cleanup", { headers: { authorization: "Bearer wrong-secret" } }));
    assert.equal(wrong.status, 404);
    const wrongBody = await wrong.text();
    assert.equal(wrongBody, "");

    const wrongMethod = await cleanup.fetch(new Request("https://tenote.example/api/cleanup", { method: "POST", headers: { authorization: "Bearer cron-secret-value-at-least-32-characters-long" } }));
    assert.equal(wrongMethod.status, 405);

    const invalidDatabase = await cleanup.fetch(new Request("https://tenote.example/api/cleanup", { headers: { authorization: "Bearer cron-secret-value-at-least-32-characters-long" } }));
    assert.equal(invalidDatabase.status, 503);
    const body = await invalidDatabase.text();
    assert.match(body, /現在利用できません/);
    assert.doesNotMatch(body, /secret|invalid/);
  });
});
