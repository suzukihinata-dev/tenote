import { test } from "node:test";
import { strictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const candidates = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
const executablePath = candidates.find((path) => existsSync(path));

test("実ブラウザで認証画面と SDK を模擬サービスに接続する", { timeout: 30000 }, async (t) => {
  if (!executablePath) throw new Error("Chrome または Chromium が見つかりません");
  const originalUrl = process.env.VITE_NEON_AUTH_URL;
  process.env.VITE_NEON_AUTH_URL = "https://auth.example.test/neondb/auth";
  const server = await createServer({ configFile: false, server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ executablePath, headless: true });
    t.diagnostic(`ブラウザ: Chromium ${browser.version()}、認証サービスは模擬応答`);
    const page = await browser.newPage();
    const calls = [];
    let signedIn = false;
    let failingEndpoint = "";
    const session = { session: { id: "test-session", token: "test-token", userId: "test-user", expiresAt: "2099-01-01T00:00:00.000Z" }, user: { id: "test-user", email: "test@example.org", name: "Test", emailVerified: true } };
    await page.route("https://auth.example.test/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, authorization, x-neon-client-info", "content-type": "application/json" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers, body: "" });
      calls.push(url.pathname);
      if (failingEndpoint && url.pathname.endsWith(failingEndpoint)) {
        return route.fulfill({ status: 400, headers, json: { code: "TEST_FAILURE", message: "sensitive detail" } });
      }
      if (url.pathname.endsWith("/sign-in/email")) { signedIn = true; return route.fulfill({ status: 200, headers, json: session }); }
      if (url.pathname.endsWith("/sign-out")) { signedIn = false; return route.fulfill({ status: 200, headers, json: { success: true } }); }
      if (url.pathname.endsWith("/get-session")) return route.fulfill({ status: 200, headers, json: signedIn ? session : null });
      return route.fulfill({ status: 404, headers, json: { error: "unknown endpoint" } });
    });
    await page.goto(origin);
    await page.getByRole("button", { name: "アカウント", exact: true }).click();
    await page.getByText("ログインしてください。").waitFor();
    await page.getByLabel("メールアドレス").fill("test@example.org");
    await page.getByLabel("パスワード").fill("test-password");
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "新規作成" }).waitFor();
    await page.locator('[data-view-button="account"]').click();
    await page.locator('[data-account-item="account"]').click();
    await page.getByText(/test@example.org でログイン中/).waitFor();
    strictEqual(await page.getByLabel("パスワード").inputValue(), "");
    failingEndpoint = "/sign-out";
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await page.getByText("ログアウトできませんでした。もう一度お試しください。").waitFor();
    strictEqual(await page.getByText(/test@example.org でログイン中/).isVisible(), true);
    failingEndpoint = "";
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await page.getByText("ログアウトしました。").waitFor();
    failingEndpoint = "/sign-in/email";
    await page.getByLabel("パスワード").fill("bad-password");
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    await page.getByText("ログインできませんでした。入力内容を確認して再試行してください。").waitFor();
    strictEqual(await page.getByLabel("パスワード").inputValue(), "");
    await page.getByRole("button", { name: "アカウントを作成する" }).click();
    failingEndpoint = "/sign-up/email";
    await page.getByLabel("名前").fill("利用者");
    await page.getByLabel("パスワード").fill("bad-password");
    await page.getByRole("button", { name: "アカウントを作成", exact: true }).click();
    await page.getByText("アカウントを作成できませんでした。入力内容を確認して再試行してください。").waitFor();
    strictEqual(await page.getByLabel("パスワード").inputValue(), "");
    failingEndpoint = "/get-session";
    await page.reload();
    await page.getByText("ログイン状態を確認できませんでした。接続を確認して再読み込みしてください。").waitFor();
    strictEqual(await page.getByText("sensitive detail").count(), 0);
    strictEqual(calls.some((path) => path.endsWith("/sign-in/email")), true);
    strictEqual(calls.some((path) => path.endsWith("/sign-out")), true);
  } finally {
    if (browser) await browser.close();
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_NEON_AUTH_URL;
    else process.env.VITE_NEON_AUTH_URL = originalUrl;
  }
});
