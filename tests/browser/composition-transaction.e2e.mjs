import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("変換途中は文書を変更せず、確定と取消しで本文・属性を保つ", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-ime-test-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic("合成した変換イベントの確認。実際の日本語入力方式は別途検証する");
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    await page.evaluate(async () => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "ime", title: "", text: "前後", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
        { start: 0, end: 1, kind: "typed", speed: "fast" },
        { start: 1, end: 2, kind: "pasted", speed: "unknown" },
      ] };
      document.body.replaceChildren(document.createElement("main"));
      window.original = doc;
      window.current = doc;
      window.changes = 0;
      mountEditorSessionPrototype(document.querySelector("main"), { document: doc, isDirty: false, saveStatus: "idle" }, next => { window.current = next; window.changes++; }, () => {});
    });
    const field = page.getByLabel("本文");
    await field.focus();
    await field.evaluate(el => {
      el.setSelectionRange(1, 1);
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      for (const value of ["前きょう後", "前今日後", "前教後", "前今日後"]) {
        el.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
        el.value = value;
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      }
    });
    strictEqual(await page.evaluate(() => window.changes), 0);
    deepStrictEqual(await page.locator("[data-attribute-color-layer] > span").evaluateAll(items => items.map(item => ({
      color: getComputedStyle(item).color, text: item.textContent,
    }))), [
      { color: "rgb(29, 78, 216)", text: "前" },
      { color: "rgb(75, 85, 99)", text: "今日" },
      { color: "rgb(75, 85, 99)", text: "後" },
    ]);
    await field.evaluate(el => {
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: false }));
    });
    await page.waitForFunction(() => window.changes === 1);
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 3, kind: "ime", speed: "unknown" },
      { start: 3, end: 4, kind: "pasted", speed: "unknown" },
    ]);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    deepStrictEqual(await page.evaluate(() => window.current), await page.evaluate(() => window.original));
    await field.evaluate(el => {
      el.setSelectionRange(1, 1);
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      el.value = "前きょう後";
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      el.value = "前後";
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    await page.waitForTimeout(25);
    deepStrictEqual(await page.evaluate(() => window.current), await page.evaluate(() => window.original));
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});

test("初回と改行後の変換を、それぞれの打鍵間隔で色分けする", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-ime-speed-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic("trusted keydown の間隔を固定し、日本語の変換イベントは模擬");
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    await page.evaluate(async () => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      document.body.replaceChildren(document.createElement("main"));
      window.time = 1000;
      window.step = 100;
      window.collectImeKeys = false;
      document.addEventListener("keydown", event => {
        if (!window.collectImeKeys || !/^[a-z]$/.test(event.key)) return;
        window.time += window.step;
        event.preventDefault();
      }, true);
      window.current = { id: "ime-speed", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
      mountEditorSessionPrototype(document.querySelector("main"), { document: window.current, isDirty: false, saveStatus: "idle" }, next => { window.current = next; }, () => {}, { now: () => window.time });
    });
    const field = page.getByLabel("本文");
    await field.focus();
    await field.evaluate(element => element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })));
    await page.evaluate(() => { window.collectImeKeys = true; });
    await page.keyboard.type("kyou");
    await field.evaluate(element => {
      element.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      element.value = "きょう";
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
    });
    strictEqual(await page.evaluate(() => window.current.text), "");
    strictEqual(await page.locator("[data-attribute-color-layer] > span").first().evaluate(element => getComputedStyle(element).color), "rgb(75, 85, 99)");
    await field.evaluate(element => element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "きょう" })));
    await page.waitForFunction(() => window.current.text === "きょう");
    deepStrictEqual(await page.evaluate(() => window.current.spans), [{ start: 0, end: 3, kind: "ime", speed: "fast" }]);
    await field.press("End");
    await field.press("Enter");
    await page.evaluate(() => { window.step = 300; });
    await field.evaluate(element => { element.setSelectionRange(4, 4); element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    await page.keyboard.type("kana");
    await field.evaluate(element => {
      element.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      element.value = "きょう\nかな";
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "かな" }));
    });
    await page.waitForFunction(() => window.current.text === "きょう\nかな");
    const spans = await page.evaluate(() => window.current.spans);
    deepStrictEqual(spans.find(span => span.start === 4), { start: 4, end: 6, kind: "ime", speed: "medium" });
    await page.evaluate(() => { window.step = 600; });
    await field.evaluate(element => { element.setSelectionRange(1, 1); element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    await page.keyboard.type("abc");
    await field.evaluate(element => {
      element.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      element.value = "きあょう\nかな";
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", isComposing: true }));
      element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "あ" }));
    });
    await page.waitForFunction(() => window.current.text === "きあょう\nかな");
    deepStrictEqual(await page.evaluate(() => window.current.spans.find(span => span.start === 1)),
      { start: 1, end: 2, kind: "ime", speed: "slow" });
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
