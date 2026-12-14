import assert from "node:assert/strict";
import test from "node:test";
import { ARTICLE_BACKGROUNDS, ARTICLE_EMOJIS, articleEmoji } from "../src/ui/publications/article-emoji.ts";

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

test("同じ ID は同じ結果", () => { assert.deepEqual(articleEmoji("abc"), articleEmoji("abc")); });
test("候補は40〜60個で重複しない", () => {
  assert.ok(ARTICLE_EMOJIS.length >= 40 && ARTICLE_EMOJIS.length <= 60);
  assert.equal(new Set(ARTICLE_EMOJIS).size, ARTICLE_EMOJIS.length);
  assert.ok(ARTICLE_BACKGROUNDS.length >= 5 && ARTICLE_BACKGROUNDS.length <= 8);
});
test("各候補は1書記素で、避ける文字を含まない", () => {
  const banned = ["💩", "🔫", "🗡", "⚔", "🔪", "💣", "✝", "☪", "🕉", "✡", "☸", "🕎", "☯", "🖕"];
  for (const emoji of ARTICLE_EMOJIS) {
    assert.equal(Array.from(segmenter.segment(emoji)).length, 1, emoji);
    assert.ok(!/[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}‍️]/u.test(emoji), emoji);
    assert.ok(!/\p{Emoji_Modifier_Base}/u.test(emoji), `人物・手のしぐさを含む: ${emoji}`);
    assert.ok(!banned.includes(emoji), emoji);
    assert.ok(/\p{Emoji_Presentation}/u.test(emoji), `絵文字表示にならない: ${emoji}`);
  }
});
test("さまざまな ID で候補全体に散らばる", () => {
  const seen = new Set<string>(), colors = new Set<string>();
  for (let index = 0; index < 2000; index++) { const r = articleEmoji(`doc-${index}-${index * 7919}`); seen.add(r.emoji); colors.add(r.background); }
  assert.equal(seen.size, ARTICLE_EMOJIS.length);
  assert.equal(colors.size, ARTICLE_BACKGROUNDS.length);
  for (const value of seen) assert.ok(ARTICLE_EMOJIS.includes(value));
});
