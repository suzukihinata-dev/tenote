import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";
import { readRanges } from "./attribute-helpers.mjs";

test("画面切り替えで未保存の本文と入力の特徴を維持する", { timeout: 30000 }, async t => {
  const { page, mount, close } = await openApp(t);
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await mount();
    await page.getByRole("button", { name: "新しい文書" }).click();
    const field = page.getByLabel("本文");
    await field.fill("まだ保存していない文章");
    // 「入力の特徴」の画面は廃止した。範囲ごとの表示はエディターの「詳しく」で確かめる。
    strictEqual((await readRanges(page)).map(range => range.text).join(""), "まだ保存していない文章");
    await page.locator("body").evaluate(() => { document.activeElement?.blur(); });
    const feed = page.locator('[data-view-button="feed"]');
    await feed.focus();
    await page.keyboard.press("Enter");
    strictEqual(await feed.getAttribute("aria-current"), "page");
    strictEqual(await field.isVisible(), false);
    // ログイン中のアカウントのボタンはメニューを開き、「アカウント設定」で設定の画面に移る。
    await page.locator('[data-view-button="account"]').click();
    await page.locator('[data-account-item="account"]').click();
    strictEqual(await page.getByRole("button", { name: "ログアウト" }).isVisible(), true);
    await page.locator('[data-view-button="documents"]').click();
    strictEqual(await field.inputValue(), "まだ保存していない文章");
    strictEqual(await page.getByText("未保存の変更があります。", { exact: true }).isVisible(), true);
    strictEqual((await readRanges(page)).map(range => range.text).join(""), "まだ保存していない文章");
    strictEqual(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally { await close(); }
});
