import assert from "node:assert/strict";
import test from "node:test";
import { createExcerpt } from "../src/core/excerpt.ts";

test("見出し・強調・リスト・引用の記号を除く", () => {
  assert.equal(createExcerpt("# 見出し\n\n**太字**と*斜体*と~~取消~~"), "見出し 太字と斜体と取消");
  assert.equal(createExcerpt("- 一つ目\n- 二つ目\n\n1. 三つ目"), "一つ目 二つ目 三つ目");
  assert.equal(createExcerpt("> 引用です\n\n本文"), "引用です 本文");
});
test("コード・リンク・画像・エスケープ", () => {
  assert.equal(createExcerpt("`code`を使う"), "codeを使う");
  assert.equal(createExcerpt("```js\nconst a = 1;\n```\n後ろ"), "const a = 1; 後ろ");
  assert.equal(createExcerpt("[表示](https://example.com)と![代替](a.png)"), "表示と代替");
  assert.equal(createExcerpt("\\*そのまま\\*"), "*そのまま*");
});
test("HTML はタグを除き、文字参照を直す", () => {
  assert.equal(createExcerpt("<div>中身</div>"), "中身");
  assert.equal(createExcerpt("<script>alert(1)</script>安全"), "安全");
  assert.equal(createExcerpt("<style>.a{}</style>text"), "text");
  assert.equal(createExcerpt("A &amp; B &#12354;"), "A & B あ");
});
test("表の文字を使う", () => {
  assert.equal(createExcerpt("| 列1 | 列2 |\n| --- | --- |\n| あ | い |"), "列1 列2 あ い");
});
test("空・空白だけ・改行は空白1つ", () => {
  assert.equal(createExcerpt(""), "");
  assert.equal(createExcerpt("  \n\t \n"), "");
  assert.equal(createExcerpt("一行目\n二行目\n\n\n三行目"), "一行目 二行目 三行目");
});
test("140書記素ちょうどは切らず、141で切って…を付ける", () => {
  assert.equal(createExcerpt("あ".repeat(140)), "あ".repeat(140));
  assert.equal(createExcerpt("あ".repeat(141)), "あ".repeat(140) + "…");
});
test("書記素の途中で切らない", () => {
  const family = "👨‍👩‍👧";
  assert.equal(createExcerpt("あ".repeat(139) + family + "い"), "あ".repeat(139) + family + "…");
  assert.equal(createExcerpt("あ".repeat(140) + family), "あ".repeat(140) + "…");
  assert.equal(createExcerpt("😀".repeat(141)), "😀".repeat(140) + "…");
});
test("truncatedSource は短くても…を付ける。空には付けない", () => {
  assert.equal(createExcerpt("短い", { truncatedSource: true }), "短い…");
  assert.equal(createExcerpt("", { truncatedSource: true }), "");
  assert.equal(createExcerpt("あ".repeat(141), { truncatedSource: true }), "あ".repeat(140) + "…");
});
test("limit を指定できる", () => { assert.equal(createExcerpt("abcdef", { limit: 3 }), "abc…"); });

test("入れ子のリストでも項目の文字がくっつかない", () => {
  assert.equal(createExcerpt("- a\n- b\n  - c\n    - d"), "a b c d");
  assert.equal(createExcerpt("1. one\n2. two\n   1. nested"), "one two nested");
  assert.equal(createExcerpt("- apples\n  - green\n  - red\n- pears"), "apples green red pears");
  assert.equal(createExcerpt("- 項目\n  - 入れ子"), "項目 入れ子");
  assert.equal(createExcerpt("- a\n- b\n- c"), "a b c");
});
test("ブロック系の HTML タグは空白になり、インライン要素は文字をつなげる", () => {
  assert.equal(createExcerpt("<div>a</div><div>b</div>"), "a b");
  assert.equal(createExcerpt("<p>a</p><p>b</p>"), "a b");
  assert.equal(createExcerpt("a<br>b"), "a b");
  assert.equal(createExcerpt("<details><summary>S</summary>inner</details>"), "S inner");
  assert.equal(createExcerpt("<table><tr><td>a</td><td>b</td></tr></table>"), "a b");
  assert.equal(createExcerpt("<span>a</span><b>b</b>"), "ab");
});
test("属性に > や引用符があってもタグの一部が残らない", () => {
  assert.equal(createExcerpt('<a href="x>y">z</a>'), "z");
  assert.equal(createExcerpt('<img alt="a > b" src=x>after'), "after");
});
test("主な名前つき文字参照を直す。未知の参照はそのまま", () => {
  assert.equal(createExcerpt("&copy; &hellip; &mdash; &yen;"), "© … — ¥");
  assert.equal(createExcerpt("&unknownentity;"), "&unknownentity;");
});
test("深く入れ子にした引用でも例外にならない", () => {
  assert.doesNotThrow(() => createExcerpt("> ".repeat(5000) + "本文"));
  assert.doesNotThrow(() => createExcerpt(">".repeat(20000)));
});
