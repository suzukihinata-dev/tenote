import { test } from "node:test";
import { ok, strictEqual } from "node:assert";
import { openHttpApp } from "./http-app-harness.mjs";

// 日時の書式と状態の文の書き方（R1-070）。本番と同じ設定で、通信は模擬 API。

const STAMP = /\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/;

test("削除した記事の復元期限と共有の一覧の日時は、ブラウザーの言語設定が英語でも同じ書式", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { locale: "en-US" });
  try {
    strictEqual(await page.evaluate(() => navigator.language), "en-US");
    await open("recovery", { user: "alice" });
    const item = page.locator("[data-recovery] li", { hasText: "復元期限" }).first();
    await item.waitFor();
    const text = await item.textContent();
    ok(STAMP.test(text) && !/AM|PM/.test(text), text);
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "「週末の計画」を共有" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("共有リンクはありません。", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "共有リンクを作成" }).click();
    await dialog.getByText(/共有リンクを作成しました/).waitFor();
    const share = await dialog.locator(".share-list li").first().textContent();
    ok(STAMP.test(share) && !/AM|PM/.test(share), share);
  } finally { await close(); }
});
