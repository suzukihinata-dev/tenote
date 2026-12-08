import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";

test("画面切り替えで未保存の本文と入力の特徴を維持する", { timeout: 30000 }, async t => {
  const { page, mount, close } = await openApp(t);
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await mount();
    await page.getByRole("button", { name: "新しい文書" }).click();
    const field = page.getByLabel("本文");
    await field.fill("まだ保存していない文章");
    const attributes = page.locator('[data-view-button="attributes"]');
    await attributes.focus();
    await page.keyboard.press("Enter");
    strictEqual(await attributes.getAttribute("aria-current"), "page");
    strictEqual(await field.isVisible(), false);
    strictEqual(await page.getByRole("heading", { name: "入力の特徴" }).isVisible(), true);
    strictEqual(await page.locator('[data-view="attributes"]').getByText("まだ保存していない文章", { exact: true }).isVisible(), true);
    await page.locator('[data-view-button="account"]').click();
    strictEqual(await page.getByRole("button", { name: "ログアウト" }).isVisible(), true);
    await page.locator('[data-view-button="documents"]').click();
    strictEqual(await field.inputValue(), "まだ保存していない文章");
    strictEqual(await page.getByText("未保存の変更があります。", { exact: true }).isVisible(), true);
    strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally { await close(); }
});
