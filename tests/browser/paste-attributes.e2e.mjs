import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("複数行の貼り付けで前後の属性を保つ", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-paste-test-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。実 IME、音声入力は対象外`);
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    await page.evaluate(async () => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "paste", title: "", text: "前後", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
        { start: 0, end: 1, kind: "typed", speed: "fast" },
        { start: 1, end: 2, kind: "typed", speed: "slow" },
      ] };
      const root = document.createElement("main");
      document.body.replaceChildren(root);
      window.current = doc;
      mountEditorSessionPrototype(root, { document: doc, isDirty: false, saveStatus: "idle" }, next => { window.current = next; }, () => {});
      window.inputEvents = [];
      const field = root.querySelector("textarea");
      for (const name of ["paste", "beforeinput", "input"]) field.addEventListener(name, event => {
        window.inputEvents.push({ type: event.type, inputType: event.inputType ?? null, trusted: event.isTrusted });
      });
      await navigator.clipboard.writeText("一行目\n二行目");
    });
    const field = page.getByLabel("本文");
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(1, 1));
    await page.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
    strictEqual(await field.inputValue(), "前一行目\n二行目後");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 8, kind: "pasted", speed: "unknown" },
      { start: 8, end: 9, kind: "typed", speed: "slow" },
    ]);
    deepStrictEqual(await page.evaluate(() => window.inputEvents), [
      { type: "paste", inputType: null, trusted: true },
      { type: "beforeinput", inputType: "insertFromPaste", trusted: true },
      { type: "input", inputType: "insertFromPaste", trusted: true },
    ]);
    // 信頼済みのキー操作と一致する直接入力は識別し、貼り付け後の速度は不明。
    await page.keyboard.type("x");
    strictEqual(await field.inputValue(), "前一行目\n二行目x後");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 8, kind: "pasted", speed: "unknown" },
      { start: 8, end: 9, kind: "typed", speed: "unknown" },
      { start: 9, end: 10, kind: "typed", speed: "slow" },
    ]);
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), "前一行目\n二行目後");
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), "前後");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "typed", speed: "slow" },
    ]);
    await page.keyboard.press(`${modifier}+Shift+z`);
    strictEqual(await field.inputValue(), "前一行目\n二行目後");
    await field.evaluate(el => el.setSelectionRange(1, 8));
    await page.keyboard.press("Backspace");
    strictEqual(await field.inputValue(), "前後");
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 8, kind: "pasted", speed: "unknown" },
      { start: 8, end: 9, kind: "typed", speed: "slow" },
    ]);
    await page.keyboard.press(`${modifier}+Shift+z`);
    strictEqual(await field.inputValue(), "前後");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "typed", speed: "slow" },
    ]);
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
