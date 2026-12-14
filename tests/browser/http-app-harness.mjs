import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

/** 見本データの ID と共有リンク。tests/browser/sample-data.ts と同じ値。 */
export const SAMPLE = {
  walk: "a1000000-0000-4000-8000-000000000001",
  reading: "a1000000-0000-4000-8000-000000000002",
  untitled: "a1000000-0000-4000-8000-000000000003",
  plan: "a1000000-0000-4000-8000-000000000004",
  deleted: "a1000000-0000-4000-8000-000000000005",
  firstPost: "b2000000-0000-4000-8000-000000000001",
  longTitle: "b2000000-0000-4000-8000-000000000002",
  shareToken: `sampleshare${"A".repeat(32)}`,
  password: "password",
};

/**
 * 本番と同じ設定（HTTP API 版・focusMode 有効）でアプリを開く。通信は模擬 API（sessionStorage）で、Neon や実サーバーは使わない。
 * open(hash, { seed, user, focusMode }) で新しい状態から画面を開く。返す close をテストの finally で呼ぶ。
 */
export async function openHttpApp(t, { viewport = { width: 1280, height: 900 }, permissions = [], locale } = {}) {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-http-app-"));
  const server = await createServer({ configFile: false, cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  let browser;
  const close = async () => {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  };
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ viewport, permissions, acceptDownloads: true, ...(locale ? { locale } : {}) });
    const page = await context.newPage();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    t?.diagnostic?.(`ヘッドレス Chromium ${browser.version()}。HTTP API 版・focusMode 有効。通信は模擬 API（sessionStorage）`);
    const url = (hash = "", { seed = "sample", user = null, focusMode = true } = {}) => {
      const params = new URLSearchParams({ seed });
      if (user) params.set("user", user);
      if (!focusMode) params.set("focusMode", "false");
      return `${origin}/tests/browser/http-app.html?${params}${hash ? `#${hash.replace(/^#/, "")}` : ""}`;
    };
    /**
     * 模擬 API の状態と画面の設定（入力の色の切り替えなど localStorage に残すもの）を消し、指定の状態で画面を開き直す。
     * 前に開いた画面の設定が残らないので、撮影や試験の結果が開く順序に左右されない。
     */
    const open = async (hash = "", options = {}, target = page) => {
      // 同じ URL への移動は再読み込みにならないことがあるため、状態を消してから読み込み直す。
      // hash だけが違う URL への移動は同じ文書の中の移動になり、アプリが共有リンクの出入りで開き直すと評価と競合するので、
      // いったん空のページへ移ってから開く（毎回、新しい文書として読み込む）。
      await target.goto("about:blank");
      await target.goto(url(hash, options));
      await target.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
      await target.reload();
      await target.locator(".app-header, main").first().waitFor();
    };
    /** 模擬 API の状態を読む。 */
    const apiState = (target = page) => target.evaluate(() => JSON.parse(sessionStorage.getItem("tenote-fake-api") ?? "null"));
    return { browser, context, page, origin, url, open, apiState, close };
  } catch (error) {
    await close();
    throw error;
  }
}
