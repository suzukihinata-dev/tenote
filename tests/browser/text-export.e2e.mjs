import { test } from "node:test";
import { strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

test("現在の本文だけを UTF-8 テキストとして書き出す", { timeout: 30000 }, async () => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-export-browser-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    const address = server.httpServer.address();
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage({ acceptDownloads: true });
    await page.goto(`http://127.0.0.1:${address.port}/tests/browser/workspace.html`);
    await page.evaluate(async () => {
      const { createTextExportButton } = await import("/src/ui/editor/text-export.ts");
      const view = createTextExportButton(null);
      document.body.replaceChildren(view.element);
      window.textExport = view;
    });
    const button = page.getByRole("button", { name: "テキストを書き出す" });
    strictEqual(await button.isDisabled(), true);
    await page.evaluate(() => window.textExport.update({
      id: "test", title: "入力/テスト", text: "日本語😀\n<script>\r\n末尾", updatedAt: "2026-01-01T00:00:00.000Z",
      spans: [{ start: 0, end: 3, kind: "typed", speed: "fast" }],
    }));
    const downloadPromise = page.waitForEvent("download");
    await button.click();
    const download = await downloadPromise;
    strictEqual(download.suggestedFilename(), "入力_テスト.txt");
    strictEqual(await readFile(await download.path(), "utf8"), "日本語😀\n<script>\r\n末尾");
    await page.evaluate(() => window.textExport.update({
      id: "test", title: "名前.txt", text: "編集後", updatedAt: "2026-01-01T00:00:00.000Z", spans: [],
    }));
    const updatedPromise = page.waitForEvent("download");
    await button.click();
    const updated = await updatedPromise;
    strictEqual(updated.suggestedFilename(), "名前.txt");
    strictEqual(await readFile(await updated.path(), "utf8"), "編集後");
    await page.evaluate(() => window.textExport.update(null));
    strictEqual(await button.isDisabled(), true);

    // 編集通知に対する親の update がまだなくても、入力欄の最新本文を使う。
    await page.evaluate(async () => {
      const { createEditorView } = await import("/src/ui/editor/editor-view.ts");
      const doc = { id: "edit", title: "下書き", text: "入力", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
      const view = createEditorView({
        state: { document: doc, isDirty: false, saveStatus: "idle" }, onTextChange() {}, onSave() {},
      });
      document.body.replaceChildren(view.element);
    });
    const textarea = page.getByLabel("本文");
    await textarea.focus();
    await textarea.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.insertText("後");
    const editingDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "テキストを書き出す" }).click();
    const editing = await editingDownload;
    strictEqual(editing.suggestedFilename(), "下書き.txt");
    strictEqual(await readFile(await editing.path(), "utf8"), "入力後");
    await page.close();
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
