import { test } from "node:test";
import { deepStrictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { loadAppStyles, looks, readColorLayer, readRanges } from "./attribute-helpers.mjs";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("直接入力の間隔を表示し、編集後は計測をリセットする", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome が見つかりません");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-speed-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic("信頼されたキーボード入力と注入した単調時計で境界値を確認");
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    await loadAppStyles(page);
    await page.evaluate(async () => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      const doc = { id: "speed", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
      document.body.replaceChildren(document.createElement("main"));
      window.current = doc; window.time = 1000;
      mountEditorSessionPrototype(document.querySelector("main"), { document: doc, isDirty: false, saveStatus: "idle" }, next => { window.current = next; }, () => {}, { now: () => window.time });
    });
    const field = page.getByLabel("本文");
    await field.focus();
    for (const [key, time] of [["a", 1000], ["b", 1199], ["c", 1399], ["d", 1898], ["e", 2398], ["f", 7398]]) {
      await page.evaluate(value => { window.time = value; }, time);
      await page.keyboard.type(key);
    }
    deepStrictEqual(await page.evaluate(() => window.current.spans), [
      { start: 0, end: 1, kind: "typed", speed: "unknown" },
      { start: 1, end: 2, kind: "typed", speed: "fast" },
      { start: 2, end: 4, kind: "typed", speed: "medium" },
      { start: 4, end: 5, kind: "typed", speed: "slow" },
      { start: 5, end: 6, kind: "typed", speed: "unknown" },
    ]);
    // 本文欄の右上の「詳しく」で、範囲ごとの区分と見た目を確かめる。速度を測れない文字は色を付けない。
    deepStrictEqual((await readRanges(page)).map(({ label, color }) => ({ label, color })), [
      { label: "直接入力・速度：不明：", color: looks.none },
      { label: "直接入力・速度：速い：", color: looks.fast },
      { label: "直接入力・速度：普通：", color: looks.medium },
      { label: "直接入力・速度：遅い：", color: looks.slow },
      { label: "直接入力・速度：不明：", color: looks.none },
    ]);
    await page.keyboard.press("Backspace");
    await page.evaluate(() => { window.time = 7400; });
    await page.keyboard.type("g");
    deepStrictEqual((await page.evaluate(() => window.current.spans)).at(-1),
      { start: 5, end: 6, kind: "typed", speed: "unknown" });
    deepStrictEqual(await readColorLayer(page), [
      { color: looks.none, text: "a" },
      { color: looks.fast, text: "b" },
      { color: looks.medium, text: "cd" },
      { color: looks.slow, text: "e" },
      { color: looks.none, text: "g" },
    ]);
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
