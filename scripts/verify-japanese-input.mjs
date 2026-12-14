#!/usr/bin/env node
/**
 * R1-030: macOS の実際の日本語入力エンジンで、変換・候補変更・確定・取り消し、貼り付け、保存を確認する。
 *
 * ヘッドありの Chrome を起動し、OS のキー入力 (System Events) で日本語を入力する。
 * ブラウザの開発者向けプロトコルによる変換の模擬とは違い、OS の入力エンジンを経由する。
 *
 * 実行中は約1分間、テスト用の Chrome が前面に出てキー入力を受け取る。キーボードを操作しないこと。
 * 入力ソースとクリップボードの文字は、終了時に元に戻す。
 *
 * 前提: macOS、Google Chrome、Xcode Command Line Tools (clang)、このプロセスにシステム設定の「支援機能」の許可。
 * 実行: node scripts/verify-japanese-input.mjs [--out 記録の出力先.json]
 * 色確認: --color-only [--long-phrase] [--google-ime | --macos-ime | --kana-ime]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const here = dirname(fileURLToPath(import.meta.url));
const work = join(here, "..");
const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean).find(existsSync);
const outIndex = process.argv.indexOf("--out");
const outFile = outIndex > 0 ? process.argv[outIndex + 1] : null;
const sample = "一行目\n二行目";
const colorOnly = process.argv.includes("--color-only");
const longPhrase = process.argv.includes("--long-phrase");
const kanaMode = process.argv.includes("--kana-ime");
const readingForColorCheck = kanaMode ? "かな" : longPhrase ? "bokunonamaehasuzukihinatadesu" : "kyou";
// System Events のキーコード。
const keyCodes = { return: 36, escape: 53, space: 49, backspace: 51, down: 125 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 確認する入力ソース。id は `input-source list --all` の入力ソース ID。 */
const inputSources = [
  { label: "Google 日本語入力", option: "Google 日本語入力", id: "com.google.inputmethod.Japanese.base" },
  { label: "macOS 標準の日本語入力 (ローマ字入力・ひらがな)", option: "macOS 標準の日本語入力", id: "com.apple.inputmethod.Kotoeri.RomajiTyping.Japanese" },
  { label: "macOS 標準の日本語入力 (かな入力・ひらがな)", option: "macOS 標準の日本語入力", id: "com.apple.inputmethod.Kotoeri.KanaTyping.Japanese" },
];
const onlyGoogle = process.argv.includes("--google-ime");
const onlyMacOS = process.argv.includes("--macos-ime");
const onlyKana = process.argv.includes("--kana-ime");
const sourcesToCheck = onlyGoogle ? inputSources.filter(source => source.id === "com.google.inputmethod.Japanese.base") :
  onlyMacOS ? inputSources.filter(source => source.id === "com.apple.inputmethod.Kotoeri.RomajiTyping.Japanese") :
  onlyKana ? inputSources.filter(source => source.id === "com.apple.inputmethod.Kotoeri.KanaTyping.Japanese") : inputSources;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

if (process.platform !== "darwin") throw new Error("この確認は macOS 専用です。");
if (!executablePath) throw new Error("Google Chrome が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");

// 補助ツールを一時的にビルドする。
const scratch = mkdtempSync(join(tmpdir(), "tenote-ime-"));
const helper = join(scratch, "input-source");
execFileSync("clang", ["-O", "-framework", "Carbon", "-framework", "CoreFoundation", "-o", helper, join(here, "input-source.c")]);
const inputSource = (...args) => execFileSync(helper, args, { encoding: "utf8" }).trim();
const osascript = (script) => execFileSync("osascript", ["-e", script], { encoding: "utf8" }).trim();

const original = inputSource("current").split("\t")[0];
const clipboardBefore = execFileSync("pbpaste", { encoding: "utf8" });
const enabledByUs = [];
const report = { recordedAt: new Date().toISOString(), originalInputSource: original, results: [] };
let server;
let launched;
let browser;
let page;
try {
  server = await createServer({ root: work, configFile: false, cacheDir: join(scratch, "vite"), server: { host: "127.0.0.1", port: 0 } });
  await server.listen();
  launched = await chromium.launchServer({ executablePath, headless: false });
  browser = await chromium.connect(launched.wsEndpoint());
  const pid = launched.process().pid;
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/browser/manual-verification.html`);
  await page.getByRole("button", { name: "記事を書く", exact: true }).click();
  // 手動確認ページは focusMode を使わないので、作成ボタンは「新しい文書」になる（記事の画面では「新規作成」）。
  await page.getByRole("button", { name: /^(新しい文書|新規作成)$/ }).waitFor();
  report.browser = `Google Chrome ${browser.version()}、ヘッドあり`;

  const frontmostPid = () => Number(osascript('tell application "System Events" to get unix id of first process whose frontmost is true'));
  const frontmostName = () => osascript('tell application "System Events" to get name of first process whose frontmost is true');
  /** テスト用の Chrome を前面に出す。他のアプリへ入力が流れないよう、キー入力の前に必ず確かめる。 */
  const ensureFront = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (frontmostPid() === pid) return;
      await page.bringToFront();
      osascript(`tell application "System Events" to set frontmost of (first process whose unix id is ${pid}) to true`);
      await sleep(600);
    }
    throw new Error(`テスト用の Chrome を前面に出せなかったため、キー入力を中止しました。(前面のアプリ: ${frontmostName()})`);
  };
  const stroke = async (keys, using = "") => {
    assert(/^[a-z]*$/.test(keys), `入力できるのは英小文字だけです: ${keys}`);
    await ensureFront();
    osascript(`tell application "System Events" to keystroke "${keys}"${using ? ` using ${using}` : ""}`);
  };
  const press = async (code, using = "") => {
    await ensureFront();
    osascript(`tell application "System Events" to key code ${code}${using ? ` using ${using}` : ""}`);
  };
  /**
   * OS のキー入力が本文欄に届くようにする。
   * 自動で開いたウィンドウでは URL 欄にキーボードフォーカスがあり、ページ内でフォーカスしても入力が届かない。
   * URL 欄で Esc を押すとページへフォーカスが戻る。戻ったことは、フォーカスのある部品の種類で確かめる。
   */
  const focusField = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await ensureFront();
      await press(keyCodes.escape);
      await field.focus();
      await caretToEnd();
      await sleep(400);
      if (await field.evaluate(element => document.activeElement === element)) return;
    }
    throw new Error("本文欄へキーボードフォーカスを移せなかったため、キー入力を中止しました。");
  };
  const caretToEnd = () => field.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
  const field = page.getByLabel("本文");
  const value = () => field.inputValue();
  const colorSegments = () => page.locator("[data-attribute-color-layer] > span").evaluateAll(items => items.map(item => ({
    color: getComputedStyle(item).color, text: item.textContent,
  })));
  // 本文欄の「詳しく」の範囲ごとの表示を読む。読む前に「詳しく」を開く（プログラムからの click() はフォーカスを移さないので、
  // 本文欄の入力を妨げない）。開いている間は入力のたびに一覧が更新される。単色にすると閉じるので、エディターの色は色付きのまま使う。
  const ranges = async () => {
    await page.evaluate(() => {
      const button = document.querySelector('[data-attribute-toggle="editor"] [data-attribute-details-toggle]');
      if (button && button.getAttribute("aria-expanded") !== "true") button.click();
    });
    return page.locator('[data-attribute-toggle="editor"] [data-attribute-ranges] > li').evaluateAll(items => items.map(item => `${item.firstElementChild.textContent}${item.lastElementChild.textContent}`));
  };
  const entries = () => page.evaluate(() => JSON.parse(localStorage.getItem("tenote-manual-verification-log") ?? "[]"));
  const countEvents = async (type) => (await entries()).filter(entry => entry.kind === "event" && entry.field === "本文" && entry.type === type).length;
  /**
   * 読みを入力して変換を始める。
   * 入力ソースを切り替えた直後は、最初のキーが変換にならずそのまま文字として入ることがある。
   * その場合は入った文字を消してやり直し、本文が変わらないことを確かめる。
   */
  const compose = async (reading) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt > 0) await focusField();
      const before = await value();
      const starts = await countEvents("compositionstart");
      if (kanaMode) {
        const keyCodeForKana = { "か": 17, "な": 32 };
        const kana = reading === "a" ? "か" : reading;
        assert(Array.from(kana).every(character => keyCodeForKana[character] !== undefined), `未対応のかなキーです: ${reading}`);
        for (const character of kana) await press(keyCodeForKana[character]);
      } else await stroke(reading);
      await sleep(900);
      if ((await countEvents("compositionstart")) > starts) return before;
      const current = await value();
      if (current.startsWith(before) && /^[a-z]+$/.test(current.slice(before.length))) {
        for (let index = 0; index < current.length - before.length; index++) await press(keyCodes.backspace);
        await sleep(400);
      }
      assert((await value()) === before, `変換を始めないまま本文が変わりました: ${JSON.stringify(await value())}`);
      await sleep(600);
    }
    throw new Error("入力ソースで変換が始まりませんでした。");
  };
  /** 取り消す。変換中だった場合は一度目で読みに戻るので、残っていればもう一度取り消す。 */
  const cancel = async (expected) => {
    for (let attempt = 0; attempt < 3 && (await value()) !== expected; attempt++) {
      await press(keyCodes.escape);
      await sleep(700);
    }
    assert((await value()) === expected, `取り消しで本文が変わりました: ${JSON.stringify(await value())}`);
  };

  /** 英数字を実際のキー入力で入力する。日本語の入力ソースのままだと変換になるため、ABC に切り替えてから打つ。 */
  const ascii = "com.apple.keylayout.ABC";
  const selectInput = async (id) => { inputSource("select", id); await sleep(1000); };
  const typeAscii = async (text) => { await selectInput(ascii); await focusField(); await stroke(text); await sleep(600); };

  for (const [index, ime] of sourcesToCheck.entries()) {
    const result = { inputSource: ime.label, inputSourceId: ime.id };
    report.results.push(result);
    await ensureFront();
    // 親の入力メソッドごと有効にした場合は、終了後に無効に戻す。
    enabledByUs.push(...inputSource("select", ime.id).split("\n").filter((line) => line.startsWith("enabled\t")).map((line) => line.slice("enabled\t".length)));
    await sleep(1000);
    result.selected = inputSource("current").split("\t")[0];
    if (index > 0) await page.getByRole("button", { name: "記録を消す" }).click();
    await page.getByRole("button", { name: /^(新しい文書|新規作成)$/ }).click();
    await page.getByLabel("使用した日本語入力").selectOption({ label: ime.option });
    await sleep(600);
    await focusField();
    // 入力エンジンが切り替わったことを、取り消すだけの入力で確かめる。
    await compose("a");
    await cancel("");
    // 一部の IME は単一文字の変換候補を Esc で閉じると本文へ確定する。
    // 実機確認用の空文書を保つため、確定していた場合はアプリの元に戻す操作で除去する。
    if (await value() !== "") {
      await page.keyboard.press("Meta+z");
      await sleep(300);
      assert((await value()) === "", "IME の確認用文字を元に戻せませんでした");
      result.warmUpCommittedThenUndone = true;
    }
    result.warmUpCompositions = await countEvents("compositionstart");

    // 色だけの確認では、入力エンジンを切り替えず実際の日本語入力を続ける。
    // 全工程の確認では、前後の直接入力との区別も調べる。
    if (!colorOnly) await typeAscii("aa");
    const base = colorOnly ? "" : "aa";
    if (!colorOnly) await selectInput(ime.id);
    const logBeforeComposition = await entries();
    const lastSequenceBeforeComposition = logBeforeComposition.at(-1)?.seq ?? 0;
    await compose(readingForColorCheck);
    result.composing = (await value()).slice(base.length);
    result.colorsDuringComposition = await colorSegments();
    if (process.env.TENOTE_IME_COLOR_SCREENSHOT) {
      await page.screenshot({ path: process.env.TENOTE_IME_COLOR_SCREENSHOT, fullPage: true });
    }
    await press(keyCodes.space);
    await sleep(900);
    await press(keyCodes.down);
    await sleep(700);
    result.converting = (await value()).slice(base.length);
    await press(keyCodes.return);
    await sleep(1000);
    result.committed = (await value()).slice(base.length);
    result.colorsAfterCommit = await colorSegments();
    assert(result.committed !== "" && !/[\n a-z]/.test(result.committed), `変換して確定した文字が入りませんでした: ${JSON.stringify(result.committed)}`);
    // 速度を測れない文字は色を付けず、本文の色（#263832）で描く。
    const unknownColor = "rgb(38, 56, 50)";
    const preview = result.colorsDuringComposition.find(segment => segment.text === result.composing);
    const committed = result.colorsAfterCommit.find(segment => segment.text === result.committed);
    assert(preview && preview.color === unknownColor,
      `変換中の文字が不明色ではありません: ${JSON.stringify(preview)}`);
    assert(committed && committed.color !== unknownColor,
      `最初の変換に速度色が付きませんでした: ${JSON.stringify(committed)}`);
    if (colorOnly) {
      await compose(readingForColorCheck);
      await press(keyCodes.return);
      await sleep(600);
      result.secondCommitted = (await value()).slice(result.committed.length);
      result.colorsAfterSecondCommit = await colorSegments();
      const second = result.colorsAfterSecondCommit.find(segment => segment.text.endsWith(result.secondCommitted));
      assert(result.secondCommitted && second && second.color !== unknownColor,
        `2回目の変換が速度色になりませんでした: ${JSON.stringify(result.colorsAfterSecondCommit)}`);
      const keydowns = (await entries()).filter(entry => entry.seq > lastSequenceBeforeComposition &&
        entry.kind === "event" && entry.field === "本文" && entry.type === "keydown" && entry.trusted &&
        Array.from(entry.key ?? "").length === 1 && !/\s/u.test(entry.key) && !/^\p{Number}$/u.test(entry.key));
      result.compositionKeydowns = keydowns.map(entry => ({ key: entry.key, at: entry.at }));
      result.compositionKeyIntervalsMs = keydowns.slice(1).map((entry, index) =>
        Math.round((Date.parse(entry.at) - Date.parse(keydowns[index].at)) * 10) / 10);
      result.compositionEvents = (await entries()).filter(entry => entry.seq > lastSequenceBeforeComposition &&
        entry.kind === "event" && entry.field === "本文" && ["keydown", "compositionstart", "compositionend", "input"].includes(entry.type))
        .map(({ type, inputType, key, data, trusted, at }) => ({ type, inputType, key, data, trusted, at }));
      break;
    }
    await typeAscii("bb");
    const afterCommit = await value();
    assert(afterCommit === `${base}${result.committed}bb`, `確定の前後の本文が想定と違います: ${JSON.stringify(afterCommit)}`);

    // 候補を変えて確定する。
    const beforeCandidate = afterCommit;
    await selectInput(ime.id);
    await compose("ame");
    await press(keyCodes.space);
    await sleep(900);
    await press(keyCodes.down);
    await sleep(600);
    result.secondCandidate = (await value()).slice(beforeCandidate.length);
    await press(keyCodes.down);
    await sleep(600);
    await press(keyCodes.return);
    await sleep(1000);
    const afterCandidate = await value();
    result.candidateChange = afterCandidate.slice(beforeCandidate.length);
    assert(afterCandidate.startsWith(beforeCandidate) && result.candidateChange !== "" && !/[\n a-z]/.test(result.candidateChange),
      `候補を変えて確定した文字がありません: ${JSON.stringify(afterCandidate)}`);

    // 取り消す。確定前の本文と属性を変えない。
    const beforeCancel = await value();
    await compose("sakura");
    result.cancelledComposition = (await value()).slice(beforeCancel.length);
    await cancel(beforeCancel);
    result.cancelled = true;

    // 複数行を末尾と先頭に貼り付ける。
    await selectInput(ascii);
    execFileSync("pbcopy", { input: sample });
    await caretToEnd();
    await stroke("v", "command down");
    await sleep(900);
    await field.evaluate(el => el.setSelectionRange(0, 0));
    await stroke("v", "command down");
    await sleep(900);
    const pasted = await value();
    assert(pasted === `${sample}${beforeCancel}${sample}`, `貼り付けの結果が想定と違います: ${JSON.stringify(pasted)}`);

    // タイトルを付けて保存し、再読み込みして一覧から開く。
    const name = `実機確認 ${index + 1}`;
    await page.getByLabel("タイトル").fill(name);
    await stroke("s", "command down");
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await sleep(800);
    result.beforeReload = { value: await value(), ranges: await ranges() };
    await stroke("r", "command down");
    await page.getByRole("button", { name: name, exact: true }).waitFor();
    await page.getByRole("button", { name: name, exact: true }).click();
    await field.waitFor();
    await sleep(1100);
    const afterReload = { value: await value(), ranges: await ranges() };
    assert(JSON.stringify(afterReload) === JSON.stringify(result.beforeReload), "再読み込みの前後で本文または表示が変わりました");
    result.restoredAfterReload = true;

    await sleep(400);
    const log = await entries();
    const ofField = log.filter(entry => entry.kind === "event" && entry.field === "本文");
    result.events = {};
    for (const entry of ofField) {
      const key = `${entry.type}${entry.inputType ? `:${entry.inputType}` : ""}${entry.key ? `:${entry.key}` : ""}`;
      const counts = result.events[key] ??= { trusted: 0, untrusted: 0 };
      counts[entry.trusted ? "trusted" : "untrusted"]++;
    }
    // OS の入力エンジンによる変換、英数字の入力、貼り付けが、信頼されたイベントとして届いていることを確かめる。
    // Chrome は compositionend を信頼されないイベントとして届けるため、そこには含めない。
    assert(ofField.some(entry => entry.type === "compositionstart" && entry.trusted), "信頼された compositionstart が記録されていません");
    assert(ofField.some(entry => entry.type === "input" && entry.inputType === "insertCompositionText" && entry.trusted), "信頼された変換中の input が記録されていません");
    assert(ofField.some(entry => entry.type === "keydown" && entry.key === "a" && entry.trusted), "信頼された英数字のキー操作が記録されていません");
    assert(ofField.some(entry => entry.type === "paste" && entry.trusted), "信頼された paste が記録されていません");
    assert(ofField.some(entry => entry.type === "input" && entry.inputType === "insertFromPaste" && entry.trusted), "信頼された貼り付けの input が記録されていません");
    result.entries = log;
  }
} catch (error) {
  report.error = String(error?.message ?? error);
  // 失敗時に画面の記録を残し、原因を調べられるようにする。
  try { report.failureLog = await page.evaluate(() => JSON.parse(localStorage.getItem("tenote-manual-verification-log") ?? "[]")); } catch { /* 画面を開く前に失敗した場合は記録はない */ }
  process.exitCode = 1;
} finally {
  // 使っていた状態に戻す。
  try {
    if (original) inputSource("select", original);
    const notRestored = [];
    for (const id of enabledByUs.reverse()) {
      try { inputSource("disable", id); } catch { notRestored.push(id); }
    }
    if (notRestored.length > 0) report.enabledLeft = notRestored;
    report.restoredInputSource = original ? inputSource("current").split("\t")[0] : null;
  } catch (error) {
    report.restoreError = String(error?.message ?? error);
    process.exitCode = 1;
  }
  await browser?.close()?.catch(() => {});
  await launched?.close()?.catch(() => {});
  await server?.close()?.catch(() => {});
  execFileSync("pbcopy", { input: clipboardBefore });
  rmSync(scratch, { recursive: true, force: true });
}

if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 2));
for (const result of report.results) {
  const { entries: _entries, events, ...summary } = result;
  console.log(JSON.stringify({ ...summary, events: Object.fromEntries(Object.entries(events ?? {}).map(([key, counts]) => [key, `${counts.trusted} 信頼 / ${counts.untrusted} 非信頼`])) }, null, 1));
}
console.log(`入力ソース: ${report.originalInputSource} → ${report.restoredInputSource}`);
if (report.error) console.error(`失敗: ${report.error}`);
if (report.restoreError) console.error(`復元の失敗: ${report.restoreError}`);
