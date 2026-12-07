import { test } from "node:test";
import { strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("認証後に新規文書を作り、本文を編集し元に戻せる", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-app-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic("認証は模擬サービス、IME と Neon の実接続は対象外");
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    await page.evaluate(async () => {
      const { mountApp } = await import("/src/ui/app.ts");
      document.body.replaceChildren(document.createElement("div"));
      mountApp(document.querySelector("div"), { auth: {
        currentUser: async () => ({ email: "test@example.invalid" }), signIn: async () => {}, signUp: async () => {}, signOut: async () => {},
      } });
    });
    await page.getByRole("button", { name: "新しい文書" }).click();
    const field = page.getByLabel("本文");
    await field.focus();
    await page.keyboard.type("abc");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Backspace");
    strictEqual(await field.inputValue(), "ac");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("日本語");
    strictEqual(await field.inputValue(), "a\n日本語c");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    strictEqual(await field.inputValue(), "a\nc");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
    strictEqual(await field.inputValue(), "a\n日本語c");
    await page.evaluate(() => navigator.clipboard.writeText("貼付\n二行"));
    await field.evaluate(el => el.setSelectionRange(1, 1));
    await page.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
    strictEqual(await field.inputValue(), "a貼付\n二行\n日本語c");
    await page.getByText("貼り付け・速度：不明：", { exact: true }).waitFor();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    strictEqual(await field.inputValue(), "a\n日本語c");
    await page.getByText("文書の保存機能は準備中です。画面を閉じると入力内容は失われます。必要に応じてテキストを書き出してください。", { exact: true }).waitFor();
    strictEqual(await page.getByRole("button", { name: "保存", exact: true }).count(), 0);
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("button", { name: "ログアウト" }).click();
    strictEqual(await field.inputValue(), "a\n日本語c");
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
