import { test } from "node:test";
import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { looks } from "./attribute-helpers.mjs";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

// 手動確認ページそのものの動作を、自動操作で確かめる。OS の日本語入力エンジンでの確認は利用者が行う。
test("手動確認ページが入力イベントと表示を記録し、保存・再読み込みの前後でも記録を残す", { timeout: 60000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-manual-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。ページの動作確認で、OS の日本語入力エンジンは経由しない`);
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/manual-verification.html`);
    const entries = () => page.evaluate(() => JSON.parse(localStorage.getItem("tenote-manual-verification-log") ?? "[]"));
    /** 入力が落ち着いた時点の表示の記録のうち、最後のものが条件を満たすまで待つ。 */
    const settled = (condition) => page.waitForFunction((condition) => {
      const last = JSON.parse(localStorage.getItem("tenote-manual-verification-log") ?? "[]").filter((entry) => entry.kind === "state").at(-1);
      return Boolean(last && new Function("entry", `return ${condition};`)(last));
    }, condition);

    // 記録は空から始まり、読み込みを記す。
    deepStrictEqual((await entries()).map((entry) => entry.kind), ["load"]);
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "新しい文書" }).click();
    const field = page.getByLabel("本文");
    // 範囲ごとの表示は本文欄の「詳しく」から読むため、入力の前に開く（開いている間は入力のたびに一覧が更新される）。
    await page.locator('[data-attribute-toggle="editor"] [data-attribute-details-toggle]').click();
    await field.focus();
    await page.keyboard.type("aa");
    const protocol = await context.newCDPSession(page);
    await protocol.send("Input.imeSetComposition", { text: "きょう", selectionStart: 3, selectionEnd: 3 });
    await protocol.send("Input.imeSetComposition", { text: "今日", selectionStart: 2, selectionEnd: 2 });
    await protocol.send("Input.insertText", { text: "今日" });
    await page.keyboard.type("bb");
    strictEqual(await field.inputValue(), "aa今日bb");
    await settled(`entry.value === "aa今日bb" && entry.ranges.length === 5`);
    // このページには記録の一覧もあるため、本文欄の「詳しく」の範囲の表示だけを読む。
    const shown = await page.locator('[data-attribute-toggle="editor"] [data-attribute-ranges] > li').allTextContents();
    // 確定した文字は日本語変換、その前後に直接入力した文字は直接入力として、区別して表示される。
    deepStrictEqual(shown.map(text => text.slice(text.lastIndexOf("：") + 1)), ["a", "a", "今日", "b", "b"]);
    const labels = shown.map(text => text.slice(0, text.lastIndexOf("：") + 1));
    strictEqual(labels[2], "日本語変換・速度：不明：");
    for (const index of [0, 1, 3, 4]) strictEqual(/^直接入力・速度：(速い|普通|遅い|不明)：$/.test(labels[index]), true, labels[index]);
    // 確定や最初の入力の直後は前の入力がないため速度不明になる。
    strictEqual(labels[0], "直接入力・速度：不明：");
    strictEqual(labels[3], "直接入力・速度：不明：");
    // 本文欄の色の層は、本番と同じ全体のスタイルで色を付ける（このページで速度の色や貼り付けのハイライトが消えないこと）。
    // 続けて打った文字は速度を測れるので、その範囲は本文の色（色なし）ではなく、区分の文字色で描かれる。
    const layer = await page.locator("[data-attribute-color-layer] > span").evaluateAll(items => items.map(item => ({
      tone: /attr--(\w+)/.exec(item.className)?.[1], color: getComputedStyle(item).color, text: item.textContent,
    })));
    const measured = layer.filter(item => ["fast", "medium", "slow"].includes(item.tone));
    ok(measured.length > 0, JSON.stringify(layer));
    for (const item of measured) {
      strictEqual(item.color, looks[item.tone], JSON.stringify(item));
      notStrictEqual(item.color, looks.none, JSON.stringify(item));
    }

    // 保存して再読み込みして開くと表示が復元され、記録には読み込みと状態が追加で残る。
    await page.getByLabel("タイトル").fill("手動確認");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    // ボタンの操作と、その後に入力が落ち着いた時点の表示が記録される。
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("tenote-manual-verification-log")).some((entry) => entry.kind === "event" && entry.field === "button:保存" && entry.trusted));
    await page.waitForTimeout(400);
    const statesBefore = (await entries()).filter((entry) => entry.kind === "state").length;
    await page.reload();
    await page.getByRole("button", { name: "手動確認", exact: true }).click();
    await field.waitFor();
    strictEqual(await field.inputValue(), "aa今日bb");
    // 開き直した編集画面では「詳しく」が閉じているので、開いてから記録された表示が、保存前と同じであることを確かめる。
    await page.locator('[data-attribute-toggle="editor"] [data-attribute-details-toggle]').click();
    await page.waitForFunction((count) => JSON.parse(localStorage.getItem("tenote-manual-verification-log")).filter((entry) => entry.kind === "state").length > count, statesBefore);
    await settled(`entry.value === "aa今日bb" && entry.ranges.length === 5`);
    deepStrictEqual((await entries()).filter((entry) => entry.kind === "state").at(-1), { seq: (await entries()).length, kind: "state", at: (await entries()).at(-1).at, value: "aa今日bb", ranges: shown });

    // 記録をコピーすると、環境とイベント・状態をまとめた JSON がクリップボードに入る。
    await page.getByLabel("使用した日本語入力").selectOption({ label: "Google 日本語入力" });
    await page.getByRole("button", { name: "記録をコピー" }).click();
    await page.getByText(/記録をコピーしました/).waitFor();
    const payload = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    strictEqual(payload.environment.ime, "Google 日本語入力");
    ok(payload.entries.some((entry) => entry.kind === "load" && entry.userAgent.includes("Chrome")));
    ok(payload.entries.some((entry) => entry.kind === "event" && entry.type === "compositionstart" && entry.trusted));
    // 開発者向けプロトコルの模擬では compositionend は信頼されないイベントとして届く。実際の入力では信頼されるかを記録で確認する。
    ok(payload.entries.some((entry) => entry.kind === "event" && entry.type === "compositionend"));
    ok(payload.entries.some((entry) => entry.kind === "event" && entry.type === "keydown" && entry.key === "a" && entry.trusted));
    deepStrictEqual(payload.entries.filter((entry) => entry.kind === "state").at(-1).ranges, shown);

    // 記録を消すと初期に戻る。
    await page.getByRole("button", { name: "記録を消す" }).click();
    deepStrictEqual((await entries()), []);
  } finally {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
