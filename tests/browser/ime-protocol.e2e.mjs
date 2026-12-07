import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("ブラウザの変換操作を自動実行し確定・取消しを確認する", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-ime-protocol-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic("Chrome の開発者向けプロトコルで変換を模擬。OS の日本語入力エンジンは対象外");
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/editor-live.html`);
    const field = page.getByLabel("本文");
    const protocol = await page.context().newCDPSession(page);
    const set = async text => protocol.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(1, 1));
    await set("きょう");
    await set("今日");
    await set("教");
    await set("今日");
    strictEqual(await field.inputValue(), "前今日後");
    strictEqual(JSON.parse(await page.locator("#result").textContent()).text, "前後");
    await protocol.send("Input.insertText", { text: "今日" });
    await page.waitForFunction(() => JSON.parse(document.querySelector("#result").textContent).text === "前今日後");
    deepStrictEqual(JSON.parse(await page.locator("#result").textContent()).spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 3, kind: "unknown", speed: "unknown" },
      { start: 3, end: 4, kind: "pasted", speed: "unknown" },
    ]);
    await page.getByRole("button", { name: "初期状態に戻す" }).click();
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(1, 1));
    await set("きょう");
    await set("");
    await page.waitForFunction(() => document.querySelector("textarea").value === "前後");
    deepStrictEqual(JSON.parse(await page.locator("#result").textContent()).spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "pasted", speed: "unknown" },
    ]);
    await field.evaluate(el => el.setSelectionRange(1, 2));
    await set("ご");
    await protocol.send("Input.insertText", { text: "後" });
    await page.waitForFunction(() => JSON.parse(document.querySelector("#result").textContent).spans[1]?.kind === "unknown");
    deepStrictEqual(JSON.parse(await page.locator("#result").textContent()).spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "unknown", speed: "unknown" },
    ]);
    // 確定の直後に続けて入力した文字は、確定文字に含めず直接入力として扱う。
    await page.getByRole("button", { name: "初期状態に戻す" }).click();
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(1, 1));
    await set("きょう");
    await protocol.send("Input.insertText", { text: "今日" });
    await page.keyboard.type("x");
    strictEqual(await field.inputValue(), "前今日x後");
    await page.waitForFunction(() => JSON.parse(document.querySelector("#result").textContent).text === "前今日x後");
    deepStrictEqual(JSON.parse(await page.locator("#result").textContent()).spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 3, kind: "unknown", speed: "unknown" },
      { start: 3, end: 4, kind: "typed", speed: "unknown" },
      { start: 4, end: 5, kind: "pasted", speed: "unknown" },
    ]);
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
