import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean).find(existsSync);

/**
 * アプリ本体を認証の模擬サービスで起動する。保存先は本体と同じブラウザ内 (IndexedDB)。
 * 返す close をテストの finally で呼び、ブラウザと開発サーバーを止める。
 */
export async function openApp(t, { permissions = [] } = {}) {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません。TENOTE_CHROME_PATH に実行ファイルを指定してください。");
  // 他のブラウザテストと Vite の最適化キャッシュが競合しないよう分離する。
  const cacheDir = await mkdtemp(join(tmpdir(), "tenote-app-"));
  const server = await createServer({ configFile: false, cacheDir, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  const close = async () => {
    if (browser) await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  };
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ permissions, acceptDownloads: true });
    const page = await context.newPage();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    t.diagnostic(`ヘッドレス Chromium ${browser.version()}。認証は模擬サービス、保存先はブラウザ内 (IndexedDB)`);
    /** 画面を再読み込みし、認証サービス未設定で起動した本体を模擬認証で組み立て直す。 */
    const mount = async (options = {}, target = page) => {
      await target.goto(`${origin}/`);
      await target.evaluate(async (options) => {
        const { mountApp } = await import("/src/ui/app.ts");
        document.body.replaceChildren(document.createElement("div"));
        window.time = 1000;
        mountApp(document.querySelector("div"), {
          focusMode: false,
          auth: {
            currentUser: async () => ({ email: "test@example.invalid" }),
            signIn: async () => {}, signUp: async () => {}, signOut: async () => {},
          },
          // 入力間隔を window.time で固定し、速度区分を決定的にする。
          ...(options.controlledClock ? { now: () => window.time } : {}),
        });
      }, options);
      await target.getByRole("button", { name: "記事を書く", exact: true }).click();
      await target.getByRole("button", { name: "新しい文書" }).waitFor();
      await target.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    };
    /** フォーカス位置を、画面に示された名前で読む。 */
    const focused = () => page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return "body";
      return element.getAttribute("aria-label") ?? element.labels?.[0]?.textContent ?? element.textContent;
    });
    /** 範囲ごとの表示（前の文字、計算された色、本文）を読む。凡例とは別の一覧。 */
    const ranges = () => page.locator("ol > li").evaluateAll(items => items.map(item => ({
      label: item.firstElementChild.textContent, color: getComputedStyle(item.lastElementChild).color, text: item.lastElementChild.textContent,
    })));
    const setTime = (time) => page.evaluate(value => { window.time = value; }, time);
    return { page, context, origin, mount, focused, ranges, setTime, close };
  } catch (error) {
    await close();
    throw error;
  }
}
