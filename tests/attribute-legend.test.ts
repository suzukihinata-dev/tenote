import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createAttributeView } from "../src/ui/editor/attribute-view.ts";
import { createAttributeLegend, createAttributeLimits } from "../src/ui/editor/attribute-legend.ts";
import { attributeCategories, attributeLimits, findAttributeCategory } from "../src/ui/editor/attribute-style.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const base: TenoteDocument = { id: "1", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };

async function withDocument(run: () => void): Promise<void> {
  const window = new Window();
  const previous = globalThis.document;
  Object.defineProperty(globalThis, "document", { value: window.document, configurable: true, writable: true });
  try { run(); }
  finally {
    Object.defineProperty(globalThis, "document", { value: previous, configurable: true, writable: true });
    await window.happyDOM.close();
  }
}

const texts = (root: HTMLElement, selector: string): string[] =>
  Array.from(root.querySelectorAll(selector)).map((item) => item.textContent ?? "");

test("区分ごとに一意な文字と色が定義されている", () => {
  assert.deepEqual(attributeCategories.map((item) => item.category), [
    "typed-fast", "typed-medium", "typed-slow", "typed-unknown",
    "ime-fast", "ime-medium", "ime-slow", "ime-unknown", "pasted", "source-unknown",
  ]);
  assert.equal(new Set(attributeCategories.map((item) => item.label)).size, attributeCategories.length);
  for (const item of attributeCategories) assert.match(item.label, /^(直接入力|日本語変換|貼り付け|入力元不明)・速度：(速い|普通|遅い|不明)$/);
  // 速度を測れない4区分は同じ色で、文字で区別する。
  assert.deepEqual(
    attributeCategories.filter((item) => item.label.endsWith("不明")).map((item) => item.color),
    ["#4b5563", "#4b5563", "#4b5563", "#4b5563"],
  );
  assert.equal(new Set(attributeCategories.slice(0, 3).map((item) => item.color)).size, 3);
  assert.deepEqual(attributeCategories.slice(0, 3).map(item => item.color), attributeCategories.slice(4, 7).map(item => item.color));
  assert.ok(attributeLimits.every((sentence) => /。$/.test(sentence) && !/\s{2,}/.test(sentence)));
});

/** WCAG の相対輝度とコントラスト比。 */
function contrastOnWhite(color: string): number {
  const channels = [1, 3, 5].map((index) => {
    const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return 1.05 / (luminance + 0.05);
}

test("区分の色は画面の白地に対して十分なコントラストを保つ", () => {
  // 画面の section は白地。変更しても WCAG 2.2 の AA（4.5）を下回らないようにする。
  // 2026-12-07 時点の候補は 6.70〜7.56。
  for (const item of attributeCategories) {
    const ratio = contrastOnWhite(item.color);
    assert.ok(ratio >= 4.5, `${item.label}: ${ratio.toFixed(2)}`);
  }
});

test("定義にない属性の組合せは、速度を測れていないとして扱う", () => {
  assert.deepEqual(findAttributeCategory("typed", "fast"), attributeCategories[0]);
  assert.deepEqual(findAttributeCategory("typed", "unknown"), attributeCategories[3]);
  assert.deepEqual(findAttributeCategory("ime", "fast"), attributeCategories[4]);
  assert.deepEqual(findAttributeCategory("ime", "unknown"), attributeCategories[7]);
  assert.deepEqual(findAttributeCategory("pasted", "unknown"), attributeCategories[8]);
  assert.deepEqual(findAttributeCategory("unknown", "unknown"), attributeCategories[9]);
  // 貼り付け・入力元不明に速度が付いても速度を示さない。
  assert.deepEqual(findAttributeCategory("pasted", "fast"), attributeCategories[8]);
  assert.deepEqual(findAttributeCategory("unknown", "slow"), attributeCategories[9]);
});

test("凡例と範囲の表示が同じ文字と色を使い、限界の説明を常に示す", async () => {
  await withDocument(() => {
    const view = createAttributeView({ ...base, text: "あいうえおかきくけこ", spans: [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "typed", speed: "medium" },
      { start: 2, end: 3, kind: "typed", speed: "slow" },
      { start: 3, end: 4, kind: "typed", speed: "unknown" },
      { start: 4, end: 5, kind: "ime", speed: "fast" },
      { start: 5, end: 6, kind: "ime", speed: "medium" },
      { start: 6, end: 7, kind: "ime", speed: "slow" },
      { start: 7, end: 8, kind: "ime", speed: "unknown" },
      { start: 8, end: 9, kind: "pasted", speed: "unknown" },
    ] });
    const ranges = Array.from(view.querySelectorAll("ol > li"));
    assert.deepEqual(ranges.map((item) => item.firstElementChild?.textContent), [
      "直接入力・速度：速い：", "直接入力・速度：普通：", "直接入力・速度：遅い：", "直接入力・速度：不明：",
      "日本語変換・速度：速い：", "日本語変換・速度：普通：", "日本語変換・速度：遅い：", "日本語変換・速度：不明：",
      "貼り付け・速度：不明：", "入力元不明・速度：不明：",
    ]);
    const entries = Array.from(view.querySelectorAll("[data-attribute-legend] li"));
    assert.deepEqual(entries.map((item) => item.firstElementChild?.textContent), attributeCategories.map((item) => item.label));
    for (const [index, entry] of entries.entries()) {
      const [label, description] = Array.from(entry.children);
      const range = ranges[index].children;
      // 凡例の見本と範囲の本文が同じ色になり、意味の説明が付く。
      assert.equal((label as HTMLElement).style.color, (range[1] as HTMLElement).style.color);
      assert.equal((label as HTMLElement).style.color, attributeCategories[index].color);
      assert.equal(description.textContent, `：${attributeCategories[index].description}。`);
    }
    assert.deepEqual(texts(view, "[data-attribute-limits] li"), [...attributeLimits]);
    assert.match(texts(view, "[data-attribute-legend] p")[0], /色で見分けにくい場合も、文字で区分を確認できます/);
    // 見出しの順序：限界の説明を先にし、本文が長くても凡例の前に範囲を読める。
    assert.deepEqual(texts(view, "h2, h3"), ["入力の特徴", "表示の限界", "範囲ごとの表示", "凡例"]);
    assert.deepEqual(texts(createAttributeLegend(), "li"), texts(view, "[data-attribute-legend] li"));
    assert.deepEqual(texts(createAttributeLimits(), "li"), [...attributeLimits]);
  });
});

test("未入力の文書でも限界の説明と凡例を示し、範囲の見出しは出さない", async () => {
  await withDocument(() => {
    const view = createAttributeView(base);
    assert.deepEqual(texts(view, "h2, h3"), ["入力の特徴", "表示の限界", "凡例"]);
    assert.deepEqual(texts(view, "ol > li"), []);
    assert.deepEqual(texts(view, "[data-attribute-limits] li"), [...attributeLimits]);
    assert.equal(texts(view, "[data-attribute-legend] li").length, attributeCategories.length);
  });
});
