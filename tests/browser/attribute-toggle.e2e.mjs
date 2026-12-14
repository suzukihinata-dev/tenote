import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";
import { looks, readColorLayer, readRanges } from "./attribute-helpers.mjs";

const SHARED_NOTE = "共有された執筆の記録です。閲覧専用です。色は証明ではありません。";
const COLOR_NOTE = "色は入力の様子を示すもので、執筆者や AI 不使用の証明ではありません。";

/** 要素の見た目（attribute-helpers.mjs の looks と同じ形）。 */
const lookOf = locator => locator.evaluate(element => {
  const style = getComputedStyle(element);
  const background = style.backgroundColor;
  return background === "rgba(0, 0, 0, 0)" ? style.color : `${style.color} on ${background}`;
});

/** 本文の中の見出し・段落・リスト・引用の位置と大きさを、本文の枠からの相対位置で読む。 */
const bodyLayout = body => body.evaluate(root => {
  const origin = root.getBoundingClientRect();
  return Array.from(root.querySelectorAll("h2, h3, p, ul, ol, li, blockquote, pre")).map(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return { tag: element.tagName, top: rect.top - origin.top, left: rect.left - origin.left, width: rect.width, height: rect.height,
      fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight };
  });
});

const isFocused = locator => locator.evaluate(element => element === document.activeElement);
/** 画面の中の位置（スクロールに左右されないよう、記事の先頭からの位置）と大きさ。 */
const boxOf = locator => locator.evaluate(element => {
  const rect = element.getBoundingClientRect();
  return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height };
});
/** 押す前と後で、位置と大きさが変わらないこと（小数の丸めの差は許す）。keys で比べる項目を絞れる。 */
const assertSameBox = (after, before, message, keys = ["x", "y", "width", "height"]) => {
  for (const key of keys) ok(Math.abs(after[key] - before[key]) <= 0.5, `${message}：${key} が ${before[key]} から ${after[key]} に変わった`);
};
/**
 * 切り替えの部品（切り替えの行・凡例・開いた「詳しく」）が、見えない行のために場所を取っていないことを確かめる。
 * band は、部品の下端と、部品の中で最後に見えている行（単色では切り替えの行、色付きでは凡例）の下端の差。
 * gap は、部品の下端からすぐ後の本文（本文欄）の上端までの間で、部品の下の余白か本文の最初の見出しの上の余白だけになる。
 */
const spaceBelow = async (toggle, body) => toggle.evaluate((element, target) => {
  const shown = Array.from(element.children).filter(child => {
    const style = getComputedStyle(child);
    return style.display !== "none" && style.visibility !== "hidden" && child.getClientRects().length > 0;
  });
  const bottom = element.getBoundingClientRect().bottom;
  return {
    band: Math.round(bottom - (shown.at(-1)?.getBoundingClientRect().bottom ?? element.getBoundingClientRect().top)),
    gap: Math.round(target.getBoundingClientRect().top - bottom),
  };
}, await body.elementHandle());
const assertNoBlankBand = async (toggle, body, message) => {
  const { band, gap } = await spaceBelow(toggle, body);
  ok(band <= 1, `${message}：切り替えの下に、見えない凡例などの場所が ${band}px ある`);
  ok(gap >= 0 && gap <= 32, `${message}：切り替えと本文の間が ${gap}px ある`);
};
const noHorizontalScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("公開記事ページ：本文の右上の切り替えで、同じ本文が単色と色付きに切り替わり、見出しやリストの位置は変わらない", { timeout: 60000 }, async t => {
  const app = await openHttpApp(t);
  const { page } = app;
  try {
    await app.open(`article=${SAMPLE.walk}`);
    const article = page.locator("[data-article]");
    const body = article.locator(".reader-body__content");
    await body.locator(".markdown-body h3").first().waitFor();
    const colors = article.getByRole("switch", { name: "入力の色" });
    const legend = article.locator("[data-attribute-legend-line]");
    // 見出し「朝の散歩」は日本語変換・速い、引用は貼り付け、リストの「小さな公園」は日本語変換・遅い。
    const heading = body.locator(".markdown-body h3 [data-attr-label]");
    const quote = body.locator(".markdown-body blockquote [data-attr-label]");
    const slowItem = body.locator(".markdown-body li").nth(2).locator("[data-attr-label]");

    // 初期は単色。凡例と「詳しく」を出さず、範囲に色も title も付けない。
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    strictEqual(await legend.isVisible(), false);
    strictEqual(await article.locator("[data-attribute-details]").isVisible(), false);
    strictEqual(await lookOf(heading), looks.none);
    strictEqual(await lookOf(quote), looks.none);
    strictEqual(await lookOf(slowItem), looks.none);
    strictEqual(await body.locator("[title]").count(), 0);
    // 切り替えは本文の右上（本文の直前の行の右端）にあり、押せる範囲の高さは 44px 以上。
    const switchBox = await colors.boundingBox();
    const bodyBox = await body.boundingBox();
    ok(switchBox.y + switchBox.height <= bodyBox.y, "切り替えは本文より上にある");
    ok(Math.abs(switchBox.x + switchBox.width - (bodyBox.x + bodyBox.width)) <= 2, "切り替えの右端は本文の右端にそろう");
    ok(switchBox.height >= 44, `高さ ${switchBox.height}px`);
    // 単色では、切り替えのすぐ下から本文が始まる（凡例の分の空いた帯を作らない）。
    const toggleBox = article.locator('[data-attribute-toggle="reader"]');
    await assertNoBlankBand(toggleBox, body, "単色の記事");
    // 本文の下に、色付きの別の本文や Markdown の記号が残った本文を置かない。
    strictEqual(await page.getByText("入力の特徴を見る").count(), 0);
    strictEqual(await article.locator(".markdown-body").count(), 1);
    ok(!(await article.textContent()).includes("**少し早く**"));
    const before = await bodyLayout(body);
    const bodyBefore = await boxOf(body);
    const switchBefore = await boxOf(colors);

    await colors.click();
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    strictEqual(await legend.isVisible(), true);
    // 押しても切り替えは動かない（幅とつまみの位置も変わらない）。本文は横幅を保ったまま、凡例の分だけ下がる。
    assertSameBox(await boxOf(colors), switchBefore, "色付きにした切り替え");
    assertSameBox(await boxOf(body), bodyBefore, "色付きにした本文", ["x", "width", "height"]);
    const legendBox = await boxOf(legend);
    ok(legendBox.y >= switchBefore.y + switchBefore.height - 0.5, "凡例は切り替えの下にある");
    ok((await boxOf(body)).y >= legendBox.y + legendBox.height, "本文は凡例の下にある");
    await assertNoBlankBand(toggleBox, body, "色付きの記事");
    // 「詳しく」の読み上げの名前に、開閉の印の記号が入らない。
    strictEqual(await article.getByRole("button", { name: "詳しく（入力の色）", exact: true }).count(), 1);
    deepStrictEqual(await legend.locator(".attr").allTextContents(), ["速い", "普通", "遅い", "貼り付け"]);
    await legend.getByText("色なし＝測定できなかった文字").waitFor();
    await legend.getByText(COLOR_NOTE, { exact: true }).waitFor();
    strictEqual(await article.getByText("詳しく", { exact: true }).isVisible(), true);
    // 速い範囲は青、貼り付けはハイライト、遅い範囲は茶色で、Markdown の描画（見出し・リスト・引用）は保つ。
    strictEqual(await lookOf(heading), looks.fast);
    strictEqual(await lookOf(quote), looks.pasted);
    strictEqual(await lookOf(slowItem), looks.slow);
    strictEqual(await heading.getAttribute("title"), "日本語変換・速度：速い");
    strictEqual(await quote.getAttribute("title"), "貼り付け・速度：不明");
    strictEqual(await body.locator("[data-attr-label]:not([title])").count(), 0);
    // 色付きと単色で、見出し・段落・リスト・引用の位置と大きさは変わらない（本文の枠からの位置で比べる）。
    deepStrictEqual(await bodyLayout(body), before);

    // 「詳しく」を開くと、範囲ごとの表示で区分を文字で確かめられる。
    const ranges = await readRanges(page, '[data-attribute-toggle="reader"]');
    ok(ranges.some(range => range.label === "貼り付け・速度：不明：" && range.color === looks.pasted && range.text.includes("急がば回れ")));
    ok(ranges.some(range => range.label === "日本語変換・速度：速い：" && range.color === looks.fast && range.text === "朝の散歩"));

    // 選んだ状態は再読み込みしても保つ。単色に戻すと title を外す。
    await page.reload();
    await body.locator(".markdown-body h3").first().waitFor();
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    strictEqual(await lookOf(heading), looks.fast);
    strictEqual(await page.evaluate(() => localStorage.getItem("tenote.attributeColors.reader")), "on");
    await colors.click();
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    strictEqual(await body.locator("[title]").count(), 0);
    strictEqual(await lookOf(quote), looks.none);
    deepStrictEqual(await bodyLayout(body), before);
    // 単色に戻すと、凡例の分だけ本文が上がり、元の位置に戻る。
    assertSameBox(await boxOf(body), bodyBefore, "単色に戻した本文");
    assertSameBox(await boxOf(colors), switchBefore, "単色に戻した切り替え");
    // 単色では「詳しく」は見えず、読み上げにも出ない。
    strictEqual(await article.getByRole("button", { name: "詳しく（入力の色）", exact: true }).count(), 0);
    strictEqual(await page.evaluate(() => localStorage.getItem("tenote.attributeColors.reader")), "off");
  } finally { await app.close(); }
});

test("切り替えはキーボードで操作でき、状態を読み上げられる。320px の幅でも横スクロールが出ない", { timeout: 60000 }, async t => {
  const app = await openHttpApp(t, { viewport: { width: 320, height: 720 } });
  const { page } = app;
  try {
    await app.open(`article=${SAMPLE.walk}`);
    const article = page.locator("[data-article]");
    await article.locator(".markdown-body h3").first().waitFor();
    const colors = article.getByRole("switch", { name: "入力の色" });
    strictEqual(await noHorizontalScroll(page), true);
    // Tab で切り替えへ移れる。フォーカスリングが見える。
    for (let count = 0; count < 40 && !(await isFocused(colors)); count++) await page.keyboard.press("Tab");
    strictEqual(await isFocused(colors), true);
    strictEqual(await colors.evaluate(element => getComputedStyle(element).outlineStyle), "solid");
    const body = article.locator(".reader-body__content");
    const toggleBox = article.locator('[data-attribute-toggle="reader"]');
    const switchBefore = await boxOf(colors);
    // 狭い画面でも、単色では切り替えのすぐ下から本文が始まる（凡例が折り返す分の空いた帯を作らない）。
    await assertNoBlankBand(toggleBox, body, "320px の単色の記事");
    // Space と Enter で切り替わる。切り替えは動かず、折り返した凡例の下に本文が続く。
    await page.keyboard.press("Space");
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    strictEqual(await article.locator("[data-attribute-legend-line]").isVisible(), true);
    strictEqual(await noHorizontalScroll(page), true);
    assertSameBox(await boxOf(colors), switchBefore, "320px で色付きにした切り替え");
    await assertNoBlankBand(toggleBox, body, "320px の色付きの記事");
    await page.keyboard.press("Enter");
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    await page.keyboard.press("Enter");
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    ok((await colors.boundingBox()).height >= 44);
    // 「詳しく」を開いても横にはみ出さない。
    await article.getByText("詳しく", { exact: true }).click();
    await article.locator("[data-attribute-ranges]").waitFor();
    strictEqual(await noHorizontalScroll(page), true);

    // 共有ページも 320px で、単色・色付きのどちらでも横スクロールが出ない。
    await app.open(`share=${SAMPLE.shareToken}`);
    await page.locator(".markdown-body h3").first().waitFor();
    const sharedColors = page.getByRole("switch", { name: "入力の色" });
    strictEqual(await sharedColors.getAttribute("aria-checked"), "false");
    strictEqual(await noHorizontalScroll(page), true);
    const sharedBody = page.locator(".reader-body__content");
    const sharedToggle = page.locator('[data-attribute-toggle="reader"]');
    const sharedSwitchBefore = await boxOf(sharedColors);
    await assertNoBlankBand(sharedToggle, sharedBody, "320px の単色の共有ページ");
    await sharedColors.click();
    strictEqual(await sharedColors.getAttribute("aria-checked"), "true");
    strictEqual(await noHorizontalScroll(page), true);
    assertSameBox(await boxOf(sharedColors), sharedSwitchBefore, "320px の共有ページで色付きにした切り替え");
    await assertNoBlankBand(sharedToggle, sharedBody, "320px の色付きの共有ページ");

    // エディターも 320px で横スクロールが出ず、「本文」のラベルは1文字ずつ折り返さずに1行に収まる。
    await app.open("documents", { user: "alice" });
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    const field = page.locator("textarea[aria-label='本文']");
    await field.waitFor();
    const label = page.locator('[data-attribute-toggle="editor"] label');
    strictEqual(await label.evaluate(element => element.getClientRects().length), 1);
    strictEqual(await label.evaluate(element => Math.round(element.getBoundingClientRect().height) <= Math.ceil(parseFloat(getComputedStyle(element).lineHeight) || 30)), true);
    strictEqual(await noHorizontalScroll(page), true);
    const editorColors = page.getByRole("switch", { name: "入力の色", exact: true });
    const editorToggle = page.locator('[data-attribute-toggle="editor"]');
    const editorSwitchBefore = await boxOf(editorColors);
    const fieldBefore = await boxOf(field);
    await assertNoBlankBand(editorToggle, page.locator(".editor-text-surface"), "320px の色付きの本文欄");
    await editorColors.click();
    strictEqual(await editorColors.getAttribute("aria-checked"), "false");
    strictEqual(await noHorizontalScroll(page), true);
    // 単色にすると凡例が消え、本文欄が上がる。切り替えと本文欄の横幅・高さは変わらない。
    assertSameBox(await boxOf(editorColors), editorSwitchBefore, "320px で単色にした切り替え");
    assertSameBox(await boxOf(field), fieldBefore, "320px で単色にした本文欄", ["x", "width", "height"]);
    await assertNoBlankBand(editorToggle, page.locator(".editor-text-surface"), "320px の単色の本文欄");
  } finally { await app.close(); }
});

test("共有ページ：公開記事と同じ外枠・ロゴ・冒頭の説明・Markdown の描画・切り替えがある", { timeout: 60000 }, async t => {
  const app = await openHttpApp(t);
  const { page } = app;
  try {
    await app.open(`share=${SAMPLE.shareToken}`);
    const shell = page.locator(".shell");
    const panel = shell.locator("section.documents-panel");
    await panel.locator(".markdown-body h3").waitFor();
    // 外枠とロゴ。ロゴは共有リンクの値を除いた同じページ（本番では /）へのリンク。
    const logo = shell.locator(".app-header h1 a");
    strictEqual(await logo.textContent(), "tenote");
    strictEqual(await logo.getAttribute("href"), "/tests/browser/http-app.html?seed=sample");
    // 冒頭の説明、タイトル、Markdown の見出しとリスト。
    strictEqual(await panel.locator(":scope > p").first().textContent(), SHARED_NOTE);
    // タイトルは h2、本文の「# 朝の散歩」はその下の h3（同じ段階に並べない）。
    strictEqual(await panel.getByRole("heading", { level: 2, name: "朝の散歩" }).count(), 1);
    strictEqual(await panel.getByRole("heading", { level: 3, name: "朝の散歩" }).count(), 1);
    deepStrictEqual(await panel.locator(".markdown-body li").allTextContents(), ["川沿いの道", "パン屋の角", "小さな公園"]);
    ok(!(await panel.textContent()).includes("- 川沿いの道"));
    // 切り替え（初期は単色）で、同じ本文に色を付ける。
    const colors = panel.getByRole("switch", { name: "入力の色" });
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    const firstItem = panel.locator(".markdown-body li").first().locator("[data-attr-label]");
    strictEqual(await lookOf(firstItem), looks.none);
    await colors.click();
    strictEqual(await lookOf(firstItem), looks.fast);
    strictEqual(await lookOf(panel.locator(".markdown-body blockquote [data-attr-label]")), looks.pasted);
    // 共有ページには編集の操作がない。ロゴからフィードへ移れる。
    strictEqual(await page.getByRole("button", { name: "保存", exact: true }).count(), 0);
    await logo.click();
    await page.waitForURL(url => !url.hash);
    await page.locator("[data-feed]").getByText("朝の散歩", { exact: true }).first().waitFor();

    // 見つからない共有リンクでも、同じ外枠とロゴの中に知らせる。
    await app.open(`share=${"Z".repeat(43)}`);
    const missing = page.locator(".shell main section.documents-panel [role=status]");
    await missing.getByText("共有リンクが見つからないか、共有が停止されています。", { exact: true }).waitFor();
    strictEqual(await page.locator(".shell > .app-header h1 a").textContent(), "tenote");
    strictEqual(await page.getByRole("switch").count(), 0);
  } finally { await app.close(); }
});

test("エディターとプレビュー：エディターは色付き、プレビューは単色から始まり、それぞれ別に切り替えと状態を保つ", { timeout: 60000 }, async t => {
  const app = await openHttpApp(t);
  const { page } = app;
  try {
    await app.open("documents", { user: "alice" });
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    const field = page.getByLabel("本文").first();
    await field.waitFor();
    const editorToggle = page.locator('[data-attribute-toggle="editor"]');
    const colors = editorToggle.getByRole("switch", { name: "入力の色", exact: true });
    const editorState = () => page.evaluate(() => {
      const textarea = document.querySelector("textarea[aria-label='本文']");
      const layer = document.querySelector("[data-attribute-color-layer]");
      const style = getComputedStyle(textarea);
      return { layer: getComputedStyle(layer).visibility, color: style.color, fill: style.webkitTextFillColor,
        value: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd, focused: document.activeElement === textarea };
    });

    // 初期は色付き。色の層が見え、本文欄の文字は透明（色の層の文字が見える）。
    strictEqual(await colors.getAttribute("aria-checked"), "true");
    const colored = await editorState();
    deepStrictEqual([colored.layer, colored.color, colored.fill], ["visible", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
    const layer = await readColorLayer(page);
    deepStrictEqual(layer.slice(0, 2), [{ color: looks.fast, text: "# " }, { color: looks.fast, text: "朝の散歩" }]);
    ok(layer.some(range => range.color === looks.pasted && range.text.startsWith("> 「急がば回れ」")));
    // 切り替えは「本文」のラベルと同じ行の右端にあり、本文欄より上にある。本文の下に範囲の一覧はない。
    const switchBox = await colors.boundingBox();
    const labelBox = await editorToggle.locator("label").boundingBox();
    const fieldBox = await field.boundingBox();
    ok(Math.abs((switchBox.y + switchBox.height / 2) - (labelBox.y + labelBox.height / 2)) <= 4, "ラベルと同じ行");
    ok(Math.abs(switchBox.x + switchBox.width - (fieldBox.x + fieldBox.width)) <= 2, "本文欄の右端にそろう");
    ok(switchBox.y + switchBox.height <= fieldBox.y);
    ok(switchBox.height >= 44);
    strictEqual(await page.locator("[data-documents] [data-attribute-ranges]").count(), 0);
    // 色の層は本文欄の文字の書式を写し、同じ位置で折り返す（色の層と本文欄の文字がずれない）。
    const mirror = await page.evaluate(() => {
      const textarea = document.querySelector("textarea[aria-label='本文']");
      const layer = document.querySelector("[data-attribute-color-layer]");
      const pick = element => { const style = getComputedStyle(element); return ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingTop", "paddingLeft", "paddingRight"].map(key => style[key]); };
      return { textarea: pick(textarea), layer: pick(layer) };
    });
    deepStrictEqual(mirror.layer, mirror.textarea);

    // 単色にすると色の層を隠し、本文欄の文字を本文の色で見せる。本文欄の値・選択範囲・フォーカスは変えない。
    // 切り替えは動かない。本文欄は横幅と高さを保ったまま、凡例の分だけ上がる（空いた帯を残さない）。
    await field.evaluate(element => { element.focus(); element.setSelectionRange(2, 6); });
    const fieldBefore = await boxOf(field);
    const switchBefore = await boxOf(colors);
    const surface = page.locator(".editor-text-surface");
    await assertNoBlankBand(editorToggle, surface, "色付きの本文欄");
    await colors.click();
    assertSameBox(await boxOf(field), fieldBefore, "単色にした本文欄", ["x", "width", "height"]);
    assertSameBox(await boxOf(colors), switchBefore, "単色にした切り替え");
    await assertNoBlankBand(editorToggle, surface, "単色の本文欄");
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    const mono = await editorState();
    deepStrictEqual(mono, { ...colored, layer: "hidden", color: looks.none, fill: looks.none, start: 2, end: 6, focused: true });
    strictEqual(await editorToggle.locator("[data-attribute-legend-line]").isVisible(), false);
    // エディターの状態は、読む画面（公開記事・共有ページ・プレビュー）とは別に保存する。
    deepStrictEqual(await page.evaluate(() => [localStorage.getItem("tenote.attributeColors.editor"), localStorage.getItem("tenote.attributeColors.reader")]), ["off", null]);

    // プレビューにも同じ切り替えがあり、初期は単色。押すと Markdown の描画のまま色が付く。
    await page.getByRole("button", { name: "プレビュー", exact: true }).click();
    const preview = page.locator(".markdown-preview");
    const previewColors = preview.getByRole("switch", { name: "プレビューの入力の色", exact: true });
    const previewHeading = preview.locator(".markdown-body h3 [data-attr-label]");
    await previewHeading.waitFor();
    strictEqual(await previewColors.getAttribute("aria-checked"), "false");
    strictEqual(await lookOf(previewHeading), looks.none);
    // 本文欄とプレビューの切り替えは、読み上げの名前で区別できる（見える名前「入力の色」を含む）。
    deepStrictEqual(await page.getByRole("switch").evaluateAll(items => items.map(item => item.getAttribute("aria-label"))), ["入力の色", "プレビューの入力の色"]);
    deepStrictEqual(await page.getByRole("switch").evaluateAll(items => items.map(item => item.textContent.includes("入力の色"))), [true, true]);
    const previewContent = preview.locator(".reader-body__content");
    const previewToggle = preview.locator('[data-attribute-toggle="reader"]');
    const before = await bodyLayout(previewContent);
    const previewBefore = await boxOf(previewContent);
    const previewSwitchBefore = await boxOf(previewColors);
    await assertNoBlankBand(previewToggle, previewContent, "単色のプレビュー");
    await previewColors.click();
    strictEqual(await previewColors.getAttribute("aria-checked"), "true");
    strictEqual(await lookOf(previewHeading), looks.fast);
    deepStrictEqual(await bodyLayout(previewContent), before);
    assertSameBox(await boxOf(previewColors), previewSwitchBefore, "色付きにしたプレビューの切り替え");
    assertSameBox(await boxOf(previewContent), previewBefore, "色付きにしたプレビューの本文", ["x", "width", "height"]);
    await assertNoBlankBand(previewToggle, previewContent, "色付きのプレビュー");
    // 両方を色付きにしても、「詳しく」の名前は重ならない。
    await colors.click();
    deepStrictEqual(await page.getByRole("button", { name: /^詳しく/ }).evaluateAll(items => items.map(item => item.getAttribute("aria-label"))),
      ["詳しく（入力の色）", "詳しく（プレビューの入力の色）"]);
    await colors.click();
    // エディターは単色のまま（別々に切り替わる）。
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    // 編集するとプレビューを描き直し、色付きのまま新しい文字にも区分を付ける。
    await field.evaluate(element => { element.focus(); element.setSelectionRange(element.value.length, element.value.length); });
    await page.keyboard.type("!");
    // 最後の段落（引用の中の段落ではなく、本文の直下の段落）に入力した文字が増える。
    const added = preview.locator(".markdown-body > p").last().locator("[data-attr-label]").last();
    await page.waitForFunction(() => Array.from(document.querySelectorAll(".markdown-preview .markdown-body > p")).at(-1)?.textContent?.endsWith("!"));
    strictEqual(await added.getAttribute("title"), "直接入力・速度：不明");
    strictEqual(await previewColors.getAttribute("aria-checked"), "true");

    // 選んだ状態は開き直しても保つ。
    await page.reload();
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    await field.waitFor();
    strictEqual(await colors.getAttribute("aria-checked"), "false");
    strictEqual((await editorState()).layer, "hidden");
    await page.getByRole("button", { name: "プレビュー", exact: true }).click();
    strictEqual(await previewColors.getAttribute("aria-checked"), "true");
    // 色付きに戻すと、色の層が再び見える。
    await colors.click();
    strictEqual((await editorState()).layer, "visible");

    // 長い本文を最後までスクロールしても、色の層は本文欄と同じ高さ・同じ位置までスクロールし、文字がずれない。
    await field.evaluate(element => { element.focus(); element.setSelectionRange(element.value.length, element.value.length); });
    for (let line = 0; line < 30; line++) await page.keyboard.insertText(`\n${line} 行目`);
    await field.evaluate(element => { element.scrollTop = element.scrollHeight; element.dispatchEvent(new Event("scroll")); });
    const scrolled = await page.evaluate(() => {
      const textarea = document.querySelector("textarea[aria-label='本文']");
      const layer = document.querySelector("[data-attribute-color-layer]");
      return { textareaTop: textarea.scrollTop, layerTop: layer.scrollTop, textareaHeight: textarea.getBoundingClientRect().height, layerHeight: layer.getBoundingClientRect().height };
    });
    ok(scrolled.textareaTop > 0);
    strictEqual(scrolled.layerTop, scrolled.textareaTop);
    strictEqual(scrolled.layerHeight, scrolled.textareaHeight);
  } finally { await app.close(); }
});

test("「詳しく」を開いたまま本文欄で入力しても、範囲ごとの表示を作り直さず、スクロール位置を保つ", { timeout: 60000 }, async t => {
  const app = await openHttpApp(t);
  const { page } = app;
  try {
    await app.open("documents", { user: "alice" });
    // 区分が1文字ごとに変わる長い本文にする（範囲ごとの表示が長くなり、枠の中でスクロールする）。
    await page.evaluate((id) => {
      const state = JSON.parse(sessionStorage.getItem("tenote-fake-api"));
      const kinds = [["typed", "fast"], ["ime", "medium"], ["pasted", "unknown"], ["typed", "slow"]];
      let text = "";
      const spans = [];
      for (let index = 0; index < 400; index++) {
        const [kind, speed] = kinds[index % kinds.length];
        spans.push({ start: text.length, end: text.length + 1, kind, speed });
        text += "あ";
      }
      state.documents[id].document.text = text;
      state.documents[id].document.spans = spans;
      sessionStorage.setItem("tenote-fake-api", JSON.stringify(state));
    }, SAMPLE.plan);
    await page.reload();
    await page.locator("[data-documents]").getByText("週末の計画", { exact: true }).first().click();
    const field = page.locator("textarea[aria-label='本文']");
    await field.waitFor();
    const toggle = page.locator('[data-attribute-toggle="editor"]');
    await field.evaluate(element => { element.focus(); element.setSelectionRange(element.value.length, element.value.length); });
    // マウスで「詳しく」を開いても、本文欄のフォーカスはそのまま（続けて入力できる）。
    await toggle.getByRole("button", { name: "詳しく（入力の色）", exact: true }).click();
    strictEqual(await isFocused(field), true);
    const list = toggle.locator("[data-attribute-ranges]");
    await list.waitFor();
    strictEqual(await list.locator(":scope > li").count(), 400);
    const items = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-attribute-toggle="editor"] [data-attribute-ranges] > li')).map(item => item.textContent));

    // 一覧の途中までスクロールしてから、本文欄の末尾に入力する。一覧の要素は作り直さず（目印が残る）、スクロール位置も変わらない。
    await list.evaluate(element => { element.scrollTop = 600; element.dataset.marker = "same"; });
    const middle = await list.evaluate(element => element.scrollTop);
    ok(middle > 0);
    await page.keyboard.insertText("い");
    await page.waitForFunction(() => document.querySelectorAll('[data-attribute-toggle="editor"] [data-attribute-ranges] > li').length === 401);
    deepStrictEqual(await list.evaluate(element => [element.dataset.marker, element.scrollTop]), ["same", middle]);
    strictEqual((await items()).at(-1).endsWith("い"), true);
    // 見えている範囲より前に入力しても、前後の項目は残り、見えている項目は同じ位置にとどまる
    // （前に項目が増えた分は、ブラウザーがスクロール位置を合わせる）。
    const firstVisible = () => list.evaluate(element => {
      const top = element.getBoundingClientRect().top;
      const item = Array.from(element.children).find(child => child.getBoundingClientRect().bottom > top + 1);
      return { marked: item?.dataset.top === "1", offset: Math.round(item.getBoundingClientRect().top - top) };
    });
    await list.evaluate(element => {
      const top = element.getBoundingClientRect().top;
      Array.from(element.children).find(child => child.getBoundingClientRect().bottom > top + 1).dataset.top = "1";
    });
    const visibleBefore = await firstVisible();
    await field.evaluate(element => element.setSelectionRange(10, 10));
    await page.keyboard.insertText("う");
    await page.waitForFunction(() => document.querySelectorAll('[data-attribute-toggle="editor"] [data-attribute-ranges] > li').length > 401);
    strictEqual(await list.evaluate(element => element.dataset.marker), "same");
    ok((await list.evaluate(element => element.scrollTop)) >= middle);
    deepStrictEqual(await firstVisible(), visibleBefore);
    // 末尾まで見ていたときは、書き足しても末尾を見たままにする。
    await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await field.evaluate(element => element.setSelectionRange(element.value.length, element.value.length));
    await page.keyboard.insertText("え");
    await page.waitForFunction(() => document.querySelector('[data-attribute-toggle="editor"] [data-attribute-ranges] > li:last-child')?.textContent?.endsWith("え"));
    ok(await list.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight <= 2), "末尾を見たまま");
    strictEqual(await isFocused(field), true);
  } finally { await app.close(); }
});
