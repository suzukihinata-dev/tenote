import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const candidates = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
const executablePath = candidates.find((candidate) => existsSync(candidate));

test("編集部品と編集履歴を実ブラウザの入力操作に接続する", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  // 他のブラウザテストと Vite の最適化キャッシュが競合しないよう分離する。
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-editor-browser-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    const address = server.httpServer.address();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ブラウザ: Chromium ${browser.version()}。日本語 IME と音声入力は未検証`);
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${address.port}/tests/browser/workspace.html`);
    await page.evaluate(async () => {
      const { createEditorView } = await import("/src/ui/editor/editor-view.ts");
      const { EditOperationSession } = await import("/src/core/edit-operation-session.ts");
      const initial = { id: "editor-test", title: "", text: "ab😀c", updatedAt: "2026-01-01T00:00:00.000Z", spans: [
        { start: 0, end: 2, kind: "typed", speed: "fast" },
        { start: 2, end: 5, kind: "pasted", speed: "unknown" },
      ] };
      const session = new EditOperationSession(initial);
      let current = initial;
      const observations = [];
      const props = () => ({ state: { document: current, isDirty: false, saveStatus: "idle" }, onTextChange() {}, onSave() {} });
      const view = createEditorView(props(), { onObservedEdit(observation) {
        observations.push(observation);
        const edit = observation.edit && { ...observation.edit, speed: "unknown" };
        current = session.apply(observation.before, observation.after, edit);
        view.update(props());
      } });
      document.body.replaceChildren(view.element);
      window.editorTest = { snapshot: () => session.snapshot(), observations, undo: () => {
        const result = session.undo();
        if (result) { current = result; view.update(props()); }
        return result;
      } };
    });
    const textarea = page.getByLabel("本文");
    await textarea.focus();
    await textarea.evaluate((el) => el.setSelectionRange(1, 2));
    await page.keyboard.insertText("日");
    strictEqual(await textarea.inputValue(), "a日😀c");
    let snapshot = await page.evaluate(() => window.editorTest.snapshot());
    deepStrictEqual(snapshot.spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "unknown", speed: "unknown" },
      { start: 2, end: 5, kind: "pasted", speed: "unknown" },
    ]);
    await textarea.evaluate((el) => el.setSelectionRange(4, 4));
    await page.keyboard.press("Backspace");
    strictEqual(await textarea.inputValue(), "a日c");
    snapshot = await page.evaluate(() => window.editorTest.snapshot());
    deepStrictEqual(snapshot.spans, [
      { start: 0, end: 1, kind: "typed", speed: "fast" },
      { start: 1, end: 2, kind: "unknown", speed: "unknown" },
      { start: 2, end: 3, kind: "pasted", speed: "unknown" },
    ]);
    await page.evaluate(() => window.editorTest.undo());
    await textarea.evaluate((el) => el.setSelectionRange(0, 1));
    await page.keyboard.press("Backspace");
    strictEqual(await textarea.inputValue(), "日😀c");
    snapshot = await page.evaluate(() => window.editorTest.snapshot());
    deepStrictEqual(snapshot.spans, [
      { start: 0, end: 1, kind: "unknown", speed: "unknown" },
      { start: 1, end: 4, kind: "pasted", speed: "unknown" },
    ]);
    await page.evaluate(() => window.editorTest.undo());
    strictEqual(await textarea.inputValue(), "a日😀c");
    // 操作前の観測がない入力は、既存属性を推測せず不明にする。
    await textarea.evaluate((el) => {
      el.value = "別の本文";
      el.dispatchEvent(new InputEvent("input", { inputType: "insertText", bubbles: true }));
    });
    snapshot = await page.evaluate(() => window.editorTest.snapshot());
    strictEqual(snapshot.text, "別の本文");
    deepStrictEqual(snapshot.spans, []);
    await page.close();
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
