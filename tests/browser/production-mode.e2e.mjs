import { test } from "node:test";
import { ok, strictEqual } from "node:assert";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";

test("本番と同じ設定（HTTP API 版・focusMode 有効）で、フィード・記事・ログイン後の執筆画面を開ける", { timeout: 60000 }, async t => {
  const { page, open, apiState, close } = await openHttpApp(t);
  try {
    await open("feed");
    await page.getByText("朝の散歩", { exact: true }).first().waitFor();
    await page.getByText("はじめての投稿", { exact: true }).first().waitFor();
    await open(`article=${SAMPLE.walk}`);
    await page.getByRole("heading", { name: "朝の散歩" }).first().waitFor();
    await open("documents", { user: "alice" });
    await page.locator("[data-documents]").getByText("週末の計画", { exact: true }).first().click();
    strictEqual(await page.getByLabel("本文").first().inputValue(), "- 土曜：図書館\n- 日曜：買い物");
    await page.getByLabel("本文").first().fill("- 土曜：図書館\n- 日曜：買い物\n- 月曜：散歩");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    const state = await apiState();
    ok(state.documents[SAMPLE.plan].document.text.endsWith("月曜：散歩"));
    strictEqual(state.documents[SAMPLE.plan].version, "2");
  } finally { await close(); }
});
