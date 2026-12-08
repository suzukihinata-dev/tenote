#!/usr/bin/env node
/**
 * 実際の編集部品で、ブラウザーの入力イベント記録と描画フレームを測るツール。
 * OS の日本語入力と日本語確定は経由しないため、R1-031 の正式判定には単独で使わない。
 * 実行: node scripts/measure-editor-render.mjs [--out path.json]
 */
import { cpus, platform, arch, totalmem, release } from "node:os";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const work = join(dirname(fileURLToPath(import.meta.url)), "..");
const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].find(value => value && existsSync(value));
const outIndex = process.argv.indexOf("--out");
const outFile = outIndex >= 0 ? process.argv[outIndex + 1] : null;
if (!executablePath) throw new Error("Chrome/Chromium がありません。TENOTE_CHROME_PATH を指定してください。");
const vite = await createServer({ configFile: false, root: work, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await vite.listen();
  const address = vite.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("計測用サーバーを起動できません");
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://127.0.0.1:${address.port}`);
  const positions = await page.evaluate(async () => {
    const { mountEditorSessionPrototype } = await import("/src/ui/editor/editor-session-prototype.ts");
    const pattern = "tenote 日本語を書く 2026\n";
    const text = pattern.repeat(Math.ceil(100_000 / pattern.length)).slice(0, 100_000);
    const spans = [];
    for (let start = 0; start < text.length; start += 1_000) {
      spans.push({ start, end: Math.min(start + 1_000, text.length), kind: Math.floor(start / 1_000) % 2 ? "pasted" : "typed", speed: Math.floor(start / 1_000) % 2 ? "unknown" : "medium" });
    }
    const target = document.createElement("main"); document.body.replaceChildren(target);
    mountEditorSessionPrototype(target, { document: { id: "performance", title: "性能測定", text, spans, updatedAt: new Date().toISOString() }, saveStatus: "idle", isDirty: false }, () => {}, () => {});
    const textarea = target.querySelector("textarea");
    if (!textarea) throw new Error("本文欄がありません");
    window.__tenoteSamples = [];
    window.__tenoteEventEntries = [];
    const observerSupported = PerformanceObserver.supportedEntryTypes.includes("event");
    if (observerSupported) {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (entry.name === "input") window.__tenoteEventEntries.push({ startTime: entry.startTime, duration: entry.duration, interactionId: entry.interactionId });
        }
      }).observe({ type: "event", buffered: true, durationThreshold: 16 });
    }
    document.addEventListener("input", event => {
      if (event.target !== textarea) return;
      const started = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => window.__tenoteSamples.push({ rafMs: performance.now() - started, eventTime: event.timeStamp })));
    }, true);
    const center = text.indexOf("t", 50_000);
    const end = text.lastIndexOf("t");
    return { textLengthUtf16: text.length, initialSpanCount: spans.length, observerSupported, positions: { start: text.indexOf("t"), center, end } };
  });
  const field = page.locator("textarea[aria-label='本文']");
  const takeMeasurement = async () => {
    await page.waitForFunction(() => window.__tenoteSamples.length === 1);
    const sample = await page.evaluate(() => window.__tenoteSamples.shift());
    let eventTiming = null;
    try {
      await page.waitForFunction(time => window.__tenoteEventEntries.some(entry => Math.abs(entry.startTime - time) < 1), sample.eventTime, { timeout: 1500 });
      eventTiming = await page.evaluate(time => window.__tenoteEventEntries.find(entry => Math.abs(entry.startTime - time) < 1) ?? null, sample.eventTime);
    } catch { /* 未記録の入力は欠測として数える */ }
    return { rafMs: sample.rafMs, eventTimingMs: eventTiming?.duration ?? null, interactionId: eventTiming?.interactionId ?? null };
  };
  const measureOne = async (position, operation) => {
    await page.evaluate(() => { window.__tenoteSamples.length = 0; });
    if (operation === "insert") {
      await field.evaluate((element, cursor) => { element.focus(); element.setSelectionRange(cursor, cursor); }, position);
      await page.keyboard.press("x");
      const value = await takeMeasurement();
      await page.keyboard.press("Backspace");
      await page.waitForFunction(() => window.__tenoteSamples.length === 1);
      await page.evaluate(() => { window.__tenoteSamples.length = 0; });
      return value;
    }
    await field.evaluate((element, cursor) => { element.focus(); element.setSelectionRange(cursor, cursor + 1); }, position);
    await page.keyboard.press("Backspace");
    const value = await takeMeasurement();
    await field.evaluate((element, cursor) => { element.focus(); element.setSelectionRange(cursor, cursor); }, position);
    await page.keyboard.press("x");
    await page.waitForFunction(() => window.__tenoteSamples.length === 1);
    await page.evaluate(() => { window.__tenoteSamples.length = 0; });
    return value;
  };
  const conditions = [];
  for (const [location, position] of Object.entries(positions.positions)) {
    for (const operation of ["insert", "delete"]) {
      const samples = [];
      for (let i = 0; i < 5; i++) await measureOne(position, operation);
      for (let i = 0; i < 100; i++) samples.push(await measureOne(position, operation));
      const frameSamples = samples.map(sample => sample.rafMs).sort((a, b) => a - b);
      const eventSamples = samples.map(sample => sample.eventTimingMs).filter(value => value !== null).sort((a, b) => a - b);
      conditions.push({
        location, operation, count: samples.length,
        frameProxy: { p95Ms: frameSamples[Math.ceil(0.95 * frameSamples.length) - 1], maxMs: frameSamples.at(-1), medianMs: frameSamples[Math.floor(frameSamples.length / 2)] },
        eventTiming: { count: eventSamples.length, missing: samples.length - eventSamples.length, p95Ms: eventSamples.length ? eventSamples[Math.ceil(0.95 * eventSamples.length) - 1] : null, maxMs: eventSamples.at(-1) ?? null, over100ms: eventSamples.filter(value => value > 100).length },
      });
    }
  }
  const result = {
    measuredAt: new Date().toISOString(), scope: "english_input_event_timing_only_formal_acceptance_incomplete",
    host: { platform: platform(), release: release(), architecture: arch(), cpu: cpus()[0]?.model ?? "unknown", memoryGiB: Math.round(totalmem() / 1024 ** 3), node: process.version, chrome: await browser.version() },
    document: positions,
    method: { conditionsPerLocation: 100, warmupPerCondition: 5, eventTiming: "信頼された入力イベントに対応する入力イベントタイミング記録(PerformanceEventTiming)のduration。ブラウザーの記録しきい値未満や未記録は欠測。", frameProxy: "信頼された入力後、requestAnimationFrame を2回待つ診断値。描画記録ではない。", ime: "OS 日本語入力の確定は未測定。別途測定が必要。" },
    conditions,
  };
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  if (outFile) writeFileSync(outFile, serialized, { flag: "wx" });
  process.stdout.write(serialized);
} finally {
  await browser?.close();
  await vite.close();
}
