import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";

const hashOf = id => `#article=${encodeURIComponent(id)}`;
const cardOf = (page, title) => page.locator(".article-card").filter({ has: page.getByRole("link", { name: title, exact: true }) });
/** 要素の中心を物理的なマウスで押す。stretched link は上に重なるので、locator.click ではなく座標で押す。 */
async function clickCenter(page, locator) {
  const box = await locator.boundingBox(); ok(box);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("カードの抜粋・サムネイル・タイトルのどこを押しても記事が開く。リンクは #article=ID", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const walk = cardOf(page, "朝の散歩"); await walk.waitFor();
    strictEqual(await walk.getByRole("link", { name: "朝の散歩", exact: true }).getAttribute("href"), hashOf(SAMPLE.walk));
    await clickCenter(page, walk.locator(".article-card__excerpt"));
    await page.getByRole("heading", { name: "朝の散歩", level: 2 }).first().waitFor();
    ok(page.url().endsWith(hashOf(SAMPLE.walk)));
    await page.goBack(); await walk.waitFor();
    await clickCenter(page, walk.locator(".article-card__thumb"));
    await page.getByRole("heading", { name: "朝の散歩", level: 2 }).first().waitFor();
    ok(page.url().endsWith(hashOf(SAMPLE.walk)));
    await page.goBack(); await walk.waitFor();
    await walk.getByRole("link", { name: "朝の散歩", exact: true }).click();
    await page.getByRole("heading", { name: "朝の散歩", level: 2 }).first().waitFor();
  } finally { await close(); }
});

test("カードの中のタグを押すと、記事は開かず絞り込みだけが行われ、検索欄が空になる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.getByLabel("記事検索").fill("散歩"); await page.getByRole("button", { name: "検索" }).click();
    await page.getByRole("heading", { name: "「散歩」の検索結果" }).waitFor();
    const walk = cardOf(page, "朝の散歩"); await walk.waitFor();
    await walk.getByRole("button", { name: "#日記" }).click();
    await page.getByRole("heading", { name: "#日記 の記事" }).waitFor();
    ok(!page.url().includes("#article="));
    strictEqual(await page.getByLabel("記事検索").inputValue(), "");
    await page.waitForFunction(() => document.querySelectorAll(".article-card").length === 2);
    strictEqual(await page.locator(".article-card__tags").getByRole("button", { name: "#日記" }).first().getAttribute("aria-pressed"), "true");
    strictEqual(await page.locator(".article-card__tags").getByRole("button", { name: "#散歩" }).first().getAttribute("aria-pressed"), "false");
    const side = page.locator("[data-feed-tags]");
    strictEqual(await side.getByRole("button", { name: "#日記" }).getAttribute("aria-pressed"), "true");
    // 選択中の「✓」は見た目だけの印で、読み上げの名前には入らない（状態は aria-pressed で伝える）。
    strictEqual(await side.getByRole("button", { name: "#日記", exact: true }).count(), 1);
    strictEqual(await side.getByRole("button", { name: "#読書" }).getAttribute("aria-pressed"), "false");
    strictEqual(await side.getByRole("button", { name: "すべての記事" }).getAttribute("aria-pressed"), "false");
    // 選択中の印は色だけでなく、太さと背景も変わる。
    const looks = el => el.evaluate(node => { const s = getComputedStyle(node); return { weight: s.fontWeight, bg: s.backgroundColor }; });
    const on = await looks(side.getByRole("button", { name: "#日記" })), off = await looks(side.getByRole("button", { name: "#読書" }));
    ok(on.weight !== off.weight && on.bg !== off.bg);
    await side.getByRole("button", { name: "すべての記事" }).click();
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    strictEqual(await side.getByRole("button", { name: "すべての記事" }).getAttribute("aria-pressed"), "true");
    // 検索すると、タグの選択は外れる。
    await side.getByRole("button", { name: "#読書" }).click();
    await page.getByLabel("記事検索").fill("散歩"); await page.getByRole("button", { name: "検索" }).click();
    await page.getByRole("heading", { name: "「散歩」の検索結果" }).waitFor();
    strictEqual(await side.getByRole("button", { name: "#読書" }).getAttribute("aria-pressed"), "false");
  } finally { await close(); }
});

test("修飾キー付きでタイトルを押すと、今のページは移動せず新しいページが開く", { timeout: 60000 }, async t => {
  const { page, context, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const link = cardOf(page, "朝の散歩").getByRole("link", { name: "朝の散歩", exact: true });
    const before = page.url();
    const [opened] = await Promise.all([context.waitForEvent("page"), link.click({ modifiers: ["ControlOrMeta"] })]);
    await opened.waitForLoadState();
    ok(opened.url().endsWith(hashOf(SAMPLE.walk)));
    strictEqual(page.url(), before);
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
  } finally { await close(); }
});

test("中ボタンでタイトルを押すと、今のページは移動せず新しいページが開く", { timeout: 60000 }, async t => {
  const { page, context, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const link = cardOf(page, "朝の散歩").getByRole("link", { name: "朝の散歩", exact: true });
    const before = page.url();
    const [opened] = await Promise.all([context.waitForEvent("page"), link.click({ button: "middle" })]);
    await opened.waitForLoadState();
    ok(opened.url().endsWith(hashOf(SAMPLE.walk)));
    strictEqual(page.url(), before);
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
  } finally { await close(); }
});

test("絵文字は記事ごとに決まり、再読み込みしても変わらない。装飾なので読み上げない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.locator(".article-card").nth(3).waitFor();
    const read = () => page.locator(".article-card").evaluateAll(cards => cards.map(card => ({ title: card.querySelector("h3").textContent, emoji: card.querySelector(".article-card__thumb").textContent, bg: card.querySelector(".article-card__thumb").style.background })));
    const first = await read();
    strictEqual(first.length, 4);
    ok(new Set(first.map(item => item.emoji)).size >= 2);
    for (const item of first) ok(Array.from(item.emoji).length >= 1 && item.bg);
    await page.reload(); await page.locator(".article-card").nth(3).waitFor();
    deepStrictEqual(await read(), first);
    strictEqual(await page.locator(".article-card__thumb[aria-hidden='true']").count(), 4);
  } finally { await close(); }
});

test("キーボードのフォーカスでカード全体にリングが出る。タグではカード全体のリングを出さない。ホバーで影か枠が変わる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const walk = cardOf(page, "朝の散歩"); await walk.waitFor();
    const ring = () => walk.evaluate(node => { const s = getComputedStyle(node); return { style: s.outlineStyle, width: s.outlineWidth }; });
    strictEqual((await ring()).style, "none");
    await walk.getByRole("link", { name: "朝の散歩", exact: true }).focus();
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); // フォーカス可視（キーボード）にする
    ok(await walk.getByRole("link").evaluate(node => node.matches(":focus-visible")));
    const focused = await ring(); ok(focused.style !== "none" && parseFloat(focused.width) >= 2);
    await page.keyboard.press("Tab");
    ok(await walk.getByRole("button", { name: "#日記" }).evaluate(node => node.matches(":focus-visible")));
    strictEqual((await ring()).style, "none");
    await page.mouse.move(0, 0);
    const look = () => walk.evaluate(node => { const s = getComputedStyle(node); return `${s.boxShadow}|${s.borderColor}`; });
    const rest = await look();
    await page.mouse.move(...await walk.boundingBox().then(b => [b.x + b.width / 2, b.y + 20]));
    await page.waitForFunction(([node, before]) => { const s = getComputedStyle(node); return `${s.boxShadow}|${s.borderColor}` !== before; }, [await walk.elementHandle(), rest]);
  } finally { await close(); }
});

test("カードの中の並びは サムネイル、タイトル、抜粋、著者・日付、タグ の順", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const walk = cardOf(page, "朝の散歩"); await walk.waitFor();
    const order = await walk.evaluate(card => ["article-card__thumb", "article-card__link", "article-card__excerpt", "article-card__meta", "article-card__tags"].map(name => { const el = card.querySelector(`.${name}`); return el.getBoundingClientRect().top + (el.getBoundingClientRect().left / 1e6); }));
    deepStrictEqual([...order].sort((a, b) => a - b), order);
    const domOrder = await walk.evaluate(card => Array.from(card.querySelectorAll(".article-card__thumb, .article-card__link, .article-card__excerpt, .article-card__meta, .article-card__tags"), el => el.className));
    deepStrictEqual(domOrder, ["article-card__thumb", "article-card__link", "article-card__excerpt", "article-card__meta", "article-card__tags"]);
    strictEqual(await walk.locator(".article-card__thumb").getAttribute("aria-hidden"), "true");
  } finally { await close(); }
});

test("抜粋に Markdown の記号が残らず、DISCOVER STORIES がなく、サイドバーの見出しは「タグ」", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const walk = cardOf(page, "朝の散歩"); await walk.waitFor();
    const text = await walk.locator(".article-card__excerpt").textContent();
    ok(text.startsWith("朝の散歩 今朝は少し早く起きて"), text);
    ok(!/#|\*\*|^>|> |- /.test(text), text);
    const reading = await cardOf(page, "読書メモ：海辺の町").locator(".article-card__excerpt").textContent();
    ok(!/##|\*|>|`|1\. /.test(reading), reading);
    strictEqual(await page.getByText("DISCOVER STORIES").count(), 0);
    await page.getByRole("heading", { name: "タグ", level: 2, exact: true }).waitFor();
    strictEqual(await page.getByText("トピック").count(), 0);
    await page.getByRole("complementary", { name: "タグ" }).waitFor();
  } finally { await close(); }
});

for (const [width, height] of [[1440, 900], [390, 844], [320, 700]]) {
  test(`${width}×${height} でカードが崩れず、横スクロールが出ない`, { timeout: 60000 }, async t => {
    const { page, open, close } = await openHttpApp(t, { viewport: { width, height } });
    try {
      await open("feed");
      await page.locator(".article-card").nth(3).waitFor();
      const result = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cards: Array.from(document.querySelectorAll(".article-card"), card => { const r = card.getBoundingClientRect(), t = card.querySelector(".article-card__thumb").getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, thumb: t.height, inside: t.left >= r.left - 1 && t.right <= r.right + 1 }; }),
        vw: document.documentElement.clientWidth,
      }));
      ok(result.overflow <= 0, `横スクロール ${result.overflow}px`);
      for (const card of result.cards) { ok(card.left >= 0 && card.right <= result.vw + 0.5); ok(card.thumb >= 96 && card.thumb <= 112); ok(card.inside); ok(card.width > 150); }
    } finally { await close(); }
  });
}
