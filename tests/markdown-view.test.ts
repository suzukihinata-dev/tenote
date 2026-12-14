import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { Window } from "happy-dom";
import type { TextSpan } from "../src/contracts/document.ts";
import { renderMarkdown } from "../src/ui/publications/markdown-view.ts";
import { composeDocument } from "./browser/fake-http-api.ts";

const fast = "日本語変換・速度：速い";
const medium = "直接入力・速度：普通";
const slow = "日本語変換・速度：遅い";
const pasted = "貼り付け・速度：不明";
const unknown = "入力元不明・速度：不明";

async function withWindow(run: (doc: Document) => void): Promise<void> {
  const win = new Window({ url: "https://tenote.test/" });
  try { run(win.document as unknown as Document); }
  finally { await win.happyDOM.close(); }
}

/** 区分の span を、描画した順に「文字・区分名・見た目のクラス」で読む。 */
const ranges = (root: Element, selector = "[data-attr-label]"): Array<[string, string, string]> =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).map(span => [span.textContent ?? "", span.dataset.attrLabel ?? "", span.className]);

/** 区分の span を取り除いた要素の並び。色付きと単色、spans の有無で、Markdown の構造が同じことを確かめる。 */
const structure = (root: Element): string[] =>
  Array.from(root.querySelectorAll("*")).filter(element => !element.matches("[data-attr-label]")).map(element => element.tagName);

test("見出し、リンク、リストを作り、生 HTML と危険な URL を実行しない", async () => {
  await withWindow(doc => {
    const node = renderMarkdown(doc, '# 見出し\n\n[安全](https://example.com) [危険](javascript:alert(1))\n\n- 一つ\n- 二つ\n\n<script>alert(1)</script>');
    // 記事のタイトル（h2）の下なので、# の見出しは h3 になる。
    strictEqual(node.querySelector("h3")?.textContent, "見出し");
    strictEqual(node.querySelector("h2"), null);
    strictEqual(node.querySelector("a")?.getAttribute("href"), "https://example.com/");
    strictEqual(node.querySelectorAll("a").length, 1);
    strictEqual(node.querySelectorAll("li").length, 2);
    strictEqual(node.querySelector("script"), null);
    strictEqual(node.textContent?.includes("<script>"), true);
    // spans を渡さないときは、区分の span を作らない。
    strictEqual(node.querySelectorAll(".attr").length, 0);
  });
});

test("数値文字参照と「&」が同じ文にあっても、「&」を「&amp;」と表示しない", async () => {
  await withWindow(doc => {
    // marked は数値文字参照を文字に直すとき、ほかの「&」を HTML 用に「&amp;」へ置き換える。文字は textContent で入れるので戻す。
    strictEqual(renderMarkdown(doc, "塩&胡椒 &#x3042;").textContent, "塩&胡椒 あ");
    strictEqual(renderMarkdown(doc, "A & B &#65;").textContent, "A & B A");
    strictEqual(renderMarkdown(doc, "&#38;").textContent, "&");
    // 0 や範囲外の参照は、marked と同じく置換文字にする。数値文字参照のない文は今までどおり本文のまま表示する。
    strictEqual(renderMarkdown(doc, "&#0;").textContent, "�");
    strictEqual(renderMarkdown(doc, "塩&胡椒 &amp;").textContent, "塩&胡椒 &amp;");
    // 入力属性を渡しても同じ文字で描き、「&」は本文の「&」の区分になる。
    const node = renderMarkdown(doc, "塩&胡椒 &#x3042;", { spans: [{ start: 0, end: 1, kind: "ime", speed: "fast" }, { start: 1, end: 2, kind: "pasted", speed: "unknown" }] });
    strictEqual(node.textContent, "塩&胡椒 あ");
    deepStrictEqual(ranges(node).slice(0, 2), [["塩", fast, "attr attr--fast"], ["&", pasted, "attr attr--pasted"]]);
  });
});

test("段落の中の改行を空白にせず br で描く", async () => {
  await withWindow(doc => {
    const node = renderMarkdown(doc, "おはようございます。\n朝ですね\n\n次の段落");
    const paragraph = node.querySelector("p")!;
    strictEqual(paragraph.querySelectorAll("br").length, 1);
    strictEqual(paragraph.textContent, "おはようございます。朝ですね");
    strictEqual(node.querySelectorAll("p").length, 2);
  });
});

test("入力属性を渡すと、Markdown の描画を保ったまま、表示する文字を本文の同じ文字の区分で包む", async () => {
  const { text, spans } = composeDocument([
    ["# ", "typed", "fast"], ["見出し", "ime", "fast"], ["\n\n", null],
    ["- ", "typed", "medium"], ["一つ目", "typed", "medium"], ["\n- ", "typed", "medium"], ["二つ目", "ime", "slow"], ["\n\n", null],
    ["> 引用した文", "pasted"], ["\n\n", null],
    ["前 ", "ime", "fast"], ["**", "typed", "medium"], ["強調", "ime", "slow"], ["**", "typed", "medium"], [" と `", "ime", "fast"], ["コード", "pasted"], ["`", "ime", "fast"],
  ]);
  await withWindow(doc => {
    const node = renderMarkdown(doc, text, { spans });
    // Markdown の構造は spans を渡さないときと同じ。
    deepStrictEqual(structure(node), structure(renderMarkdown(doc, text)));
    strictEqual(node.textContent, renderMarkdown(doc, text).textContent);
    deepStrictEqual(ranges(node.querySelector("h3")!), [["見出し", fast, "attr attr--fast"]]);
    deepStrictEqual(Array.from(node.querySelectorAll("li")).map(item => ranges(item)), [
      [["一つ目", medium, "attr attr--medium"]],
      [["二つ目", slow, "attr attr--slow"]],
    ]);
    deepStrictEqual(ranges(node.querySelector("blockquote")!), [["引用した文", pasted, "attr attr--pasted"]]);
    deepStrictEqual(ranges(node.querySelector("blockquote + p")!), [
      ["前 ", fast, "attr attr--fast"], ["強調", slow, "attr attr--slow"], [" と ", fast, "attr attr--fast"], ["コード", pasted, "attr attr--pasted"],
    ]);
    strictEqual(node.querySelector("strong")?.textContent, "強調");
    strictEqual(node.querySelector("code")?.textContent, "コード");
    // 表示する文字は、すべて区分の span の中にある。
    strictEqual(ranges(node).map(([value]) => value).join(""), node.textContent);
  });
});

test("コードブロック・リンク・エスケープ・表でも、記号を除いた文字に本文の区分を付ける", async () => {
  const { text, spans } = composeDocument([
    ["```js\n", "typed", "fast"], ["const a = 1;", "pasted"], ["\n```", "typed", "fast"], ["\n\n", null],
    ["[", "typed", "fast"], ["リンク", "ime", "medium"], ["](https://example.com) ", "typed", "fast"], ["\\*", "ime", "slow"], ["\n\n", null],
    ["| 列 |\n| --- |\n| ", "typed", "fast"], ["値", "pasted"], [" |", "typed", "fast"],
  ]);
  await withWindow(doc => {
    const node = renderMarkdown(doc, text, { spans });
    deepStrictEqual(ranges(node.querySelector("pre")!), [["const a = 1;", pasted, "attr attr--pasted"]]);
    deepStrictEqual(ranges(node.querySelector("a")!), [["リンク", "日本語変換・速度：普通", "attr attr--medium"]]);
    deepStrictEqual(ranges(node.querySelector("td")!), [["値", pasted, "attr attr--pasted"]]);
    deepStrictEqual(ranges(node.querySelector("th")!), [["列", "直接入力・速度：速い", "attr attr--fast"]]);
    ok(ranges(node).some(([value, label]) => value === "*" && label === slow), "エスケープした記号は本文の \\* の区分");
  });
});

test("属性の境界が書記素の途中にある文字は、推測せず不明として包み、絵文字を分割しない", async () => {
  // 😀（2単位）の途中で区分が変わる。👩‍💻 は同じ区分の中にある。か゛ は結合文字の前後で区分が変わる。
  const text = "A😀B👩‍💻が";
  const spans: TextSpan[] = [
    { start: 0, end: 2, kind: "typed", speed: "fast" },
    { start: 2, end: 4, kind: "pasted", speed: "unknown" },
    { start: 4, end: 9, kind: "ime", speed: "slow" },
    { start: 9, end: 10, kind: "ime", speed: "fast" },
  ];
  await withWindow(doc => {
    const node = renderMarkdown(doc, text, { spans });
    deepStrictEqual(ranges(node), [
      ["A", "直接入力・速度：速い", "attr attr--fast"],
      ["😀", unknown, "attr attr--none"],
      ["B", pasted, "attr attr--pasted"],
      ["👩‍💻", slow, "attr attr--slow"],
      ["が", unknown, "attr attr--none"],
    ]);
  });
});

test("本文にない表示文字や壊れた入力属性でも例外を出さず、不明として描く", async () => {
  await withWindow(doc => {
    // 数値文字参照が表す文字は本文の1文字に当たらないので不明にし、後ろにある同じ文字の区分で描かない。
    const reference = renderMarkdown(doc, "&#x3042;ああ", { spans: [
      { start: 0, end: 8, kind: "ime", speed: "slow" }, { start: 8, end: 9, kind: "pasted", speed: "unknown" },
      { start: 9, end: 10, kind: "ime", speed: "fast" },
    ] });
    deepStrictEqual(ranges(reference), [["あ", unknown, "attr attr--none"], ["あ", pasted, "attr attr--pasted"], ["あ", fast, "attr attr--fast"]]);
    // インラインコードの中の改行は空白で表示される。空白は元の改行の区分にし、後ろにある本物の空白や文字の区分にしない。
    const code = renderMarkdown(doc, "`前\nう `", { spans: [
      { start: 0, end: 2, kind: "typed", speed: "medium" }, { start: 2, end: 3, kind: "ime", speed: "slow" },
      { start: 3, end: 4, kind: "pasted", speed: "unknown" }, { start: 4, end: 6, kind: "typed", speed: "medium" },
    ] });
    deepStrictEqual(ranges(code), [["前", medium, "attr attr--medium"], [" ", slow, "attr attr--slow"], ["う", pasted, "attr attr--pasted"], [" ", medium, "attr attr--medium"]]);
    // 範囲が重なる・本文の外にはみ出す入力属性は、推測せず全体を不明にする。
    const broken = renderMarkdown(doc, "**本文**", { spans: [{ start: 0, end: 4, kind: "typed", speed: "fast" }, { start: 2, end: 9, kind: "pasted", speed: "unknown" }] });
    deepStrictEqual(ranges(broken), [["本文", unknown, "attr attr--none"]]);
    // 属性のない本文も、すべての文字を不明として包む。
    deepStrictEqual(ranges(renderMarkdown(doc, "属性なし", { spans: [] })), [["属性なし", unknown, "attr attr--none"]]);
    // 生の HTML は、spans を渡しても要素にしない。
    const html = renderMarkdown(doc, "<img src=x onerror=alert(1)>", { spans: [] });
    strictEqual(html.querySelector("img"), null);
    strictEqual(html.textContent, "<img src=x onerror=alert(1)>");
  });
});
