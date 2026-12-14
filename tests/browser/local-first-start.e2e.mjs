import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";

test("認証先未設定の起動は端末内モードで文書を作成・再読込できる", { timeout: 30000 }, async (t) => {
  const { page, origin, close } = await openApp(t);
  try {
    await page.goto(origin);
    // ローカル版は「アカウント」ではなく「保存方法」のボタンで、メニューを開かず画面を直接開く。
    const storage = page.getByRole("button", { name: "保存方法", exact: true });
    strictEqual(await storage.getAttribute("aria-expanded"), null);
    // ローカル版には復元画面がなく、#recovery は記事を書く画面へ転送される。
    await page.evaluate(() => { location.hash = "#recovery"; });
    await page.locator("[data-documents]").waitFor({ state: "visible" });
    strictEqual(await page.locator('[data-view="recovery"]').isHidden(), true);
    await storage.click();
    await page.getByRole("heading", { name: "保存方法" }).waitFor();
    await page.getByText(/ログインせず、この端末のブラウザー内に保存して利用しています/).waitFor();
    await page.locator('[data-view-button="documents"]').click();
    await page.getByRole("button", { name: "新規作成" }).waitFor();
    strictEqual(await page.locator("[data-documents]").isHidden(), false);

    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("タイトル").fill("端末内の確認文書");
    await page.getByLabel("本文").fill("このブラウザーに保存");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();

    await page.reload();
    await page.getByRole("button", { name: "端末内の確認文書", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "このブラウザーに保存");
  } finally {
    await close();
  }
});
