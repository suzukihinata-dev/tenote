import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";

test("認証先未設定の起動は端末内モードで文書を作成・再読込できる", { timeout: 30000 }, async (t) => {
  const { page, origin, close } = await openApp(t);
  try {
    await page.goto(origin);
    await page.locator('[data-view-button="account"]').click();
    await page.getByText(/ログインせず、この端末のブラウザー内に保存して利用しています/).waitFor();
    await page.locator('[data-view-button="documents"]').click();
    await page.getByRole("button", { name: "新しい文書" }).waitFor();
    strictEqual(await page.locator("[data-documents]").isHidden(), false);

    await page.getByRole("button", { name: "新しい文書" }).click();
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
