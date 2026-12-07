import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

// 表示の定義（入力属性の表示）に対応する、ブラウザで計算された色。
const shown = (label, color, text) => ({ label: `${label}：`, color, text });
const fast = (text) => shown("直接入力・速度：速い", "rgb(29, 78, 216)", text);
const medium = (text) => shown("直接入力・速度：普通", "rgb(22, 101, 52)", text);
const slow = (text) => shown("直接入力・速度：遅い", "rgb(146, 64, 14)", text);
const speedUnknown = (text) => shown("直接入力・速度：不明", "rgb(75, 85, 99)", text);
const pasted = (text) => shown("貼り付け・速度：不明", "rgb(75, 85, 99)", text);
const sourceUnknown = (text) => shown("入力元不明・速度：不明", "rgb(75, 85, 99)", text);
const span = (start, end, kind, speed) => ({ start, end, kind, speed });

test("本文の途中を置換・削除・改行しても、前後の属性を保ち置換部分に操作に応じた属性を付ける", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-replacement-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。信頼されたキーボード操作と注入した単調時計で確認`);
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    await page.evaluate(async () => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "replace", title: "", text: "あいうえお", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
        { start: 0, end: 1, kind: "typed", speed: "fast" },
        { start: 1, end: 2, kind: "typed", speed: "medium" },
        { start: 2, end: 3, kind: "typed", speed: "slow" },
        { start: 3, end: 4, kind: "pasted", speed: "unknown" },
      ] };
      document.body.replaceChildren(document.createElement("main"));
      window.current = doc; window.time = 1000;
      mountEditorSessionPrototype(document.querySelector("main"), { document: doc, isDirty: false, saveStatus: "idle" }, next => { window.current = next; }, () => {}, { now: () => window.time });
      await navigator.clipboard.writeText("P\nQ");
    });
    const field = page.getByLabel("本文");
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const select = (start, end) => field.evaluate((el, range) => el.setSelectionRange(range[0], range[1]), [start, end]);
    const state = async () => ({
      text: await field.inputValue(),
      spans: await page.evaluate(() => window.current.spans),
      display: await page.locator("ol > li").evaluateAll(items => items.map(item => ({
        label: item.firstElementChild.textContent, color: getComputedStyle(item.lastElementChild).color, text: item.lastElementChild.textContent,
      }))),
    });
    const setTime = (time) => page.evaluate(value => { window.time = value; }, time);
    const initialSpans = [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "medium"), span(2, 3, "typed", "slow"), span(3, 4, "pasted", "unknown"),
    ];
    const initialDisplay = [fast("あ"), medium("い"), slow("う"), pasted("え"), sourceUnknown("お")];
    await field.focus();
    deepStrictEqual(await state(), { text: "あいうえお", spans: initialSpans, display: initialDisplay });

    // 選択範囲を直接入力で置き換える。置換部分は最初の直接入力として速度不明になり、前後は保たれる。
    await select(1, 3);
    await page.keyboard.type("x");
    deepStrictEqual(await state(), { text: "あxえお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "unknown"), span(2, 3, "pasted", "unknown"),
    ], display: [fast("あ"), speedUnknown("x"), pasted("え"), sourceUnknown("お")] });
    // 続けて入力した文字は間隔から速度が付く。属性の異なる範囲は混ざらない。
    await setTime(1300);
    await page.keyboard.type("y");
    const replacedTwice = [fast("あ"), speedUnknown("x"), medium("y"), pasted("え"), sourceUnknown("お")];
    deepStrictEqual(await state(), { text: "あxyえお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "unknown"), span(2, 3, "typed", "medium"), span(3, 4, "pasted", "unknown"),
    ], display: replacedTwice });
    // 元に戻す・やり直すでも本文と属性を一体で戻す。
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual((await state()).display, [fast("あ"), speedUnknown("x"), pasted("え"), sourceUnknown("お")]);
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual(await state(), { text: "あいうえお", spans: initialSpans, display: initialDisplay });
    await page.keyboard.press(`${modifier}+Shift+z`);
    deepStrictEqual((await state()).display, [fast("あ"), speedUnknown("x"), pasted("え"), sourceUnknown("お")]);
    await page.keyboard.press(`${modifier}+Shift+z`);
    deepStrictEqual((await state()).display, replacedTwice);
    await page.keyboard.press(`${modifier}+z`);
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual(await state(), { text: "あいうえお", spans: initialSpans, display: initialDisplay });

    // 選択範囲を複数行の貼り付けで置き換える。直後の貼り付け範囲と同じ属性なら一つの範囲にまとまる。
    await select(2, 4);
    await page.keyboard.press(`${modifier}+v`);
    deepStrictEqual(await state(), { text: "あいP\nQお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "medium"), span(2, 5, "pasted", "unknown"),
    ], display: [fast("あ"), medium("い"), pasted("P\nQ"), sourceUnknown("お")] });
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual(await state(), { text: "あいうえお", spans: initialSpans, display: initialDisplay });

    // 選択範囲を改行で置き換える。改行は入力元を特定できないため不明とし、前後の属性を保つ。
    await select(1, 2);
    await page.keyboard.press("Enter");
    deepStrictEqual(await state(), { text: "あ\nうえお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "unknown", "unknown"), span(2, 3, "typed", "slow"), span(3, 4, "pasted", "unknown"),
    ], display: [fast("あ"), sourceUnknown("\n"), slow("う"), pasted("え"), sourceUnknown("お")] });
    await page.keyboard.press(`${modifier}+z`);

    // 選択範囲をキー操作と一致しない挿入で置き換える。入力元を推測せず不明にする。
    await select(0, 1);
    await page.keyboard.insertText("ア");
    deepStrictEqual(await state(), { text: "アいうえお", spans: [
      span(0, 1, "unknown", "unknown"), span(1, 2, "typed", "medium"), span(2, 3, "typed", "slow"), span(3, 4, "pasted", "unknown"),
    ], display: [sourceUnknown("ア"), medium("い"), slow("う"), pasted("え"), sourceUnknown("お")] });
    await page.keyboard.press(`${modifier}+z`);

    // 途中の範囲を選択して削除し、その位置に入力する。削除で生じた隙間は属性を持たず不明として表示する。
    await select(2, 4);
    await page.keyboard.press("Backspace");
    deepStrictEqual(await state(), { text: "あいお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "medium"),
    ], display: [fast("あ"), medium("い"), sourceUnknown("お")] });
    await page.keyboard.type("z");
    deepStrictEqual(await state(), { text: "あいzお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "medium"), span(2, 3, "typed", "unknown"),
    ], display: [fast("あ"), medium("い"), speedUnknown("z"), sourceUnknown("お")] });
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual(await state(), { text: "あいお", spans: [
      span(0, 1, "typed", "fast"), span(1, 2, "typed", "medium"),
    ], display: [fast("あ"), medium("い"), sourceUnknown("お")] });
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual(await state(), { text: "あいうえお", spans: initialSpans, display: initialDisplay });
    strictEqual(await page.getByRole("status").textContent(), "");
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
