import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

// 定義済みの不明表示。速度を測れなかった直接入力・貼り付け・入力元不明は同じ灰色で、前の文字で区別する。
const unknownColor = "rgb(75, 85, 99)";
const range = (label, text) => ({ label, color: unknownColor, text });
const sourceUnknown = (text) => range("入力元不明・速度：不明：", text);
const imeUnknown = (text) => range("日本語変換・速度：不明：", text);
const speedUnknown = (text) => range("直接入力・速度：不明：", text);
const pasted = (text) => range("貼り付け・速度：不明：", text);
const modifier = process.platform === "darwin" ? "Meta" : "Control";

test("測定値や入力元を取得できない操作が、定義済みの不明表示になる", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-unknown-display-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。注入した単調時計と、開発者向けプロトコルによる変換で確認。OS の日本語入力エンジンと音声入力は対象外`);
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/input-observation.html`);
    const mount = (id, text, spans) => page.evaluate(async ({ id, text, spans }) => {
      const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
      window.adapter?.destroy();
      const doc = { id, title: "", text, spans, updatedAt: "2026-01-01T00:00:00.000Z" };
      document.body.replaceChildren(document.createElement("main"));
      window.current = doc;
      window.adapter = mountEditorSessionPrototype(document.querySelector("main"), { document: doc, isDirty: false, saveStatus: "idle" }, next => { window.current = next; }, () => {}, { now: () => window.time });
      await navigator.clipboard.writeText("貼付\n二行");
    }, { id, text, spans });
    const ranges = () => page.locator("ol > li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, color: getComputedStyle(item.lastElementChild).color, text: item.lastElementChild.textContent,
    })));
    const setTime = (time) => page.evaluate(value => { window.time = value; }, time);

    await mount("unknown", "", []);
    await setTime(1000);
    const field = page.getByLabel("本文");
    await field.focus();

    // 最初の文字は前の入力がなく、速度を測れない。
    await page.keyboard.type("a");
    deepStrictEqual(await ranges(), [speedUnknown("a")]);
    // 対比：測れた直接入力は速度で色を変える。
    await setTime(1300);
    await page.keyboard.type("b");
    deepStrictEqual(await ranges(), [speedUnknown("a"), { label: "直接入力・速度：普通：", color: "rgb(22, 101, 52)", text: "b" }]);
    // 長い中断の後の入力は速度を測らない。
    await setTime(6300);
    await page.keyboard.type("c");
    deepStrictEqual(await ranges(), [speedUnknown("a"), { label: "直接入力・速度：普通：", color: "rgb(22, 101, 52)", text: "b" }, speedUnknown("c")]);
    // 貼り付けは入力元を貼り付けとして示し、速度は不明にする。
    await page.keyboard.press(`${modifier}+v`);
    deepStrictEqual((await ranges()).at(-1), pasted("貼付\n二行"));
    // 貼り付け・削除・元に戻すの直後の直接入力は、間隔を測らず不明にする。
    await setTime(6400);
    await page.keyboard.type("d");
    deepStrictEqual((await ranges()).at(-1), speedUnknown("d"));
    await page.keyboard.press("Backspace");
    await page.keyboard.type("e");
    deepStrictEqual((await ranges()).at(-1), speedUnknown("e"));
    await page.keyboard.press(`${modifier}+z`);
    deepStrictEqual((await ranges()).at(-1), pasted("貼付\n二行"));
    await page.keyboard.type("f");
    deepStrictEqual((await ranges()).at(-1), speedUnknown("f"));

    // キー操作と一致しない挿入は、直接入力と判定せず入力元を不明にする。
    await page.keyboard.insertText("あ");
    deepStrictEqual((await ranges()).at(-1), sourceUnknown("あ"));
    // 変換中は文書を変えず、計測できない確定範囲は日本語変換・速度不明にする。
    const protocol = await context.newCDPSession(page);
    const compose = (text) => protocol.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await compose("きょう");
    await compose("今日");
    strictEqual(await field.inputValue(), "abc貼付\n二行fあ今日");
    deepStrictEqual((await ranges()).at(-1), sourceUnknown("あ"));
    await protocol.send("Input.insertText", { text: "今日" });
    await page.waitForFunction(() => window.current.text.endsWith("あ今日"));
    deepStrictEqual((await ranges()).slice(-2), [sourceUnknown("あ"), imeUnknown("今日")]);
    // 取り消しでは確定済みの本文も属性も変えない。
    const beforeCancel = await ranges();
    await compose("きょう");
    await compose("");
    await page.waitForTimeout(50);
    strictEqual(await field.inputValue(), "abc貼付\n二行fあ今日");
    deepStrictEqual(await ranges(), beforeCancel);
    // 時刻を取得できない入力も速度を不明にする。
    await page.evaluate(() => { window.time = NaN; });
    await page.keyboard.type("g");
    deepStrictEqual((await ranges()).at(-1), speedUnknown("g"));

    // 操作を特定できなかった入力では、既存の属性も使わず全体を入力元不明にして知らせる。
    const beforeUnidentified = await field.inputValue();
    await field.evaluate(el => {
      el.value = `${el.value}?`;
      el.dispatchEvent(new InputEvent("input", { inputType: "insertText", bubbles: true }));
    });
    deepStrictEqual(await ranges(), [sourceUnknown(`${beforeUnidentified}?`)]);
    strictEqual(await page.getByRole("status").textContent(), "入力操作を特定できなかったため、入力属性を不明にしました。");

    // 入力属性のない読み込み済みの文書は、推測せず全体を入力元不明として表示する。
    await mount("loaded", "保存前に属性を失った本文", []);
    deepStrictEqual(await ranges(), [sourceUnknown("保存前に属性を失った本文")]);
    strictEqual(await page.getByRole("status").textContent(), "");
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
