import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";

// マージ後の点検（PR-A〜E の後の develop）で見つかった、見た目とフォーカスの欠点の再発を防ぐ。
// 本番と同じ設定（HTTP API 版・focusMode 有効）で、通信は模擬 API。

test("編集画面（390px）：本文の下から Shift+Tab でタイトル欄へ戻ると、欄は上に固定したツールバーの下に隠れない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 390, height: 700 } });
  try {
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "朝の散歩", exact: true }).click();
    const body = page.getByRole("textbox", { name: "本文" });
    await body.waitFor();
    // 本文を長くして、ページを一番下までスクロールした状態から戻る。
    await body.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\n行を足す".repeat(80));
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    ok(await page.evaluate(() => window.scrollY > 0), "ページがスクロールしない");
    let reached = false;
    for (let i = 0; i < 8 && !reached; i += 1) {
      await page.keyboard.press("Shift+Tab");
      reached = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "タイトル");
    }
    ok(reached, "Shift+Tab でタイトル欄へ移れない");
    const place = await page.evaluate(() => {
      const field = document.activeElement.getBoundingClientRect();
      const toolbar = document.querySelector(".editor-toolbar").getBoundingClientRect();
      const top = document.elementFromPoint(field.x + field.width / 2, field.y + field.height / 2);
      return { fieldTop: field.top, toolbarBottom: toolbar.bottom, front: top === document.activeElement };
    });
    // フォーカスリング（太さ 3px・離れ 3px）の上辺まで、ツールバーの下に見えている。
    ok(place.fieldTop - 6 >= place.toolbarBottom, `タイトル欄がツールバーに隠れる: ${JSON.stringify(place)}`);
    strictEqual(place.front, true, "タイトル欄の中央が前面にない");
  } finally { await close(); }
});

test("強制カラー：ヘッダーの現在のページのアイコンは、ほかのアイコンと枠で見分けられる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await page.emulateMedia({ forcedColors: "active" });
    await open("feed", { user: "alice" });
    const border = selector => page.locator(selector).first().evaluate(element => {
      const style = getComputedStyle(element);
      return `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`;
    });
    const current = await border('.app-header [aria-current="page"]');
    const other = await border('[data-view-button="account"]');
    ok(current !== other, `現在のページと、ほかのアイコンの枠が同じ: ${current}`);
    strictEqual(current.startsWith("2px solid"), true, `現在のページの枠が太くない: ${current}`);
  } finally { await close(); }
});

test("記事ページ（320px）：空白のない長いタグ（30 文字）でも、枠からはみ出さず横スクロールが出ない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 320, height: 700 } });
  try {
    await open(`article=${SAMPLE.walk}`, { user: "alice" });
    const tag = page.locator(".article-tags button").first();
    await tag.waitFor();
    // タグの上限は 30 文字。空白のない英数字は、折り返せないと最も広がる。
    await tag.evaluate(element => { element.textContent = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123"; });
    const size = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      right: document.querySelector(".article-tags button").getBoundingClientRect().right,
    }));
    ok(size.scrollWidth <= size.innerWidth, `横スクロールが出る: ${JSON.stringify(size)}`);
    ok(size.right <= size.innerWidth, `タグが画面の外へ出る: ${JSON.stringify(size)}`);
  } finally { await close(); }
});

test("共有のダイアログ（320px）：見出しは「の共有」の途中で折り返さず、読み上げの名前は変わらない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 320, height: 700 } });
  try {
    await open("documents", { user: "alice" });
    // 題名のない記事の共有ボタンの名前は「「無題の記事：本文の冒頭」を共有」。ダイアログの見出しは「「無題の記事」の共有」。
    await page.getByRole("button", { name: /^「無題の記事.*」を共有$/ }).click();
    const dialog = page.getByRole("dialog", { name: "「無題の記事」の共有" });
    await dialog.waitFor();
    const heading = dialog.getByRole("heading", { name: "「無題の記事」の共有" });
    strictEqual(await heading.textContent(), "「無題の記事」の共有");
    // 見出しの文字を1字ずつ測り、行ごとの文字列にする。
    const lines = await heading.evaluate(element => {
      const rows = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i += 1) {
          const range = document.createRange();
          range.setStart(node, i); range.setEnd(node, i + 1);
          const top = Math.round(range.getBoundingClientRect().top);
          const row = rows.find(item => Math.abs(item.top - top) < 4);
          if (row) row.text += node.data[i]; else rows.push({ top, text: node.data[i] });
        }
      }
      return rows.map(row => row.text);
    });
    ok(lines.some(line => line.endsWith("の共有")), `「の共有」が途中で折り返される: ${JSON.stringify(lines)}`);
    deepStrictEqual(lines.join(""), "「無題の記事」の共有");
  } finally { await close(); }
});
