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
  editor: { hash: "documents", user: "alice", async run(page) { await openEditor(page, "朝の散歩"); } },
  preview: { hash: "documents", user: "alice", async run(page) {
    await openEditor(page, "朝の散歩");
    await page.getByRole("button", { name: /プレビュー/ }).first().click();
  } },
  sharing: { hash: "documents", user: "alice", async run(page) { await page.getByRole("button", { name: "「朝の散歩」を共有" }).first().click(); } },
  recovery: { hash: "recovery", user: "alice", async run(page) { await clickIfVisible(page.getByRole("button", { name: /削除した(文書|記事)を表示/ })); } },
};

await mkdir(outDir, { recursive: true });
for (const viewport of viewports) {
  const app = await openHttpApp(null, { viewport: { width: viewport.width, height: viewport.height } });
  try {
    for (const [name, scene] of Object.entries(scenes)) {
      if (only.length && !only.includes(name)) continue;
      const page = await app.context.newPage();
      try {
        await app.open(scene.hash, { user: scene.user ?? null }, page);
        await settle(page);
        if (scene.run) { await scene.run(page); await settle(page); }
        await page.screenshot({ path: join(outDir, `${name}-${viewport.name}.png`) });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        console.log(`${name}-${viewport.name}.png${overflow > 0 ? `（横方向に ${overflow}px はみ出し）` : ""}`);
      } catch (error) {
        console.log(`${name}-${viewport.name}: 撮影できませんでした（${error.message.split("\n")[0]}）`);
      } finally { await page.close(); }
    }
  } finally { await app.close(); }
}
