import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

const labels = ["直接入力・速度：速い", "直接入力・速度：普通", "直接入力・速度：遅い", "直接入力・速度：不明",
  "日本語変換・速度：速い", "日本語変換・速度：普通", "日本語変換・速度：遅い", "日本語変換・速度：不明",
  "貼り付け・速度：不明", "入力元不明・速度：不明"];

test("色に頼らずに凡例と文字で区分を確認でき、表示の限界を読める", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-legend-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。色の見分けやすさや実際の画面の読みやすさは対象外`);
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    const mount = (text, spans) => page.evaluate(async ({ text, spans }) => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      window.adapter?.destroy();
      const doc = { id: "legend", title: "", text, spans, updatedAt: "2026-01-01T00:00:00.000Z" };
      document.body.replaceChildren(document.createElement("main"));
      window.adapter = mountEditorSessionPrototype(document.querySelector("main"), { document: doc, isDirty: false, saveStatus: "idle" }, () => {}, () => {});
    }, { text, spans });
    const view = page.locator("section").filter({ has: page.getByRole("heading", { name: "入力の特徴", exact: true }) });
    const limits = view.locator("[data-attribute-limits]");
    const legend = view.locator("[data-attribute-legend]");
    const entries = () => legend.locator("li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, color: getComputedStyle(item.firstElementChild).color, description: item.lastElementChild.textContent,
    })));
    const ranges = () => page.locator("ol > li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, color: getComputedStyle(item.lastElementChild).color, text: item.lastElementChild.textContent,
    })));

    // まだ入力していない文書でも、表示の限界と凡例を画面で読める。
    await mount("", []);
    strictEqual(await limits.isVisible(), true);
    deepStrictEqual(await limits.locator("li").allTextContents(), [
      "表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。",
      "人が書いたか、AI が生成したかを判定するものではありません。",
      "以前に保存した日本語変換の色は、当時の計算方法による場合があります。",
    ]);
    strictEqual(await legend.isVisible(), true);
    const guide = await entries();
    deepStrictEqual(guide.map((entry) => entry.label), labels);
    for (const entry of guide) {
      strictEqual(entry.description.endsWith("。"), true);
      strictEqual(entry.description.startsWith("："), true);
    }
    strictEqual(new Set(guide.map((entry) => entry.description)).size, labels.length);
    // 暫定案の境界値と、速度を測れない代表的な操作を説明で示す。
    const descriptions = guide.map((entry) => entry.description).join("\n");
    for (const expected of ["200 ms 未満", "200 ms 以上 500 ms 未満", "500 ms 以上 5000 ms 未満", "文書の最初の文字", "5000 ms 以上あけて入力した文字",
      "貼り付け・日本語変換・削除・元に戻すなどの操作の直後", "貼り付けは速度を測らない", "入力元や速度を推測しない"]) {
      strictEqual(descriptions.includes(expected), true, expected);
    }

    // 十の区分すべてを含む文書で、凡例と範囲の表示が対応する。
    await mount("あいうえおかきくけこ", [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "typed", speed: "medium" },
      { start: 2, end: 3, kind: "typed", speed: "slow" },
      { start: 3, end: 4, kind: "typed", speed: "unknown" },
      { start: 4, end: 5, kind: "ime", speed: "fast" },
      { start: 5, end: 6, kind: "ime", speed: "medium" },
      { start: 6, end: 7, kind: "ime", speed: "slow" },
      { start: 7, end: 8, kind: "ime", speed: "unknown" },
      { start: 8, end: 9, kind: "pasted", speed: "unknown" },
    ]);
    const normal = await ranges();
    deepStrictEqual(normal.map((item) => item.label.slice(0, -1)), labels);
    const legendColors = new Map((await entries()).map((entry) => [entry.label, entry.color]));
    for (const item of normal) strictEqual(legendColors.get(item.label.slice(0, -1)), item.color);
    // 速度ごとに異なる色になり、不明を示す三区分は同じ色で文字だけで区別する。
    strictEqual(new Set([...normal.slice(0, 3), ...normal.slice(4, 7)].map((item) => item.color)).size, 3);
    strictEqual(new Set([normal[3], normal[7], normal[8], normal[9]].map((item) => item.color)).size, 1);

    // 色を識別できない環境（強制された配色）ではすべての文字が同じ色になっても、前の文字で区分を確認できる。
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await ranges();
    const forcedGuide = await entries();
    strictEqual(new Set([...forced, ...forcedGuide].map((item) => item.color)).size, 1);
    deepStrictEqual(forced.map((item) => item.label), normal.map((item) => item.label));
    deepStrictEqual(forcedGuide.map((entry) => entry.label), labels);
    strictEqual(new Set(forced.map((item) => item.label)).size, labels.length);
    for (const entry of forcedGuide) {
      const matching = forced.filter((item) => item.label === `${entry.label}：`);
      strictEqual(matching.length, 1);
    }
    strictEqual(await limits.locator("li").count(), 3);
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
