import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser, type Page } from "playwright-core";
import { createApiRouter } from "../../server/api-router.ts";
import { validateTestDatabase } from "./validate-test-database.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL が必要です");
validateTestDatabase(address);
const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].find(value => value && existsSync(value));
if (!executablePath) throw new Error("Chrome または Chromium が必要です");

/** アプリ内の確認ダイアログ（ブラウザー標準の confirm ではない）の確認かキャンセルを押す。 */
async function confirmInApp(page: Page, answer: "ok" | "cancel"): Promise<void> {
  const dialog = page.locator("dialog[data-confirm-dialog]");
  await dialog.waitFor();
  await dialog.locator(answer === "ok" ? "[data-confirm-ok]" : "[data-confirm-cancel]").click();
  await dialog.waitFor({ state: "detached" });
}

test("HTTPS・ブラウザ・Cookie・認証・PostgreSQL を通して共有と復元を確認する", { timeout: 60000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "tenote-https-test-"));
  const schema = `tenote_test_${randomUUID().replaceAll("-", "")}`;
  const client = new pg.Client({ connectionString: address });
  let vite: ViteDevServer | undefined;
  let browser: Browser | undefined;
  let schemaCreated = false;
  try {
    await client.connect();
    await client.query(`CREATE SCHEMA "${schema}"`); schemaCreated = true;
    await client.query(`SET search_path TO "${schema}"`);
    for (const path of ["../../server/auth/sql/credentials.candidate.sql", "../../server/auth/sql/sessions.candidate.sql", "../../server/documents/sql/documents.candidate.sql", "../../server/documents/sql/shares.candidate.sql", "../../server/auth/sql/rate-limit.candidate.sql", "../../server/publications/sql/public-feed.candidate.sql"]) await client.query(await readFile(new URL(path, import.meta.url), "utf8"));
    const query = async (sql: string, values: string[]) => (await client.query(sql, values)).rows;
    const key = join(folder, "key.pem"); const cert = join(folder, "cert.pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
    let origin = "";
    let router!: Awaited<ReturnType<typeof createApiRouter>>;
    vite = await createServer({ configFile: false, cacheDir: join(folder, "vite-cache"), server: { host: "127.0.0.1", port: 0, https: { key: await readFile(key), cert: await readFile(cert) } }, plugins: [{ name: "test-only-http-handlers", configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/auth/") && !req.url?.startsWith("/api/")) return next();
        void (async () => {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) {
            if (name.startsWith(":")) continue;
            if (Array.isArray(value)) value.forEach(part => headers.append(name, part)); else if (value !== undefined) headers.set(name, value);
          }
          const body = Buffer.concat(chunks);
          const request = new Request(`${origin}${req.url}`, { method: req.method, headers, ...(body.length ? { body } : {}) });
          const response = await router(request);
          res.statusCode = response.status;
          response.headers.forEach((value, name) => res.setHeader(name, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        })().catch(() => { res.statusCode = 500; res.end(); });
      });
    } }] });
    await vite.listen();
    const listening = vite.httpServer?.address();
    if (!listening || typeof listening === "string") throw new Error("HTTPS サーバーを起動できません");
    origin = `https://127.0.0.1:${listening.port}`;
    // ローカル専用テストの固定送信元。本番では基盤が検証した送信元を使う。
    router = await createApiRouter({ origin, query, clientIdentity: async () => "local-test-client", secret: Buffer.alloc(32, 7), sessionTtlMs: 600_000 });
    browser = await chromium.launch({ executablePath, headless: true });
    const author = await browser.newContext({ ignoreHTTPSErrors: true });
    const reader = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await author.newPage();
    const viewer = await reader.newPage();
    page.setDefaultTimeout(15000); viewer.setDefaultTimeout(15000);
    const mount = async (targetPage: Page) => {
      await targetPage.evaluate(async () => {
        const path = "/src/ui/app.ts";
        const { mountApp } = await import(path);
        document.body.replaceChildren(document.createElement("div"));
        mountApp(document.querySelector("div"), { httpTransport: (url: string, init: RequestInit) => fetch(url.startsWith("/auth/") ? `/api/auth-${url.slice(6)}` : url, { ...init, credentials: "same-origin" }) });
      });
    };
    await page.goto(origin); await mount(page);
    await page.getByRole("heading", { name: "みんなの記事" }).waitFor();
    await page.getByRole("button", { name: "アカウント", exact: true }).click();
    await page.getByRole("button", { name: "アカウントを作成する" }).click();
    await page.locator('input[autocomplete="username"]').fill("browser-test");
    await page.locator("[data-auth] form").first().getByLabel("パスワード").fill("test-only-password");
    await page.getByRole("button", { name: "アカウントを作成", exact: true }).click();
    // アカウントを作ると、パスワードを入れ直さなくても、そのままログインした状態になる。
    await page.getByText("ログインしました。").waitFor();
    await page.getByLabel("表示名").fill("公開する筆者");
    await page.getByLabel("自己紹介").fill("テスト用プロフィール");
    await page.getByRole("button", { name: "プロフィールを保存" }).click();
    await page.locator("[data-profile]").getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("heading", { name: "記事一覧" }).waitFor();
    await page.getByRole("button", { name: "新規作成" }).click();
    assert.equal(await page.getByRole("heading", { name: "記事一覧" }).isVisible(), false);
    const cookies = await author.cookies();
    assert.ok(cookies.some(cookie => cookie.name === "__Host-tenote-session" && cookie.secure && cookie.httpOnly && cookie.sameSite === "Strict"));
    await page.getByLabel("タイトル").fill("実通信の記事");
    await page.getByLabel("本文").fill("本文の確認");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.locator("[data-save-status]").filter({ hasText: "保存しました。" }).waitFor();
    // 公開の操作は、ツールバーの「公開設定」から開くパネルの中にある。
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    await page.getByLabel("タグ（カンマ区切り・最大10個）").fill("日記, 日本語");
    await page.getByRole("button", { name: "記事を公開", exact: true }).click();
    await confirmInApp(page, "ok");
    await page.getByText("公開しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await page.locator(".document-list__items li").filter({ hasText: "実通信の記事" }).getByRole("img", { name: "公開中", exact: true }).waitFor();
    await page.getByRole("button", { name: "新規作成" }).click();
    await page.getByLabel("タイトル").fill("下書きの記事");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.locator("[data-save-status]").filter({ hasText: "保存しました。" }).waitFor();
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await page.locator(".document-list__items li").filter({ hasText: "下書きの記事" }).getByRole("img", { name: "下書き", exact: true }).waitFor();
    if (process.env.TENOTE_CAPTURE_UI) {
      await page.screenshot({ path: "/tmp/tenote-writing-list.png", fullPage: true });
      await page.setViewportSize({ width: 375, height: 812 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await page.screenshot({ path: "/tmp/tenote-writing-list-mobile.png", fullPage: true });
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await page.getByRole("button", { name: "実通信の記事", exact: true }).click();
    await page.getByLabel("本文").fill("未保存の変更");
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await confirmInApp(page, "cancel");
    assert.equal(await page.getByLabel("本文").inputValue(), "未保存の変更");
    await page.getByLabel("本文").fill("本文の確認");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.locator("[data-save-status]").filter({ hasText: "保存しました。" }).waitFor();
    if (process.env.TENOTE_CAPTURE_UI) await page.screenshot({ path: "/tmp/tenote-write-preview.png", fullPage: true });
    await viewer.goto(origin); await mount(viewer);
    if (process.env.TENOTE_CAPTURE_UI) { await viewer.getByRole("link", { name: "実通信の記事", exact: true }).waitFor(); await viewer.screenshot({ path: "/tmp/tenote-feed-preview.png", fullPage: true }); }
    await viewer.setViewportSize({ width: 375, height: 812 });
    assert.equal(await viewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    if (process.env.TENOTE_CAPTURE_UI) await viewer.screenshot({ path: "/tmp/tenote-feed-mobile-preview.png", fullPage: true });
    await viewer.locator("[data-feed-tags]").getByRole("button", { name: "#日記" }).click();
    await viewer.getByRole("heading", { name: "#日記 の記事" }).waitFor();
    // 375px の幅では虫めがねのボタンで検索欄を開き、Enter で検索する。
    await viewer.getByRole("button", { name: "検索", exact: true }).click();
    await viewer.getByLabel("記事検索").fill("本文の確認");
    await viewer.keyboard.press("Enter");
    await viewer.getByRole("heading", { name: "「本文の確認」の検索結果" }).waitFor();
    await viewer.getByRole("link", { name: "実通信の記事", exact: true }).click();
    await viewer.locator("[data-article] .markdown-body").getByText("本文の確認", { exact: true }).waitFor();
    await viewer.getByText("公開する筆者：テスト用プロフィール", { exact: true }).waitFor();
    assert.equal((await reader.cookies()).some(cookie => cookie.name === "__Host-tenote-session"), false);
    await page.getByLabel("本文").fill("# 見出し\n\n[リンク](https://example.com)");
    await page.getByRole("button", { name: "プレビュー", exact: true }).click();
    assert.equal(await page.locator(".markdown-preview h2").textContent(), "見出し");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.locator("[data-save-status]").filter({ hasText: "保存しました。" }).waitFor();
    await viewer.reload(); await mount(viewer);
    await viewer.locator("[data-article] .markdown-body h2").getByText("見出し").waitFor();
    assert.equal(await viewer.locator("[data-article] .markdown-body a").getAttribute("href"), "https://example.com/");
    // 後続の既存共有・復元の回帰試験は元の本文で行う。
    await page.getByLabel("本文").fill("本文の確認");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.locator("[data-save-status]").filter({ hasText: "保存しました。" }).waitFor();
    await page.reload(); await mount(page);
    await page.getByRole("button", { name: "実通信の記事", exact: true }).click();
    assert.equal(await page.getByLabel("本文").inputValue(), "本文の確認");
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await page.getByRole("button", { name: "「実通信の記事」を共有" }).click();
    await page.getByRole("button", { name: "共有リンクを作成" }).click();
    const shareUrl = await page.getByLabel("共有 URL（この画面で控えてください）").inputValue();
    await viewer.goto(shareUrl); await mount(viewer);
    await viewer.getByText("共有された執筆の記録です。閲覧専用です。色は証明ではありません。").waitFor();
    await viewer.getByText("本文の確認", { exact: true }).first().waitFor();
    assert.equal((await reader.cookies()).some(cookie => cookie.name === "__Host-tenote-session"), false);
    await page.getByRole("button", { name: /有効の共有を停止/ }).click();
    await confirmInApp(page, "ok");
    await page.getByText("共有を停止しました。").waitFor();
    await page.getByRole("button", { name: "閉じる", exact: true }).click();
    await viewer.reload(); await mount(viewer);
    await viewer.getByText("共有リンクが見つからないか、共有が停止されています。").waitFor();
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "「実通信の記事」を削除" }).click();
    await page.getByRole("button", { name: "削除する" }).click();
    await page.getByRole("button", { name: "実通信の記事", exact: true }).waitFor({ state: "detached" });
    // 削除した記事はアカウントのメニューから開く。開いたらすぐ一覧が読み込まれる。
    await page.getByRole("button", { name: "アカウント", exact: true }).click();
    await page.getByRole("button", { name: "削除した記事", exact: true }).click();
    await page.getByRole("navigation", { name: "現在地" }).waitFor();
    await page.getByRole("button", { name: "「実通信の記事」を復元" }).click();
    await page.getByText("記事を復元しました。").waitFor();
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "実通信の記事", exact: true }).click();
    assert.equal(await page.getByLabel("本文").inputValue(), "本文の確認");
    await page.getByLabel("本文").fill("復元して編集");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.locator("[data-save-status]").filter({ hasText: "保存しました。" }).waitFor();
    await page.getByRole("button", { name: "アカウント", exact: true }).click();
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await page.getByText("ログアウトしました。", { exact: true }).waitFor();
    assert.equal((await author.cookies()).some(cookie => cookie.name === "__Host-tenote-session"), false);
  } finally {
    await browser?.close(); await vite?.close();
    if (schemaCreated) await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end(); await rm(folder, { recursive: true, force: true });
  }
});
