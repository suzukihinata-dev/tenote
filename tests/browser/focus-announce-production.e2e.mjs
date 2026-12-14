import { test } from "node:test";
import { ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";

// 操作の後にフォーカスが body に落ちず、画面の変化が読み上げられることを確かめる（R1-067）。
// 本番と同じ設定（HTTP API 版・focusMode 有効）で、通信は模擬 API。

/** フォーカスのある要素を「タグ名:名前」で返す（名前は aria-label、なければ文字）。 */
const focused = page => page.evaluate(() => {
  const element = document.activeElement;
  return `${element?.tagName}:${element?.getAttribute("aria-label") ?? element?.textContent?.trim() ?? ""}`;
});
const statusTexts = page => page.evaluate(() => Array.from(document.querySelectorAll('[role="status"]'))
  .filter(element => !element.closest("[hidden]") && element.textContent.trim()).map(element => element.textContent.trim()));

const signIn = async page => {
  await page.getByLabel("ユーザー名", { exact: true }).fill("alice");
  await page.getByLabel("パスワード", { exact: true }).fill(SAMPLE.password);
  await page.getByLabel("パスワード", { exact: true }).press("Enter");
};

test("「記事を書く」から Enter でログインすると「新規作成」にフォーカスが移り、ログインしたことが読み上げられる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.getByRole("button", { name: "記事を書く" }).click();
    await signIn(page);
    await page.locator("[data-create]").waitFor();
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-create"));
    // 画面の外の告知の領域（見える状態の文ではなく、visually-hidden の role=status）で読み上げる。
    await page.waitForFunction(() => document.querySelector("[data-app-announcer]")?.textContent === "ログインしました。");
  } finally { await close(); }
});

test("アカウントの画面でログインすると見出しへ、ログアウトするとユーザー名の欄へフォーカスが移る", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("account");
    await signIn(page);
    await page.getByRole("heading", { name: "アカウント設定" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "status-title");
    ok((await statusTexts(page)).includes("ログインしました。"));
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await page.getByRole("heading", { name: "ログイン" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("autocomplete") === "username");
    strictEqual(await focused(page), "INPUT:");
  } finally { await close(); }
});

test("共有のダイアログで「共有リンクを作成」を Enter で押すと、作った URL の欄にフォーカスが移る", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("documents", { user: "alice" });
    await page.getByRole("button", { name: "「週末の計画」を共有" }).click();
    const dialog = page.getByRole("dialog", { name: "「週末の計画」の共有" });
    await dialog.getByText("共有リンクはありません。", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "共有リンクを作成" }).focus();
    await page.keyboard.press("Enter");
    await dialog.getByText(/共有リンクを作成しました/).waitFor();
    strictEqual(await page.evaluate(() => document.activeElement?.hasAttribute("data-share-url")), true);
    // 欄は選択された状態なので、そのままコピーできる。
    strictEqual(await page.evaluate(() => { const field = document.activeElement; return field.selectionEnd - field.selectionStart === field.value.length; }), true);
  } finally { await close(); }
});

test("削除した記事：「復元」と「再試行」の後にフォーカスが body に落ちない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("recovery", { user: "alice" });
    const restore = page.getByRole("button", { name: "「古いメモ」を復元" });
    await restore.focus();
    await page.keyboard.press("Enter");
    await page.getByText("記事を復元しました。", { exact: true }).waitFor();
    // 復元できる記事がなくなったので、画面の見出しへ移る。
    strictEqual(await focused(page), "H2:削除した記事");
    // 一覧の読み込みに失敗したときの「再試行」も、成功した後に見出しへ移る。
    await page.evaluate(() => sessionStorage.setItem("tenote-fake-api-failures", "deleted-list"));
    await page.getByRole("link", { name: "アカウント" }).click();
    await page.evaluate(() => { location.hash = "#recovery"; });
    const retry = page.getByRole("button", { name: "再試行" });
    await retry.waitFor();
    await page.evaluate(() => sessionStorage.removeItem("tenote-fake-api-failures"));
    await retry.focus();
    await page.keyboard.press("Enter");
    await page.getByText("復元できる記事はありません。", { exact: true }).waitFor();
    strictEqual(await focused(page), "H2:削除した記事");
  } finally { await close(); }
});

test("記事から「← フィードへ戻る」を Enter で押すと、フィードの見出しにフォーカスが移る", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open(`article=${SAMPLE.walk}`);
    const back = page.getByRole("link", { name: "← フィードへ戻る" });
    await back.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    strictEqual(await focused(page), "H2:みんなの記事");
    // ブラウザーの戻る・進むでも、隠れた記事の中にフォーカスを残さない（記事を開き直すとタイトルへ、フィードへ進むと見出しへ）。
    await page.goBack();
    await page.waitForFunction(() => document.activeElement?.classList.contains("article-title"));
    await page.goForward();
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    strictEqual(await focused(page), "H2:みんなの記事");
  } finally { await close(); }
});

test("検索結果やタグの絞り込みで記事が見つかったとき、件数を読み上げる", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.getByRole("searchbox", { name: "記事検索" }).fill("散歩");
    await page.getByRole("searchbox", { name: "記事検索" }).press("Enter");
    await page.getByRole("heading", { name: "「散歩」の検索結果" }).waitFor();
    await page.waitForFunction(() => /^\d+件の記事が見つかりました/.test(document.querySelector("[data-feed-status]")?.textContent ?? ""));
    // 絞り込みのない一覧では件数を出さない（読み込むたびに読み上げない）。
    await page.getByRole("button", { name: "すべての記事" }).click();
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    await page.waitForFunction(() => document.querySelector("[data-feed-status]")?.textContent === "");
  } finally { await close(); }
});

test("プロフィールを保存した後、保存のボタンにフォーカスが戻り、削除のフォームを開くと古い「保存しました。」は消える", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    await open("account", { user: "alice" });
    const save = page.getByRole("button", { name: "プロフィールを保存" });
    await page.getByLabel("表示名").fill("ありす");
    await save.focus();
    await page.keyboard.press("Enter");
    await page.getByText("保存しました。", { exact: true }).waitFor();
    strictEqual(await focused(page), "BUTTON:プロフィールを保存");
    await page.getByRole("button", { name: "アカウント削除へ進む" }).click();
    strictEqual(await page.getByText("保存しました。", { exact: true }).count(), 0);
  } finally { await close(); }
});
