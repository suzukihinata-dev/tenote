import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const candidates = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
const executablePath = candidates.find((candidate) => existsSync(candidate));

test("実ブラウザで保存・再読み込み・再試行・削除を確認する", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const server = await createServer({ configFile: false, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    const address = server.httpServer.address();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ブラウザ: Chromium ${browser.version()}`);
    const context = await browser.newContext();
    const page = await context.newPage();
    const url = `http://127.0.0.1:${address.port}/tests/browser/workspace.html`;
    await page.goto(url);
    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("タイトル").fill("最初の文書");
    await page.getByLabel("本文").fill("本文一行目\n二行目");

    // IndexedDB の最初の open だけ失敗させ、保存結果と再試行を確認する。
    await page.evaluate(() => {
      const original = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        IDBFactory.prototype.open = original;
        throw new Error("テスト用の保存失敗");
      };
    });
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存できませんでした。保存を押して再試行してください。").waitFor();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。").waitFor();

    await page.reload();
    await page.getByRole("button", { name: "最初の文書", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "本文一行目\n二行目");
    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("タイトル").fill("二つ目の文書");
    await page.getByLabel("本文").fill("もう一つの本文");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。").waitFor();
    await page.getByRole("button", { name: "「最初の文書」を削除" }).click();
    await page.getByRole("button", { name: "キャンセル" }).click();
    strictEqual(await page.getByRole("button", { name: "最初の文書", exact: true }).count(), 1);
    await page.getByRole("button", { name: "「最初の文書」を削除" }).click();
    await page.getByRole("button", { name: "削除する", exact: true }).click();
    await page.getByRole("button", { name: "最初の文書", exact: true }).waitFor({ state: "detached" });
    await page.reload();
    strictEqual(await page.getByRole("button", { name: "最初の文書", exact: true }).count(), 0);
    await page.getByRole("button", { name: "二つ目の文書", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "もう一つの本文");

    // 検証画面の仮入力欄は属性を扱わないため、保存部品を直接実ブラウザで確認する。
    await page.evaluate(async () => {
      const { IndexedDbDocumentRepository } = await import("/src/infrastructure/indexeddb-document-repository.ts");
      const repo = new IndexedDbDocumentRepository("tenote-attributes-browser-test");
      const document = { id: "attributes", title: "属性", text: "あ😀", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
        { start: 0, end: 1, kind: "typed", speed: "fast" }, { start: 1, end: 3, kind: "pasted", speed: "unknown" },
      ] };
      const saved = await repo.save(document);
      if (!saved.ok) throw new Error(`保存失敗: ${saved.error}`);
    });
    await page.reload();
    const restored = await page.evaluate(async () => {
      const { IndexedDbDocumentRepository } = await import("/src/infrastructure/indexeddb-document-repository.ts");
      return await new IndexedDbDocumentRepository("tenote-attributes-browser-test").get("attributes");
    });
    strictEqual(restored.ok, true);
    deepStrictEqual(restored.value.spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" }, { start: 1, end: 3, kind: "pasted", speed: "unknown" },
    ]);

    // 同じ保存領域を使う2タブで、古い文書からの保存を拒否する。
    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("タイトル").fill("競合検証");
    await page.getByLabel("本文").fill("初期");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。").waitFor();
    const second = await context.newPage();
    await second.goto(url);
    await second.getByRole("button", { name: "競合検証", exact: true }).click();
    await page.getByLabel("本文").fill("先に保存した内容");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。").waitFor();
    await second.getByRole("button", { name: "「競合検証」を削除" }).click();
    await second.getByRole("button", { name: "削除する", exact: true }).click();
    await second.getByText(/別の場所で記事が変更または削除されたため、削除しませんでした/).waitFor();
    await second.getByRole("button", { name: "一覧を再読み込み" }).click();
    await second.getByRole("button", { name: "競合検証", exact: true }).waitFor();
    await second.getByLabel("本文").fill("後からの未保存の内容");
    await second.getByRole("button", { name: "保存", exact: true }).click();
    await second.getByText(/別の場所で記事が変更または削除されたため保存できません/).waitFor();
    strictEqual(await second.getByLabel("本文").inputValue(), "後からの未保存の内容");
    await second.getByLabel("本文").fill("さらに編集した未保存の内容");
    await second.getByText(/別の場所で記事が変更または削除されたため保存できません/).waitFor();
    await second.getByRole("button", { name: "保存", exact: true }).click();
    await second.getByText(/別の場所で記事が変更または削除されたため保存できません/).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "競合検証", exact: true }).click();
    strictEqual(await page.getByLabel("本文").inputValue(), "先に保存した内容");
    strictEqual(await second.getByLabel("本文").inputValue(), "さらに編集した未保存の内容");
    await page.getByRole("button", { name: "「競合検証」を削除" }).click();
    await page.getByRole("button", { name: "削除する", exact: true }).click();
    await page.getByRole("button", { name: "競合検証", exact: true }).waitFor({ state: "detached" });
    await second.getByRole("button", { name: "保存", exact: true }).click();
    await second.getByText(/別の場所で記事が変更または削除されたため保存できません/).waitFor();
    strictEqual(await second.getByLabel("本文").inputValue(), "さらに編集した未保存の内容");
    await page.reload();
    strictEqual(await page.getByRole("button", { name: "競合検証", exact: true }).count(), 0);

    // 本文の属性を持つ文書で競合させ、別文書としての退避後に属性が残ることを確認する。
    const editorA = await context.newPage();
    const editorB = await context.newPage();
    await editorA.goto(url);
    await editorA.evaluate(async () => {
      const { IndexedDbDocumentRepository } = await import("/src/infrastructure/indexeddb-document-repository.ts");
      const repo = new IndexedDbDocumentRepository("tenote-workspace-test");
      const doc = { id: "copy-recovery-test", title: "属性付き競合", text: "あ😀", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
        { start: 0, end: 1, kind: "typed", speed: "fast" }, { start: 1, end: 3, kind: "pasted", speed: "unknown" },
      ] };
      const saved = await repo.saveIfUnchanged(doc, null);
      if (!saved.ok) throw new Error(`テスト文書の保存失敗: ${saved.error}`);
    });
    await editorA.reload();
    await editorA.getByRole("button", { name: "属性付き競合", exact: true }).click();
    await editorB.goto(url);
    await editorB.getByRole("button", { name: "属性付き競合", exact: true }).click();
    await editorA.getByLabel("タイトル").fill("先行更新");
    await editorA.getByRole("button", { name: "保存", exact: true }).click();
    await editorA.getByText("保存しました。").waitFor();
    await editorB.getByLabel("タイトル").fill("後続編集");
    await editorB.getByRole("button", { name: "保存", exact: true }).click();
    await editorB.getByText(/別の場所で記事が変更または削除されたため保存できません/).waitFor();
    await editorB.getByRole("button", { name: "別の記事として保存" }).click();
    await editorB.locator("[data-save-notice]").getByText(/別の記事として保存しました。現在の元の記事の編集は未保存のままです/).waitFor();
    const recovered = await editorA.evaluate(async () => {
      const { IndexedDbDocumentRepository } = await import("/src/infrastructure/indexeddb-document-repository.ts");
      const result = await new IndexedDbDocumentRepository("tenote-workspace-test").list();
      if (!result.ok) throw new Error(`一覧取得失敗: ${result.error}`);
      return result.value.find((document) => document.title === "後続編集（コピー）");
    });
    strictEqual(recovered?.text, "あ😀");
    deepStrictEqual(recovered?.spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" }, { start: 1, end: 3, kind: "pasted", speed: "unknown" },
    ]);
    strictEqual(await editorB.getByLabel("タイトル").inputValue(), "後続編集");
    await context.close();
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
});
