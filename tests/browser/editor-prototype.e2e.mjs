import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("編集試作でキーボード履歴と不明入力を扱う", { timeout: 30000 }, async () => {
  if (!executablePath) throw new Error("Chrome が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-prototype-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/workspace.html`);
    await page.evaluate(async () => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "1", title: "", text: "abcd", updatedAt: "2026-01-01T00:00:00.000Z", spans: [{ start: 0, end: 4, kind: "typed", speed: "fast" }] };
      const root = document.createElement("div");
      document.body.replaceChildren(root);
      window.current = doc;
      window.adapter = mountEditorSessionPrototype(root, { document: doc, isDirty: false, saveStatus: "idle" }, (next) => { window.current = next; }, () => {});
    });
    const textarea = page.getByLabel("本文");
    await textarea.focus();
    await textarea.evaluate((el) => el.setSelectionRange(2, 2));
    await page.keyboard.insertText("日");
    strictEqual(await textarea.inputValue(), "ab日cd");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    strictEqual(await textarea.inputValue(), "abcd");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [{ start: 0, end: 4, kind: "typed", speed: "fast" }]);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
    strictEqual(await textarea.inputValue(), "ab日cd");
    // メニュー等の historyUndo はキャンセル可能ならブラウザ独自の履歴を抑止する。
    strictEqual(await textarea.evaluate((el) => el.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }))), false);
    strictEqual(await textarea.inputValue(), "abcd");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [{ start: 0, end: 4, kind: "typed", speed: "fast" }]);
    strictEqual(await textarea.evaluate((el) => el.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyRedo", bubbles: true, cancelable: true }))), false);
    strictEqual(await textarea.inputValue(), "ab日cd");
    await textarea.evaluate((el) => {
      el.value = "変更";
      el.dispatchEvent(new InputEvent("input", { inputType: "insertText", bubbles: true, isComposing: true }));
    });
    strictEqual(await textarea.inputValue(), "変更");
    deepStrictEqual(await page.evaluate(() => window.current.spans), []);
    strictEqual(await page.getByRole("status").textContent(), "入力操作を特定できなかったため、入力属性を不明にしました。");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    strictEqual(await textarea.inputValue(), "ab日cd");
    // 接続先で例外が起きても入力直後の本文や続けて入力した内容を消さない。
    await page.evaluate(async () => {
      window.adapter.destroy();
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "2", title: "", text: "元", updatedAt: "2026-01-01T00:00:00.000Z", spans: [] };
      const root = document.createElement("div");
      document.body.replaceChildren(root);
      window.adapter = mountEditorSessionPrototype(root, { document: doc, isDirty: false, saveStatus: "idle" }, () => { throw new Error("接続先エラー"); }, () => {});
      window.oldState = { document: doc, isDirty: false, saveStatus: "idle" };
    });
    await textarea.focus();
    await textarea.evaluate((el) => el.setSelectionRange(1, 1));
    await page.keyboard.insertText("新");
    strictEqual(await textarea.inputValue(), "元新");
    strictEqual(await page.getByRole("status").textContent(), "編集内容を反映できませんでした。入力欄の本文をコピーしてください。");
    strictEqual(await page.getByRole("button", { name: "保存", exact: true }).isDisabled(), true);
    await page.evaluate(() => window.adapter.update(window.oldState));
    strictEqual(await textarea.inputValue(), "元新");
    await page.keyboard.insertText("続");
    strictEqual(await textarea.inputValue(), "元新続");
    // 履歴の通知が失敗したときも、操作直前の本文を保持する。
    await page.evaluate(async () => {
      window.adapter.destroy();
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "3", title: "", text: "元", updatedAt: "2026-01-01T00:00:00.000Z", spans: [] };
      const root = document.createElement("div");
      document.body.replaceChildren(root);
      window.failHistory = false;
      window.changes = 0;
      window.adapter = mountEditorSessionPrototype(root, { document: doc, isDirty: false, saveStatus: "idle" }, () => {
        window.changes++;
        if (window.failHistory) throw new Error("接続先エラー");
      }, () => {});
    });
    await textarea.focus();
    await textarea.evaluate((el) => el.dispatchEvent(new InputEvent("input", { inputType: "insertText", bubbles: true })));
    strictEqual(await page.evaluate(() => window.changes), 0);
    await textarea.evaluate((el) => el.setSelectionRange(1, 1));
    await page.keyboard.insertText("新");
    strictEqual(await textarea.inputValue(), "元新");
    await page.evaluate(() => { window.failHistory = true; });
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    strictEqual(await textarea.inputValue(), "元新");
    strictEqual(await page.getByRole("status").textContent(), "編集内容を反映できませんでした。入力欄の本文をコピーしてください。");
    await page.close();
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
