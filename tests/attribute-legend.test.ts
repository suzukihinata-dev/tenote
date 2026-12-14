import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Window } from "happy-dom";
import { createAttributeDetails, createAttributeRangeList } from "../src/ui/editor/attribute-view.ts";
import { createAttributeLegend, createAttributeLegendLine, createAttributeLimits } from "../src/ui/editor/attribute-legend.ts";
import {
  ATTRIBUTE_COLOR_NOTE, ATTRIBUTE_NONE_NOTE, ATTRIBUTE_TEXT_COLOR, attributeCategories, attributeLimits, attributeTones,
  findAttributeCategory, findAttributeTone,
} from "../src/ui/editor/attribute-style.ts";
import type { SpeedBand, TenoteDocument } from "../src/contracts/document.ts";

const base: TenoteDocument = { id: "1", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
const css = readFileSync(new URL("../src/styles/global.css", import.meta.url), "utf8");

async function withDocument(run: (dom: Document) => void): Promise<void> {
  const window = new Window();
  try { run(window.document as unknown as Document); }
  finally { await window.happyDOM.close(); }
}

const texts = (root: Element, selector: string): string[] =>
  Array.from(root.querySelectorAll(selector)).map((item) => item.textContent ?? "");

/** 十の区分すべてを1文字ずつ含む記事。 */
const allCategories: TenoteDocument = { ...base, text: "あいうえおかきくけこ", spans: [
  { start: 0, end: 1, kind: "typed", speed: "fast" },
  { start: 1, end: 2, kind: "typed", speed: "medium" },
  { start: 2, end: 3, kind: "typed", speed: "slow" },
  { start: 3, end: 4, kind: "typed", speed: "unknown" },
  { start: 4, end: 5, kind: "ime", speed: "fast" },
  { start: 5, end: 6, kind: "ime", speed: "medium" },
  { start: 6, end: 7, kind: "ime", speed: "slow" },
  { start: 7, end: 8, kind: "ime", speed: "unknown" },
  { start: 8, end: 9, kind: "pasted", speed: "unknown" },
] };

test("区分ごとに一意な文字があり、速度は文字色・貼り付けはハイライト・不明は色なしの見た目に分かれる", () => {
  assert.deepEqual(attributeCategories.map((item) => item.category), [
    "typed-fast", "typed-medium", "typed-slow", "typed-unknown",
    "ime-fast", "ime-medium", "ime-slow", "ime-unknown", "pasted", "source-unknown",
  ]);
  assert.equal(new Set(attributeCategories.map((item) => item.label)).size, attributeCategories.length);
  for (const item of attributeCategories) assert.match(item.label, /^(直接入力|日本語変換|貼り付け|入力元不明)・速度：(速い|普通|遅い|不明)$/);
  // 入力元（直接入力か日本語変換か）は色では区別せず、速度だけで見た目が決まる。
  assert.deepEqual(attributeCategories.map((item) => item.tone), [
    "fast", "medium", "slow", "none", "fast", "medium", "slow", "none", "pasted", "none",
  ]);
  assert.deepEqual(attributeTones.map((item) => [item.tone, item.label]), [
    ["fast", "速い"], ["medium", "普通"], ["slow", "遅い"], ["pasted", "貼り付け"], ["none", "色なし"],
  ]);
  // 速い・普通・遅いは互いに異なる文字色で、背景は付けない。
  const speeds = attributeTones.slice(0, 3);
  assert.equal(new Set(speeds.map((item) => item.color)).size, 3);
  assert.ok(speeds.every((item) => item.color && item.background === null && item.underline === null));
  // 貼り付けは本文の色の文字に、背景のハイライトと下線を付ける。
  assert.deepEqual(findAttributeTone("pasted"), { tone: "pasted", label: "貼り付け", color: ATTRIBUTE_TEXT_COLOR, background: "#fde68a", underline: "#b45309" });
  // 不明は色を付けない。
  assert.deepEqual(findAttributeTone("none"), { tone: "none", label: "色なし", color: null, background: null, underline: null });
  assert.ok(attributeLimits.every((sentence) => /。$/.test(sentence) && !/\s{2,}/.test(sentence)));
});

/** CSS の変数の値を読む。 */
function cssVariable(name: string): string | null {
  return css.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`))?.[1].toLowerCase() ?? null;
}

test("CSS の配色は区分の定義と同じ値で、色は「色付き」のときだけ付く", () => {
  assert.equal(cssVariable("--attr-fast"), findAttributeTone("fast").color);
  assert.equal(cssVariable("--attr-medium"), findAttributeTone("medium").color);
  assert.equal(cssVariable("--attr-slow"), findAttributeTone("slow").color);
  assert.equal(cssVariable("--attr-pasted"), findAttributeTone("pasted").color);
  assert.equal(cssVariable("--attr-pasted-background"), findAttributeTone("pasted").background);
  assert.equal(cssVariable("--attr-pasted-underline"), findAttributeTone("pasted").underline);
  // 本文の文字色（:root の color）と、貼り付け・色なしに使う本文の色が同じ。
  assert.match(css, new RegExp(`:root \\{[^}]*\\bcolor: ${ATTRIBUTE_TEXT_COLOR};`));
  for (const tone of ["fast", "medium", "slow", "pasted"]) {
    assert.match(css, new RegExp(`\\[data-attribute-colors="on"\\] \\.attr--${tone} \\{`), tone);
  }
  // 色なしと単色にはクラスの規則を作らない（本文の色のまま）。
  assert.doesNotMatch(css, /\.attr--none\s*\{/);
  assert.doesNotMatch(css, /\[data-attribute-colors="off"\][^{]*\.attr--/);
  // 文字の大きさや余白を変える指定はしない（色の層と本文欄の文字位置、見出しやリストの位置を変えないため）。
  const pastedRule = css.match(/\[data-attribute-colors="on"\] \.attr--pasted \{([^}]*)\}/)?.[1] ?? "";
  assert.ok(pastedRule.includes("var(--attr-pasted-background)"));
  assert.doesNotMatch(pastedRule, /padding|margin|font|border|letter-spacing|line-height/);
});

/** WCAG の相対輝度とコントラスト比。 */
function contrast(foreground: string, background: string): number {
  const luminance = (color: string): number => {
    const [red, green, blue] = [1, 3, 5].map((index) => {
      const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

test("区分の文字は、本文を表示する背景に対してコントラスト比 4.5:1 以上を保つ", () => {
  // 記事・共有ページの枠 #fffefa、画面の背景 #f4f3ed、エディターの背景 #f9faf6、Markdown のコードの背景 #edf2ec。
  // 2026-12-14 時点の計算値：速い 5.91〜6.64、普通 6.29〜7.07、遅い 6.25〜7.03、色なし（本文の色）10.93〜12.28。
  const backgrounds = ["#fffefa", "#f4f3ed", "#f9faf6", "#edf2ec"];
  for (const tone of attributeTones) {
    const color = tone.color ?? ATTRIBUTE_TEXT_COLOR;
    // 背景のハイライトを持つ区分は、ハイライトの上の文字で測る。貼り付けの計算値は 9.95。
    for (const background of tone.background ? [tone.background] : backgrounds) {
      const ratio = contrast(color, background);
      assert.ok(ratio >= 4.5, `${tone.label}（${color} / ${background}）: ${ratio.toFixed(2)}`);
    }
  }
  // 貼り付けの下線は、ハイライトの上でも図形のコントラスト比 3:1 以上で見える。計算値は 4.03。
  assert.ok(contrast(findAttributeTone("pasted").underline!, findAttributeTone("pasted").background!) >= 3);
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
  // 保存先から想定外の速度が届いても例外にせず、速度不明にする。
  assert.deepEqual(findAttributeCategory("typed", "rapid" as SpeedBand), attributeCategories[3]);
  assert.deepEqual(findAttributeCategory("ime", "rapid" as SpeedBand), attributeCategories[7]);
});

test("「詳しく」は限界の説明・見た目ごとの凡例・範囲ごとの表示の順で、範囲と凡例が同じ文字と見た目を使う", async () => {
  await withDocument((dom) => {
    const view = createAttributeDetails(dom, allCategories);
    // 範囲の一覧は長くなるので最後に置き、限界と凡例を先に読めるようにする。
    assert.deepEqual(texts(view, "h3"), ["表示の限界", "凡例", "範囲ごとの表示"]);
    assert.deepEqual(texts(view, "[data-attribute-limits] li"), [...attributeLimits]);
    const ranges = Array.from(view.querySelectorAll("[data-attribute-ranges] > li"));
    assert.deepEqual(ranges.map((item) => item.firstElementChild?.textContent), [
      "直接入力・速度：速い：", "直接入力・速度：普通：", "直接入力・速度：遅い：", "直接入力・速度：不明：",
      "日本語変換・速度：速い：", "日本語変換・速度：普通：", "日本語変換・速度：遅い：", "日本語変換・速度：不明：",
      "貼り付け・速度：不明：", "入力元不明・速度：不明：",
    ]);
    // 範囲の本文は、その区分の見た目のクラスで描く。
    assert.deepEqual(ranges.map((item) => item.lastElementChild?.className), attributeCategories.map((item) => `attr attr--${item.tone}`));
    assert.deepEqual(ranges.map((item) => item.lastElementChild?.textContent), Array.from(allCategories.text));
    // 凡例は見た目の区分ごとに見本を示し、その中に入力元ごとの区分の文字と意味を並べる。
    const legend = view.querySelector("[data-attribute-legend]")!;
    assert.equal(legend.getAttribute("data-attribute-colors"), "on");
    const tones = Array.from(legend.querySelectorAll(":scope > ul > li"));
    assert.deepEqual(tones.map((item) => item.getAttribute("data-attribute-tone")), ["fast", "medium", "slow", "pasted", "none"]);
    assert.deepEqual(tones.map((item) => [item.firstElementChild?.className, item.firstElementChild?.textContent]), attributeTones.map((tone) => [`attr attr--${tone.tone}`, tone.label]));
    const entries = tones.map((item) => Array.from(item.querySelectorAll("li")).map((entry) => entry.firstElementChild?.textContent));
    assert.deepEqual(entries, [
      ["直接入力・速度：速い", "日本語変換・速度：速い"],
      ["直接入力・速度：普通", "日本語変換・速度：普通"],
      ["直接入力・速度：遅い", "日本語変換・速度：遅い"],
      ["貼り付け・速度：不明"],
      ["直接入力・速度：不明", "日本語変換・速度：不明", "入力元不明・速度：不明"],
    ]);
    // すべての区分の意味を、範囲の前の文字と同じ文字で一度ずつ示す。
    const descriptions = Array.from(legend.querySelectorAll(":scope > ul > li > ul > li"));
    assert.deepEqual(descriptions.map((entry) => entry.firstElementChild?.textContent).sort(), attributeCategories.map((item) => item.label).sort());
    for (const entry of descriptions) {
      const definition = attributeCategories.find((item) => item.label === entry.firstElementChild?.textContent)!;
      assert.equal(entry.lastElementChild?.textContent, `：${definition.description}。`);
    }
    assert.match(texts(view, "[data-attribute-legend] p")[0], /色で見分けにくい場合も、範囲ごとの表示の前にある文字で区分を確認できます/);
    assert.deepEqual(texts(createAttributeLegend(dom), "li"), texts(view, "[data-attribute-legend] li"));
    assert.deepEqual(texts(createAttributeLimits(dom), "li"), [...attributeLimits]);
  });
});

test("未入力の記事でも限界の説明と凡例を示し、範囲の見出しは出さない", async () => {
  await withDocument((dom) => {
    for (const view of [createAttributeDetails(dom, base), createAttributeDetails(dom, null)]) {
      assert.deepEqual(texts(view, "h3"), ["表示の限界", "凡例"]);
      assert.deepEqual(texts(view, "[data-attribute-ranges] > li"), []);
      assert.deepEqual(texts(view, "[data-attribute-limits] li"), [...attributeLimits]);
      assert.equal(texts(view, "[data-attribute-legend] > ul > li").length, attributeTones.length);
    }
  });
});

test("範囲の一覧は壊れた入力属性でも例外を出さず、本文全体を入力元不明として示す", async () => {
  await withDocument((dom) => {
    const list = createAttributeRangeList(dom, { text: "本文", spans: [{ start: 0, end: 5, kind: "typed", speed: "fast" }] });
    assert.deepEqual(Array.from(list.children).map((item) => [item.firstElementChild?.textContent, item.lastElementChild?.textContent]),
      [["入力元不明・速度：不明：", "本文"]]);
    // 生の HTML は文字列として示す。
    const html = createAttributeRangeList(dom, { text: "<img src=x>", spans: [] });
    assert.equal(html.querySelector("img"), null);
    assert.equal(html.textContent, "入力元不明・速度：不明：<img src=x>");
  });
});

test("1行の凡例は、速い・普通・遅い・貼り付けを本文と同じ見た目で示し、色なしの意味と証明ではない旨を添える", async () => {
  await withDocument((dom) => {
    const line = createAttributeLegendLine(dom);
    assert.equal(line.getAttribute("data-attribute-colors"), "on");
    assert.deepEqual(Array.from(line.querySelectorAll(".attr")).map((sample) => [sample.className, sample.textContent]), [
      ["attr attr--fast", "速い"], ["attr attr--medium", "普通"], ["attr attr--slow", "遅い"], ["attr attr--pasted", "貼り付け"],
    ]);
    assert.equal(line.textContent, `速い・普通・遅い・貼り付け・${ATTRIBUTE_NONE_NOTE}${ATTRIBUTE_COLOR_NOTE}`);
    assert.equal(ATTRIBUTE_NONE_NOTE, "色なし＝測定できなかった文字");
    assert.equal(ATTRIBUTE_COLOR_NOTE, "色は入力の様子を示すもので、執筆者や AI 不使用の証明ではありません。");
  });
});
