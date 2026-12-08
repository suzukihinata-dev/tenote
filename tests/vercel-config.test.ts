import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("Vercel の全ページ応答はリファラー漏えいと iframe 表示を抑える", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  const rule = config.headers.find((item: { source?: string }) => item.source === "/(.*)");
  assert.ok(rule);
  const headers = new Map(rule.headers.map((item: { key: string; value: string }) => [item.key, item.value]));
  assert.equal(headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("X-Frame-Options"), "DENY");
});
