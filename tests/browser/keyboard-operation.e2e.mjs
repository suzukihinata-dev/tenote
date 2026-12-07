import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("キーボードだけで新規文書の作成・編集・表示の確認・書き出し・ログアウトを行える", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-keyboard-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。認証は模擬サービス、マウスは使わない`);
    const page = await browser.newPage({ acceptDownloads: true });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);
    await page.evaluate(async () => {
      const { mountApp } = await import("/src/ui/app.ts");
      document.body.replaceChildren(document.createElement("div"));
      mountApp(document.querySelector("div"), { auth: {
        currentUser: async () => ({ email: "test@example.invalid" }), signIn: async () => {}, signUp: async () => {}, signOut: async () => {},
      } });
    });
    await page.getByRole("button", { name: "新しい文書" }).waitFor();
    // フォーカス位置を、画面に示された名前で読む。
    const focused = () => page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return "body";
      return element.getAttribute("aria-label") ?? element.labels?.[0]?.textContent ?? element.textContent;
    });
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const field = page.getByLabel("本文");
    const discardDialog = "編集中の文書は保存されていません。内容を破棄しますか？";
    strictEqual(await focused(), "body");

    // Tab で「新しい文書」へ移動し、Enter で作る。作成直後に本文へフォーカスが移り、そのまま入力できる。
    await page.keyboard.press("Tab");
    strictEqual(await focused(), "ログアウト");
    await page.keyboard.press("Tab");
    strictEqual(await focused(), "新しい文書");
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "本文");
    await page.keyboard.type("abc");
    strictEqual(await field.inputValue(), "abc");
    // 元に戻す・やり直しは本文へのショートカットで行える。
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), "ab");
    await page.keyboard.press(`${modifier}+Shift+z`);
    strictEqual(await field.inputValue(), "abc");
    // 表示の確認は文字で行える。見出しから限界・凡例へ移動でき、各範囲の前に区分が書かれている。
    deepStrictEqual(await page.getByRole("heading").allTextContents(),
      ["tenote", "アカウント", "文書", "入力の特徴", "表示の限界", "範囲ごとの表示", "凡例"]);
    const ranges = await page.locator("ol > li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, text: item.lastElementChild.textContent,
    })));
    strictEqual(ranges.map(item => item.text).join(""), "abc");
    deepStrictEqual(ranges[0].label, "直接入力・速度：不明：");
    for (const item of ranges.slice(1)) strictEqual(/^直接入力・速度：(速い|普通|遅い|不明)：$/.test(item.label), true);
    strictEqual(await page.getByText("表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。", { exact: true }).count(), 1);
    // 続けて入力しても、フォーカスは本文に残る。
    await page.keyboard.type("d");
    strictEqual(await focused(), "本文");

    // Tab で「テキストを書き出す」へ移動し、Enter で書き出す。
    await page.keyboard.press("Tab");
    strictEqual(await focused(), "テキストを書き出す");
    const download = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    strictEqual(await readFile(await (await download).path(), "utf8"), "abcd");

    // 編集中に別の文書を作るときは確認を求められる。キャンセルすると編集を続けられる。
    await page.keyboard.press("Shift+Tab");
    strictEqual(await focused(), "本文");
    await page.keyboard.press("Shift+Tab");
    strictEqual(await focused(), "新しい文書");
    page.once("dialog", async dialog => { strictEqual(dialog.message(), discardDialog); await dialog.dismiss(); });
    await page.keyboard.press("Enter");
    strictEqual(await field.inputValue(), "abcd");
    page.once("dialog", dialog => dialog.accept());
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "本文");
    strictEqual(await field.inputValue(), "");
    await page.keyboard.type("次");

    // Shift+Tab で「本文」→「新しい文書」→「ログアウト」へ戻り、Enter でログアウトする。確認をキャンセルすると編集は保たれる。
    await page.keyboard.press("Shift+Tab");
    strictEqual(await focused(), "新しい文書");
    await page.keyboard.press("Shift+Tab");
    strictEqual(await focused(), "ログアウト");
    page.once("dialog", dialog => dialog.dismiss());
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "ログアウト");
    strictEqual(await field.inputValue(), "次");
    // 確認すると編集欄が閉じ、ログイン欄の最初の入力欄へフォーカスが移る。
    page.once("dialog", dialog => dialog.accept());
    await page.keyboard.press("Enter");
    await page.getByLabel("メールアドレス").waitFor();
    strictEqual(await field.count(), 0);
    strictEqual(await focused(), "メールアドレス");

    // ログインすると、次に操作する「新しい文書」へフォーカスが移る。
    await page.keyboard.type("test@example.invalid");
    await page.keyboard.press("Tab");
    strictEqual(await focused(), "パスワード");
    await page.keyboard.type("test-password");
    await page.keyboard.press("Tab");
    strictEqual(await focused(), "ログイン");
    await page.keyboard.press("Enter");
    await page.getByText(/test@example.invalid でログイン中/).waitFor();
    strictEqual(await focused(), "新しい文書");
    await page.keyboard.press("Enter");
    strictEqual(await focused(), "本文");
    await page.keyboard.type("再開");
    strictEqual(await field.inputValue(), "再開");
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
