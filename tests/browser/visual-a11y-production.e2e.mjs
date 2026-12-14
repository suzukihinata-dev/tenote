import { test } from "node:test";
import { ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";

// 入力欄の枠・本文の見出しの段階・ランドマーク・本文欄の余白（R1-069）。本番と同じ設定で、通信は模擬 API。

/** 計算済みの色（rgb(...)）と、祖先をたどった不透明な背景色のコントラスト比。 */
const borderContrast = locator => locator.evaluate(element => {
  const rgb = value => (value.match(/[\d.]+/g) ?? []).slice(0, 4).map(Number);
  const luminance = ([r, g, b]) => {
    const linear = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  let node = element.parentElement, background = [255, 255, 255];
  while (node) {
    const color = rgb(getComputedStyle(node).backgroundColor);
    if (color.length === 3 || color[3] > 0) { background = color; break; }
    node = node.parentElement;
  }
  const border = luminance(rgb(getComputedStyle(element).borderTopColor));
  const back = luminance(background);
  return (Math.max(border, back) + 0.05) / (Math.min(border, back) + 0.05);
});

test("入力欄・テキストエリア・選択欄の枠は、背景に対して 3:1 以上", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "朝の散歩", exact: true }).click();
    const fields = [
      page.getByRole("searchbox", { name: "記事検索" }),
      page.getByRole("textbox", { name: "タイトル" }),
      page.getByRole("textbox", { name: "本文" }),
    ];
    for (const field of fields) {
      const ratio = await borderContrast(field);
      ok(ratio >= 3, `枠のコントラストが ${ratio.toFixed(2)}:1`);
    }
    await page.getByRole("button", { name: "記事一覧へ戻る" }).click();
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    const ratio = await borderContrast(page.getByRole("dialog").getByRole("combobox", { name: "共有する内容" }));
    ok(ratio >= 3, `選択欄の枠のコントラストが ${ratio.toFixed(2)}:1`);
  } finally { await close(); }
});

test("記事ページと共有ページ：本文の見出しはタイトル（h2）の下の h3 から始まる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    for (const hash of [`article=${SAMPLE.walk}`, `share=${SAMPLE.shareToken}`]) {
      await open(hash);
      await page.locator(".article-title").waitFor();
      strictEqual(await page.getByRole("heading", { level: 2, name: "朝の散歩" }).count(), 1, hash);
      strictEqual(await page.locator(".markdown-body h2").count(), 0, hash);
      ok(await page.locator(".markdown-body h3").count() >= 1, hash);
      // 見た目の大きさは以前の h2（1.3rem）と同じで、本文の文字より大きい。
      const [heading, paragraph] = await Promise.all([".markdown-body h3", ".markdown-body p"].map(selector =>
        page.locator(selector).first().evaluate(element => parseFloat(getComputedStyle(element).fontSize))));
      strictEqual(heading, 20.8, hash);
      ok(heading > paragraph, `${hash}: 見出し ${heading}px・本文 ${paragraph}px`);
    }
  } finally { await close(); }
});

test("ヘッダーは main の外にあり、banner と main のランドマークが1つずつある（本体と共有ページ）", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    for (const hash of ["feed", `share=${SAMPLE.shareToken}`]) {
      await open(hash);
      await page.locator(".app-header").waitFor();
      strictEqual(await page.getByRole("banner").count(), 1, hash);
      strictEqual(await page.getByRole("main").count(), 1, hash);
      strictEqual(await page.locator(".app-header").evaluate(element => element.closest("main") === null), true, hash);
    }
  } finally { await close(); }
});

test("本文欄に内側の余白があり、色の重ね表示の文字は本文欄の文字と同じ位置にある", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "朝の散歩", exact: true }).click();
    const body = page.getByRole("textbox", { name: "本文" });
    await body.waitFor();
    const place = await body.evaluate(textarea => {
      const layer = textarea.parentElement.querySelector("[data-attribute-color-layer]");
      const style = getComputedStyle(textarea), layerStyle = getComputedStyle(layer);
      // 色の層の最初の文字の位置と、本文欄の文字の始まり（枠＋余白の内側）を比べる。
      const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node && !node.data.trim()) node = walker.nextNode();
      const range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 1);
      const glyph = range.getBoundingClientRect(), box = textarea.getBoundingClientRect();
      return {
        padding: parseFloat(style.paddingLeft), layerPadding: parseFloat(layerStyle.paddingLeft),
        paddingTop: parseFloat(style.paddingTop), layerPaddingTop: parseFloat(layerStyle.paddingTop),
        glyphLeft: glyph.left - box.left, contentLeft: parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      };
    });
    ok(place.padding >= 8, `本文欄の左の余白が ${place.padding}px`);
    strictEqual(place.layerPadding, place.padding);
    strictEqual(place.layerPaddingTop, place.paddingTop);
    ok(Math.abs(place.glyphLeft - place.contentLeft) < 1.5, `色の層の文字が本文欄とずれている: ${JSON.stringify(place)}`);
  } finally { await close(); }
});
