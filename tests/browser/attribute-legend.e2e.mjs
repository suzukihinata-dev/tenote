import { test } from "node:test";
import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { loadAppStyles, looks, readLegend, readRanges } from "./attribute-helpers.mjs";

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
    await loadAppStyles(page);
    const mount = (text, spans) => page.evaluate(async ({ text, spans }) => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      window.adapter?.destroy();
      const doc = { id: "legend", title: "", text, spans, updatedAt: "2026-01-01T00:00:00.000Z" };
      document.body.replaceChildren(document.createElement("main"));
      window.adapter = mountEditorSessionPrototype(document.querySelector("main"), { document: doc, isDirty: false, saveStatus: "idle" }, () => {}, () => {});
    }, { text, spans });
    const toggle = page.locator('[data-attribute-toggle="editor"]');
    const limits = toggle.locator("[data-attribute-limits]");
    const legendLine = toggle.locator("[data-attribute-legend-line]");

    // まだ入力していない記事でも、本文欄の右上の「詳しく」で表示の限界と凡例を読める。
    await mount("", []);
    strictEqual(await page.getByRole("switch", { name: "入力の色" }).getAttribute("aria-checked"), "true");
    strictEqual(await legendLine.isVisible(), true);
    deepStrictEqual(await readRanges(page), []);
    strictEqual(await limits.isVisible(), true);
    deepStrictEqual(await limits.locator("li").allTextContents(), [
      "表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。",
      "人が書いたか、AI が生成したかを判定するものではありません。",
      "以前に保存した日本語変換の色は、当時の計算方法による場合があります。",
    ]);
    const guide = await readLegend(page);
    deepStrictEqual(guide.map(group => group.sample), ["速い", "普通", "遅い", "貼り付け", "色なし"]);
    // 入力元（直接入力か日本語変換か）の違いは、見た目の区分の中で文字で示す。
    deepStrictEqual(guide.flatMap(group => group.labels).sort(), [...labels].sort());
    const descriptions = guide.flatMap(group => group.descriptions);
    for (const description of descriptions) {
      strictEqual(description.endsWith("。"), true);
      strictEqual(description.startsWith("："), true);
    }
    strictEqual(new Set(descriptions).size, labels.length);
    // 暫定案の境界値と、速度を測れない代表的な操作を説明で示す。
    const text = descriptions.join("\n");
    for (const expected of ["200 ms 未満", "200 ms 以上 500 ms 未満", "500 ms 以上 5000 ms 未満", "記事の最初の文字", "5000 ms 以上あけて入力した文字",
      "貼り付け・日本語変換・削除・元に戻すなどの操作の直後", "貼り付けは速度を測らない", "入力元や速度を推測しない"]) {
      strictEqual(text.includes(expected), true, expected);
    }
    // 範囲の一覧は本文欄より前（右上の「詳しく」の中）にだけあり、本文の下には出さない。
    strictEqual(await page.locator("[data-attribute-ranges]").count(), 1);
    strictEqual(await page.locator("[data-attribute-ranges]").evaluate(list =>
      Boolean(list.compareDocumentPosition(document.querySelector("textarea")) & Node.DOCUMENT_POSITION_FOLLOWING)), true);

    // 十の区分すべてを含む記事で、凡例と範囲の表示が対応する。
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
    const normal = await readRanges(page);
    deepStrictEqual(normal.map((item) => item.label.slice(0, -1)), labels);
    const legend = await readLegend(page);
    for (const item of normal) {
      const group = legend.find(entry => entry.labels.includes(item.label.slice(0, -1)));
      strictEqual(group.look, item.color, item.label);
    }
    // 速度ごとに異なる文字色で、直接入力と日本語変換は同じ速度なら同じ見た目。
    deepStrictEqual(normal.map(item => item.color), [
      looks.fast, looks.medium, looks.slow, looks.none, looks.fast, looks.medium, looks.slow, looks.none, looks.pasted, looks.none,
    ]);
    strictEqual(new Set(normal.slice(0, 3).map((item) => item.color)).size, 3);
    // 不明の三区分は色を付けず（本文の色）、文字だけで区別する。貼り付けはハイライトで不明と見分けられる。
    strictEqual(new Set([normal[3], normal[7], normal[9]].map((item) => item.color)).size, 1);
    notStrictEqual(normal[8].color, normal[9].color);
    // 色付きのときだけ、本文欄の近くに1行の凡例を出す。見本は本文と同じ見た目。
    deepStrictEqual(await legendLine.locator(".attr").evaluateAll(items => items.map(item => item.textContent)), ["速い", "普通", "遅い", "貼り付け"]);
    await legendLine.getByText("色なし＝測定できなかった文字").waitFor();
    await legendLine.getByText("色は入力の様子を示すもので、執筆者や AI 不使用の証明ではありません。", { exact: true }).waitFor();

    // 色を識別できない環境（強制された配色）ではすべての文字が同じ色になっても、前の文字で区分を確認でき、貼り付けは下線で見分けられる。
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await toggle.locator("[data-attribute-ranges] > li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, color: getComputedStyle(item.lastElementChild).color,
      underline: getComputedStyle(item.lastElementChild).textDecorationLine,
    })));
    const forcedSamples = await toggle.locator("[data-attribute-legend] > ul > li > .attr").evaluateAll(items => items.map(item => getComputedStyle(item).color));
    strictEqual(new Set([...forced.map(item => item.color), ...forcedSamples]).size, 1);
    deepStrictEqual(forced.map((item) => item.label), normal.map((item) => item.label));
    strictEqual(new Set(forced.map((item) => item.label)).size, labels.length);
    deepStrictEqual(forced.filter(item => item.underline === "underline").map(item => item.label), ["貼り付け・速度：不明："]);
    strictEqual(await limits.locator("li").count(), 3);
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
