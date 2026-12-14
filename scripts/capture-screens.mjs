// 画面確認用のスクリーンショットを撮る。本番と同じ設定（HTTP API 版・focusMode 有効）で、通信だけを模擬 API に置き換える。
// 使い方: node scripts/capture-screens.mjs <出力先> [場面名...]
// 既定で 1440×900 と 390×844 の両方を撮る。Neon や実サーバーには接続しない。
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openHttpApp, SAMPLE } from "../tests/browser/http-app-harness.mjs";

const [outDir, ...only] = process.argv.slice(2);
if (!outDir) { console.error("出力先を指定してください。"); process.exit(1); }
const viewports = [{ name: "1440", width: 1440, height: 900 }, { name: "390", width: 390, height: 844 }];
const settle = page => page.waitForTimeout(500);
const clickIfVisible = async locator => { if (await locator.count() && await locator.first().isVisible()) await locator.first().click(); };
const openEditor = async (page, title) => {
  await page.locator("[data-documents]").getByText(title, { exact: true }).first().click();
  await page.getByLabel("本文").first().waitFor();
};

/** 場面ごとの操作。旧画面と新画面のどちらでも動くよう、表示名と URL で操作する。 */
const scenes = {
  feed: { hash: "feed" },
  "feed-card-focus": { hash: "feed", async run(page) { await page.locator(".article-card__link").first().focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); } },
  "feed-card-hover": { hash: "feed", async run(page) { const box = await page.locator(".article-card").first().boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(300); } },
  "feed-tag": { hash: "feed", async run(page) { await page.locator("[data-feed-tags], .feed-sidebar").getByText("#日記", { exact: true }).first().click(); } },
  article: { hash: `article=${SAMPLE.walk}` },
  "article-colored": { hash: `article=${SAMPLE.walk}`, async run(page) {
    await clickIfVisible(page.getByRole("switch"));
    await clickIfVisible(page.getByText("入力の特徴を見る", { exact: true }));
  } },
  "article-details": { hash: `article=${SAMPLE.walk}`, async run(page) {
    await clickIfVisible(page.getByRole("switch"));
    await clickIfVisible(page.getByRole("button", { name: /^詳しく/ }));
  } },
  shared: { hash: `share=${SAMPLE.shareToken}` },
  login: { hash: "account" },
  "write-logged-out": { hash: "documents" },
  account: { hash: "account", user: "alice" },
  "account-menu": { hash: "feed", user: "alice", async run(page) { await clickIfVisible(page.locator("[data-account-menu-button]")); } },
  list: { hash: "documents", user: "alice" },
  // 空の一覧（空の文言の下に「新規作成」）と、削除の確認中の行（確認中だけ2行になる）。
  "list-empty": { hash: "documents", user: "alice", seed: "empty" },
  "list-delete": { hash: "documents", user: "alice", async run(page) { await page.getByRole("button", { name: "「週末の計画」を削除" }).click(); } },
  editor: { hash: "documents", user: "alice", async run(page) { await openEditor(page, "朝の散歩"); } },
  preview: { hash: "documents", user: "alice", async run(page) {
    await openEditor(page, "朝の散歩");
    await page.getByRole("button", { name: "プレビュー", exact: true }).first().click();
  } },
  // 公開設定のパネルと「…」のメニュー（どちらもツールバーのボタンから開く）。
  "publish-panel": { hash: "documents", user: "alice", async run(page) {
    await openEditor(page, "朝の散歩");
    await page.getByRole("button", { name: "公開設定" }).click();
  } },
  "more-menu": { hash: "documents", user: "alice", async run(page) {
    await openEditor(page, "朝の散歩");
    await page.getByRole("button", { name: "その他" }).click();
  } },
  // 共有はダイアログ（一覧の共有アイコンから開く）。開いた直後と、共有リンクを作成した後を撮る。
  sharing: { hash: "documents", user: "alice", async run(page) { await page.getByRole("button", { name: "「朝の散歩」を共有" }).first().click(); } },
  "share-dialog": { hash: "documents", user: "alice", async run(page) {
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).first().click();
    await page.getByRole("button", { name: "共有リンクを作成" }).click();
    await page.getByLabel("共有 URL（この画面で控えてください）").waitFor();
  } },
  // ブラウザー標準の confirm() の代わりのアプリ内の確認ダイアログ（未保存の変更を破棄する確認）。
  "confirm-dialog": { hash: "documents", user: "alice", async run(page) {
    await openEditor(page, "朝の散歩");
    await page.getByLabel("本文", { exact: true }).first().fill("書き換えた本文");
    await page.getByRole("button", { name: "記事一覧へ戻る" }).click();
    await page.locator("dialog[data-confirm-dialog]").waitFor();
  } },
  // 復元画面は開いたらすぐ一覧を読み込むので、操作はいらない。
  recovery: { hash: "recovery", user: "alice" },
  // 狭い幅では虫めがねで検索欄を開く（広い幅は常に出ている）。どちらも言葉を入れて撮る。
  "search-open": { hash: "feed", async run(page) {
    await clickIfVisible(page.locator("[data-search-toggle]"));
    await page.getByLabel("記事検索").fill("散歩");
  } },
};

await mkdir(outDir, { recursive: true });
for (const viewport of viewports) {
  const app = await openHttpApp(null, { viewport: { width: viewport.width, height: viewport.height } });
  try {
    for (const [name, scene] of Object.entries(scenes)) {
      if (only.length && !only.includes(name)) continue;
      const page = await app.context.newPage();
      try {
        await app.open(scene.hash, { user: scene.user ?? null, ...(scene.seed ? { seed: scene.seed } : {}) }, page);
        await settle(page);
        if (scene.run) { await scene.run(page); await settle(page); }
        // 押した位置にポインターが残ると、ホバーのツールチップが写り込むので、撮る前に端へ外す。
        await page.mouse.move(0, page.viewportSize().height - 1);
        await page.screenshot({ path: join(outDir, `${name}-${viewport.name}.png`) });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        console.log(`${name}-${viewport.name}.png${overflow > 0 ? `（横方向に ${overflow}px はみ出し）` : ""}`);
      } catch (error) {
        console.log(`${name}-${viewport.name}: 撮影できませんでした（${error.message.split("\n")[0]}）`);
      } finally { await page.close(); }
    }
  } finally { await app.close(); }
}
