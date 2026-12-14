import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { openHttpApp } from "./http-app-harness.mjs";
import { answerConfirm, confirmDialogOf, DISCARD } from "./confirm-helpers.mjs";

// 本番と同じ設定（HTTP API 版・focusMode 有効）で、ヘッダーのアイコンのナビ、アカウントのメニュー、検索欄、
// 編集中の記事への復帰、復元画面のパンくずを確かめる。通信は模擬 API。

const account = page => page.locator('[data-view-button="account"]');
const menuItem = (page, name) => page.locator(`[data-account-item="${name}"]`);
/** 現在のフォーカスの要素の目印（aria-label、id、文字の順）。 */
const active = page => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.id || document.activeElement?.textContent.trim() || document.activeElement?.tagName);
/** 画面の外へはみ出して横スクロールができていないか。 */
const noHorizontalScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("ヘッダーが 1440・390・320 のどの幅でも 1 行に収まり、横スクロールがない", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    for (const [width, height] of [[1440, 900], [390, 844], [320, 700]]) {
      for (const user of ["alice", null]) {
        await page.setViewportSize({ width, height });
        await open("feed", { user });
        const header = await page.locator(".app-header").boundingBox();
        // 1 行分の高さ（ロゴ・ナビ・検索の帯だけ）。
        ok(header.height <= 80, `${width}px: ヘッダーの高さ ${header.height}`);
        const visible = [".app-header h1", "[data-view-button]", width >= 720 ? "#article-search" : "[data-search-toggle]", width >= 720 ? "[data-search-submit]" : "[data-search-toggle]"];
        const centers = [];
        for (const selector of visible) {
          for (const element of await page.locator(selector).all()) {
            const box = await element.boundingBox();
            ok(box, `${width}px: ${selector} が表示されていない`);
            ok(box.y >= header.y - 1 && box.y + box.height <= header.y + header.height + 1, `${width}px: ${selector} が帯の外にある`);
            centers.push(box.y + box.height / 2);
          }
        }
        // 縦の位置が重なる（同じ行にある）。
        ok(Math.max(...centers) - Math.min(...centers) < 12, `${width}px: 縦の位置がそろわない ${centers}`);
        strictEqual(await noHorizontalScroll(page), true, `${width}px: 横スクロール`);
        // ロゴとナビ、検索の並び順（左から右）。
        const xs = await page.evaluate(() => ["h1", '[data-view-button="feed"]', '[data-view-button="documents"]', '[data-view-button="account"]', window.innerWidth >= 720 ? "#article-search" : "[data-search-toggle]"]
          .map(selector => document.querySelector(`.app-header ${selector}`).getBoundingClientRect().left));
        deepStrictEqual([...xs].sort((a, b) => a - b), xs, `${width}px: 並び順`);
      }
    }
    // 狭い幅でツールチップを出しても、メニューを開いても、横スクロールは生まれない。
    await page.setViewportSize({ width: 320, height: 700 });
    await open("feed", { user: "alice" });
    for (const selector of ['[data-view-button="feed"]', '[data-view-button="documents"]', '[data-view-button="account"]', "[data-search-toggle]"]) {
      await page.locator(selector).hover();
      strictEqual(await noHorizontalScroll(page), true, selector);
    }
    await account(page).click();
    strictEqual(await noHorizontalScroll(page), true);
    const menu = await page.locator("[data-account-menu]").boundingBox();
    ok(menu.x >= 0 && menu.x + menu.width <= 320, JSON.stringify(menu));
  } finally { await close(); }
});

test("「入力の特徴」はどこにもなく、#attributes は編集中なら編集画面、そうでなければフィードへ転送される", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed", { user: "alice" });
    for (const view of ["feed", "documents", "account", "recovery"]) {
      await page.evaluate(view => { location.hash = `#${view}`; }, view);
      await page.locator(`[data-view="${view}"]`).waitFor({ state: "visible" });
      strictEqual(await page.getByText("入力の特徴").count(), 0, view);
      strictEqual(await page.locator('[aria-label*="入力の特徴"], [data-view-button="attributes"], [data-view="attributes"]').count(), 0, view);
    }
    // 未編集：フィードへ。履歴は URL の書き換え（replaceState）で、増やさない。
    await page.evaluate(() => { location.hash = "#attributes"; });
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#feed");
    await open("attributes", { user: "alice" });
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#feed");
    // 編集中：その編集画面へ戻り、未保存の本文も残る。
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    await page.getByLabel("本文").fill("編集中の本文");
    await page.getByRole("button", { name: "フィード", exact: true }).click();
    const before = await page.evaluate(() => history.length);
    await page.evaluate(() => { location.hash = "#attributes"; });
    await page.waitForFunction(() => location.hash === "#documents");
    strictEqual(await page.getByLabel("本文").inputValue(), "編集中の本文");
    strictEqual(await page.evaluate(() => history.length), before + 1);
    // ブラウザの戻る・進むでも、編集中の記事は閉じない。
    await page.goBack();
    await page.goForward();
    strictEqual(await page.getByLabel("本文").inputValue(), "編集中の本文");
  } finally { await close(); }
});

test("ログイン中のアカウントのメニュー：開閉・Esc・外側・Tab・キーボード操作・復元画面・ログアウト", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed", { user: "alice" });
    const button = account(page);
    const menu = page.locator("[data-account-menu]");
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    strictEqual(await button.getAttribute("aria-controls"), "account-menu");
    strictEqual(await button.getAttribute("aria-haspopup"), null);
    strictEqual(await menu.isVisible(), false);
    await button.click();
    strictEqual(await button.getAttribute("aria-expanded"), "true");
    strictEqual(await menu.locator("li:not([hidden])").count(), 3);
    // 項目はアイコンと文字の両方を持つ（ARIA の menu ロールではなく、リストの中のボタン）。
    strictEqual(await menu.getAttribute("role"), null);
    deepStrictEqual(await menu.locator("[data-account-item]").evaluateAll(items => items.map(item => ({
      text: item.textContent.trim(), icon: item.querySelector('svg[aria-hidden="true"]') !== null,
    }))), [{ text: "アカウント設定", icon: true }, { text: "削除した記事", icon: true }, { text: "ログアウト", icon: true }]);
    // ボタンをもう一度押すと閉じる。
    await button.click();
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    // Esc で閉じて、フォーカスをボタンに戻す。
    await button.click();
    await menuItem(page, "account").focus();
    await page.keyboard.press("Escape");
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    strictEqual(await active(page), "アカウント");
    // 外側を押すと閉じる。何もない所を押したときはボタンへ、ほかの入力欄を押したときはその欄にフォーカスを残す。
    await button.click();
    await menuItem(page, "account").focus();
    await page.mouse.click(4, 600);
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    strictEqual(await active(page), "アカウント");
    await button.click();
    await page.locator("#article-search").click();
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    strictEqual(await active(page), "article-search");
    // Tab でメニューの外へフォーカスが出たら閉じる。
    await button.click();
    await page.keyboard.press("Tab");
    strictEqual(await active(page), "アカウント設定");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    strictEqual(await button.getAttribute("aria-expanded"), "true");
    await page.keyboard.press("Tab");
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    strictEqual(await active(page), "article-search");
    // 項目を選ぶと閉じる。「アカウント設定」で設定の画面が開く。
    await button.click();
    await menuItem(page, "account").click();
    strictEqual(await button.getAttribute("aria-expanded"), "false");
    await page.getByRole("heading", { name: "アカウント設定", level: 2 }).waitFor();
    strictEqual(await button.getAttribute("aria-current"), "page");

    // キーボードだけ：開く（Enter）→ 項目へ（Tab）→ 選ぶ（Enter）。復元画面にパンくずがあり、一覧がすぐ読み込まれる。
    await open("feed", { user: "alice" });
    await button.focus();
    await page.keyboard.press("Enter");
    strictEqual(await button.getAttribute("aria-expanded"), "true");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    strictEqual(await page.evaluate(() => document.activeElement.textContent.trim()), "削除した記事");
    await page.keyboard.press("Enter");
    const crumbs = page.getByRole("navigation", { name: "現在地" });
    await crumbs.waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#recovery");
    strictEqual((await crumbs.locator("li").allTextContents()).join(" "), "アカウント 削除した記事");
    strictEqual(await crumbs.locator('li[aria-current="page"]').textContent(), "削除した記事");
    strictEqual(await crumbs.getByRole("link", { name: "アカウント", exact: true }).getAttribute("href"), "#account");
    await page.getByRole("heading", { name: "削除した記事", level: 2 }).waitFor();
    await page.getByRole("button", { name: "「古いメモ」を復元" }).waitFor();
    strictEqual(await page.getByRole("button", { name: "削除した文書を表示" }).count(), 0);
    // 復元したら通常の一覧にも戻る。
    await page.getByRole("button", { name: "「古いメモ」を復元" }).click();
    await page.getByText("記事を復元しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.locator("[data-documents]").getByText("古いメモ", { exact: true }).first().waitFor();
    // 「アカウント」のリンクでアカウント設定へ戻る。
    await button.click();
    await menuItem(page, "recovery").click();
    await crumbs.getByRole("link", { name: "アカウント", exact: true }).click();
    await page.getByRole("heading", { name: "アカウント設定", level: 2 }).waitFor();

    // メニューの「ログアウト」でログアウトできる。
    await button.click();
    await menuItem(page, "logout").click();
    await page.getByRole("button", { name: "アカウントを作成する" }).waitFor();
    strictEqual(await button.getAttribute("aria-expanded"), null);
  } finally { await close(); }
});

test("未ログイン：アカウントのボタンでログイン画面が開き、メニューもヘッダーの「削除した記事」「共有」もない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    const button = account(page);
    strictEqual(await button.getAttribute("aria-expanded"), null);
    strictEqual(await button.getAttribute("aria-controls"), null);
    await button.click();
    await page.getByRole("button", { name: "アカウントを作成する" }).waitFor();
    await page.getByRole("button", { name: "ログイン", exact: true }).waitFor();
    // 未ログインの画面の見出しは「ログイン」（「アカウント設定」はログイン中だけ）。
    await page.getByRole("heading", { name: "ログイン", level: 2, exact: true }).waitFor();
    strictEqual(await page.getByRole("heading", { name: "アカウント設定", level: 2 }).count(), 0);
    strictEqual(await page.locator("[data-account-menu]").isVisible(), false);
    const header = page.locator(".app-header");
    for (const name of ["削除した記事", "削除した文書", "共有", "入力の特徴"]) strictEqual(await header.getByRole("button", { name }).count(), 0, name);
    // 未ログインで #recovery を開くと、今までどおりログイン画面へ。
    await open("recovery");
    await page.getByRole("button", { name: "アカウントを作成する" }).waitFor();
    strictEqual(await page.getByRole("button", { name: "削除した文書を表示" }).count(), 0);
  } finally { await close(); }
});

test("編集中の記事へ、フィードやアカウント設定から「記事を書く」で戻れる（未保存の変更のまま・確認なし）", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    // アプリ内の確認ダイアログが開いていないことを確かめる。
    const noConfirm = async message => strictEqual(await confirmDialogOf(page).count(), 0, message);
    await open("feed", { user: "alice" });
    const write = page.getByRole("button", { name: "記事を書く", exact: true });
    await write.click();
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    const field = page.getByLabel("本文");
    const original = await field.inputValue();
    await field.fill(`${original}\n追記した一行`);
    await page.getByText("未保存の変更があります。", { exact: true }).waitFor();
    const edited = await field.inputValue();
    // フィードのアイコンから「記事を書く」へ。
    await page.getByRole("button", { name: "フィード", exact: true }).click();
    strictEqual(await field.isVisible(), false);
    await write.click();
    strictEqual(await field.inputValue(), edited);
    strictEqual(await page.getByLabel("タイトル", { exact: true }).inputValue(), "朝の散歩");
    await page.getByText("未保存の変更があります。", { exact: true }).waitFor();
    // アカウント設定からも。
    await account(page).click();
    await menuItem(page, "account").click();
    strictEqual(await field.isVisible(), false);
    await write.click();
    strictEqual(await field.inputValue(), edited);
    // 公開記事のページからも。
    await page.getByRole("button", { name: "フィード", exact: true }).click();
    await page.getByText("はじめての投稿", { exact: true }).first().click();
    await page.getByRole("heading", { name: "はじめての投稿" }).first().waitFor();
    await write.click();
    strictEqual(await field.inputValue(), edited);
    await noConfirm("別の画面から戻るときは確認を出さない");

    // 編集画面で「記事を書く」を押すと「← 記事一覧へ戻る」と同じ動作：未保存なら破棄の確認、キャンセルなら編集画面に残る。
    await write.click();
    await answerConfirm(page, "cancel", DISCARD);
    strictEqual(await field.inputValue(), edited);
    // 承認すると一覧へ戻る。
    await write.click();
    await answerConfirm(page, "ok", DISCARD);
    await page.getByRole("button", { name: "新規作成" }).waitFor();
    strictEqual(await field.count(), 0);
    // 未保存の変更がないときは、確認なしで一覧に戻る。
    await page.locator("[data-documents]").getByText("朝の散歩", { exact: true }).first().click();
    await field.waitFor();
    await write.click();
    await page.getByRole("button", { name: "新規作成" }).waitFor();
    await noConfirm("未保存の変更がなければ確認しない");
    // 一覧を開いているだけ（編集していない）の状態で別の画面から戻っても、一覧が出る。
    await page.getByRole("button", { name: "フィード", exact: true }).click();
    await write.click();
    await page.getByRole("button", { name: "新規作成" }).waitFor();
  } finally { await close(); }
});

test("ナビのアイコンのボタン：名前・SVG・大きさ・ツールチップ・現在のページの示し方", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("feed", { user: "alice" });
    const buttons = [["feed", "フィード"], ["documents", "記事を書く"], ["account", "アカウント"]];
    for (const [view, label] of buttons) {
      const button = page.locator(`[data-view-button="${view}"]`);
      strictEqual(await button.getAttribute("aria-label"), label);
      strictEqual((await button.textContent()).trim(), "", `${label}: 見える文字がない`);
      const svg = button.locator("svg");
      strictEqual(await svg.count(), 1);
      strictEqual(await svg.getAttribute("aria-hidden"), "true");
      strictEqual(await svg.getAttribute("focusable"), "false");
      strictEqual(await svg.getAttribute("viewBox"), "0 0 24 24");
      strictEqual(await svg.getAttribute("stroke"), "currentColor");
      strictEqual(await svg.getAttribute("fill"), "none");
      const box = await button.boundingBox();
      ok(box.width >= 44 && box.height >= 44, `${label}: ${box.width}x${box.height}`);
      // ホバーでツールチップ（aria-label と同じ文字）が出る。
      const tooltip = () => button.evaluate(element => { const style = getComputedStyle(element, "::after"); return { content: style.content, visibility: style.visibility, opacity: style.opacity }; });
      await page.mouse.move(2, 2);
      strictEqual((await tooltip()).visibility, "hidden", `${label}: 何もしていないときは出ない`);
      await button.hover();
      await page.waitForTimeout(250);
      deepStrictEqual(await tooltip(), { content: `"${label}"`, visibility: "visible", opacity: "1" }, `${label}: ホバー`);
    }
    // キーボードのフォーカスでも出る。フォーカスリングははっきり見える（太さ 3px の枠線）。
    await page.mouse.move(2, 2);
    await page.locator(".app-header h1 a").focus();
    await page.keyboard.press("Tab");
    const feed = page.locator('[data-view-button="feed"]');
    strictEqual(await active(page), "フィード");
    await page.waitForTimeout(250);
    deepStrictEqual(await feed.evaluate(element => { const style = getComputedStyle(element, "::after"); return { content: style.content, visibility: style.visibility, outline: getComputedStyle(element).outlineWidth }; }),
      { content: '"フィード"', visibility: "visible", outline: "3px" });
    // フォーカスリングの色は背景に対して 3:1 以上。
    const ring = await feed.evaluate(element => [getComputedStyle(element).outlineColor, getComputedStyle(document.body).backgroundColor]);
    const luminance = color => { const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(v => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [a, b] = ring.map(luminance).sort((x, y) => y - x);
    ok((a + 0.05) / (b + 0.05) >= 3, `フォーカスリングのコントラスト ${ring}`);
    // Esc でツールチップが消え、フォーカスが動くと戻る（WCAG 1.4.13）。
    await page.keyboard.press("Escape");
    strictEqual(await feed.evaluate(element => getComputedStyle(element, "::after").visibility), "hidden");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(250);
    strictEqual(await feed.evaluate(element => getComputedStyle(element, "::after").visibility), "visible");

    // 現在のページは aria-current と控えめな背景（濃い緑の塗りつぶしにしない）。
    for (const [view] of buttons) {
      await page.evaluate(view => { location.hash = `#${view}`; }, view);
      await page.locator(`[data-view="${view}"]`).waitFor({ state: "visible" });
      for (const [other] of buttons) {
        const current = await page.locator(`[data-view-button="${other}"]`).getAttribute("aria-current");
        strictEqual(current, other === view ? "page" : null, `${view} のとき ${other}`);
      }
      const background = await page.locator(`[data-view-button="${view}"]`).evaluate(element => getComputedStyle(element).backgroundColor);
      const [r, g, b] = background.match(/\d+/g).map(Number);
      ok(r + g + b > 600, `${view}: 背景 ${background} は淡い色`);
    }
  } finally { await close(); }
});

test("検索：広い幅では右端の欄と虫めがね、狭い幅では虫めがねから開いて Enter で検索・Esc で閉じる", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    // 1440：検索欄が右端にあり、Enter で検索結果が出る。「検索」の文字のボタンはない。
    await page.setViewportSize({ width: 1440, height: 900 });
    await open("feed");
    const input = page.getByLabel("記事検索");
    strictEqual(await input.getAttribute("type"), "search");
    strictEqual(await page.locator("[data-search-toggle]").isVisible(), false);
    const header = await page.locator(".app-header").boundingBox();
    const submit = page.locator("[data-search-submit]");
    strictEqual(await submit.getAttribute("aria-label"), "検索");
    strictEqual((await submit.textContent()).trim(), "");
    strictEqual(await submit.locator('svg[aria-hidden="true"]').count(), 1);
    const submitBox = await submit.boundingBox();
    ok(Math.abs(header.x + header.width - (submitBox.x + submitBox.width)) <= 2, "検索の送信ボタンがヘッダーの右端にある");
    const navRight = await account(page).evaluate(element => element.getBoundingClientRect().right);
    ok((await input.boundingBox()).x > navRight, "検索欄はナビのアイコンの右");
    await input.fill("散歩");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "「散歩」の検索結果" }).waitFor();
    await page.getByText("朝の散歩", { exact: true }).first().waitFor();
    // 虫めがねのボタンでも検索できる。
    await input.fill("読書");
    await submit.click();
    await page.getByRole("heading", { name: "「読書」の検索結果" }).waitFor();

    // 390：虫めがねだけがあり、押すと検索欄が開いてフォーカスが移る。ヘッダーは 2 行にならない。
    await page.setViewportSize({ width: 390, height: 844 });
    await open("feed");
    const toggle = page.locator("[data-search-toggle]");
    strictEqual(await input.isVisible(), false);
    strictEqual(await toggle.getAttribute("aria-label"), "検索");
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    strictEqual(await toggle.getAttribute("aria-controls"), "header-search");
    const closed = await page.locator(".app-header").boundingBox();
    await toggle.click();
    strictEqual(await toggle.getAttribute("aria-expanded"), "true");
    await input.waitFor();
    strictEqual(await active(page), "article-search");
    strictEqual((await page.locator(".app-header").boundingBox()).height, closed.height);
    strictEqual(await noHorizontalScroll(page), true);
    // 検索欄を開いている間、帯の下のロゴやナビには Tab で移らない。
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    strictEqual(await active(page), "検索を閉じる");
    // 閉じるボタンから Tab で外へ出ると検索欄は閉じる。開き直して続ける。
    await page.keyboard.press("Tab");
    ok(!["フィード", "記事を書く", "アカウント"].includes(await active(page)));
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    await toggle.click();
    await input.waitFor();
    await input.fill("散歩");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "「散歩」の検索結果" }).waitFor();
    // 検索したら閉じ、フォーカスは虫めがねのボタンへ戻る。
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    strictEqual(await input.isVisible(), false);
    strictEqual(await active(page), "検索");
    // Esc で閉じ、フォーカスが戻る。
    await toggle.click();
    await input.waitFor();
    await page.keyboard.press("Escape");
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    strictEqual(await input.isVisible(), false);
    strictEqual(await active(page), "検索");
    // 閉じるボタンでも閉じる。
    await toggle.click();
    await page.getByRole("button", { name: "検索を閉じる" }).click();
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    strictEqual(await active(page), "検索");
  } finally { await close(); }
});

test("画面を戻る・進むで切り替えても、開いたアカウントのメニューが残らない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed", { user: "alice" });
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await account(page).click();
    strictEqual(await account(page).getAttribute("aria-expanded"), "true");
    await page.goBack();
    await page.locator('[data-view="feed"]').waitFor({ state: "visible" });
    strictEqual(await account(page).getAttribute("aria-expanded"), "false");
    strictEqual(await page.locator("[data-account-menu]").isHidden(), true);
    await account(page).click();
    await page.goForward();
    await page.locator('[data-view="documents"]').waitFor({ state: "visible" });
    strictEqual(await account(page).getAttribute("aria-expanded"), "false");
  } finally { await close(); }
});

test("狭い幅の検索欄は、Tab で外へ出ても、幅を広げても開いたまま残らない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 390, height: 844 } });
  try {
    await open("feed");
    const toggle = page.locator("[data-search-toggle]");
    const opened = () => page.locator(".app-header").evaluate(element => element.hasAttribute("data-search-open"));
    await toggle.click();
    strictEqual(await opened(), true);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    strictEqual(await opened(), false);
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    // 広げて戻しても、開いた状態は残らない。
    await toggle.click();
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForFunction(() => !document.querySelector(".app-header").hasAttribute("data-search-open"), null, { timeout: 3000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await toggle.click();
    strictEqual(await opened(), true);
  } finally { await close(); }
});

test("ログアウトすると URL も #account にそろう", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "新規作成" }).waitFor();
    await account(page).click();
    await menuItem(page, "logout").click();
    await page.getByRole("button", { name: "アカウントを作成する" }).waitFor();
    strictEqual(await page.evaluate(() => location.hash), "#account");
  } finally { await close(); }
});

test("復元画面：読み込みや復元に失敗したら再試行のボタンが出て、押すと読み込まれる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed", { user: "alice" });
    const fail = value => page.evaluate(value => { if (value) sessionStorage.setItem("tenote-fake-api-failures", value); else sessionStorage.removeItem("tenote-fake-api-failures"); }, value);
    const retry = page.getByRole("button", { name: "再試行" });
    await fail("deleted-list");
    await account(page).click();
    await menuItem(page, "recovery").click();
    await retry.waitFor();
    await page.getByText("削除した記事を読み込めませんでした。").waitFor();
    await fail(null);
    await retry.click();
    await page.getByRole("button", { name: "「古いメモ」を復元" }).waitFor();
    strictEqual(await retry.isHidden(), true);
    // 復元の競合でも再試行のボタンが出て、押すと一覧を読み込み直す。
    await fail("restore-conflict");
    await page.getByRole("button", { name: "「古いメモ」を復元" }).click();
    await page.getByText("期限切れか別の操作で記事が変更されました。一覧を更新してください。").waitFor();
    await retry.waitFor();
    await fail(null);
    await retry.click();
    await page.getByRole("button", { name: "「古いメモ」を復元" }).waitFor();
    strictEqual(await retry.isHidden(), true);
  } finally { await close(); }
});
