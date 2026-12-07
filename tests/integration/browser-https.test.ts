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
import { createPostgresCredentialRepository } from "../../server/auth/neon-credentials.ts";
import { createPostgresSessionRepository } from "../../server/auth/neon-sessions.ts";
import { createCredentialService } from "../../server/auth/credentials.ts";
import { createSessionService } from "../../server/auth/sessions.ts";
import { createAuthHttpHandler } from "../../server/auth/http-prototype.ts";
import { createPostgresAuthRateLimiter } from "../../server/auth/postgres-rate-limit.ts";
import { createPostgresDocumentRepository } from "../../server/documents/postgres-documents.ts";
import { createPostgresRecoveryRepository } from "../../server/documents/postgres-recovery.ts";
import { createPostgresShareRepository } from "../../server/documents/postgres-shares.ts";
import { createDocumentHttpHandler } from "../../server/documents/http-prototype.ts";
import { createShareHttpHandler } from "../../server/documents/share-http-prototype.ts";

const address = process.env.TENOTE_TEST_DATABASE_URL;
if (!address) throw new Error("TENOTE_TEST_DATABASE_URL が必要です");
const target = new URL(address);
if (target.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/tenote_test") throw new Error("ローカルの tenote_test DB が必要です");
const executablePath = [process.env.TENOTE_CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/chromium", "/usr/bin/google-chrome"].find(value => value && existsSync(value));
if (!executablePath) throw new Error("Chrome または Chromium が必要です");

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
    for (const path of ["../../server/documents/sql/documents.candidate.sql", "../../server/documents/sql/shares.candidate.sql", "../../server/auth/sql/credentials.candidate.sql", "../../server/auth/sql/sessions.candidate.sql", "../../server/auth/sql/rate-limit.candidate.sql"]) await client.query(await readFile(new URL(path, import.meta.url), "utf8"));
    const query = async (sql: string, values: string[]) => (await client.query(sql, values)).rows;
    const credentials = await createCredentialService(createPostgresCredentialRepository(query));
    const sessions = createSessionService(createPostgresSessionRepository(query));
    const documents = createPostgresDocumentRepository(query);
    const recovery = createPostgresRecoveryRepository(query);
    const shares = createPostgresShareRepository(query);
    const key = join(folder, "key.pem"); const cert = join(folder, "cert.pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
    let origin = "";
    let auth!: ReturnType<typeof createAuthHttpHandler>;
    let documentHttp!: ReturnType<typeof createDocumentHttpHandler>;
    let shareHttp!: ReturnType<typeof createShareHttpHandler>;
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
          const response = await (req.url!.startsWith("/auth/") ? auth(request) : req.url!.startsWith("/api/documents") ? documentHttp(request) : shareHttp(request));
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
    const rateLimiter = createPostgresAuthRateLimiter(query, async () => "local-test-client", Buffer.alloc(32, 7));
    auth = createAuthHttpHandler({ origin, credentials, sessions, sessionTtlMs: 600_000, rateLimiter });
    documentHttp = createDocumentHttpHandler({ origin, documents, recovery, sessions });
    shareHttp = createShareHttpHandler({ origin, shares, sessions });
    browser = await chromium.launch({ executablePath, headless: true });
    const author = await browser.newContext({ ignoreHTTPSErrors: true });
    const reader = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await author.newPage();
    const viewer = await reader.newPage();
    page.setDefaultTimeout(5000); viewer.setDefaultTimeout(5000);
    const mount = async (targetPage: Page) => {
      await targetPage.evaluate(async () => {
        const path = "/src/ui/app.ts";
        const { mountApp } = await import(path);
        document.body.replaceChildren(document.createElement("div"));
        mountApp(document.querySelector("div"), { experimentalHttpTransport: (url: string, init: RequestInit) => fetch(url, { ...init, credentials: "same-origin" }) });
      });
    };
    await page.goto(origin); await mount(page);
    await page.getByRole("button", { name: "アカウントを作成する" }).click();
    await page.locator('input[autocomplete="username"]').fill("browser-test");
    await page.locator('input[type="password"]').fill("test-only-password");
    await page.getByRole("button", { name: "アカウントを作成", exact: true }).click();
    await page.getByText("登録手続きを受け付けました。ログインをお試しください。").waitFor();
    await page.locator('input[type="password"]').fill("test-only-password");
    await page.getByRole("button", { name: "ログイン", exact: true }).click();
    await page.getByRole("button", { name: "新しい文書" }).click();
    const cookies = await author.cookies();
    assert.ok(cookies.some(cookie => cookie.name === "__Host-tenote-session" && cookie.secure && cookie.httpOnly && cookie.sameSite === "Strict"));
    await page.getByLabel("タイトル").fill("実通信の文書");
    await page.getByLabel("本文").fill("本文の確認");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.reload(); await mount(page);
    await page.getByRole("button", { name: "実通信の文書", exact: true }).click();
    assert.equal(await page.getByLabel("本文").inputValue(), "本文の確認");
    await page.getByRole("button", { name: "「実通信の文書」を共有" }).click();
    await page.getByRole("button", { name: "共有リンクを作成" }).click();
    const shareUrl = await page.getByLabel("共有 URL（この画面で控えてください）").inputValue();
    await viewer.goto(shareUrl); await mount(viewer);
    await viewer.getByText("共有文書は閲覧専用です。").waitFor();
    await viewer.getByText("本文の確認", { exact: true }).first().waitFor();
    assert.equal((await reader.cookies()).some(cookie => cookie.name === "__Host-tenote-session"), false);
    page.once("dialog", dialog => { void dialog.accept(); });
    await page.getByRole("button", { name: /有効の共有を停止/ }).click();
    await page.getByText("共有を停止しました。").waitFor();
    await viewer.reload(); await mount(viewer);
    await viewer.getByText("共有文書が見つからないか、公開が停止されています。").waitFor();
    await page.getByRole("button", { name: "「実通信の文書」を削除" }).click();
    await page.getByRole("button", { name: "削除する" }).click();
    await page.getByRole("button", { name: "削除した文書を表示" }).click();
    await page.getByRole("button", { name: "「実通信の文書」を復元" }).click();
    await page.getByText("文書を復元しました。").waitFor();
    await page.getByRole("button", { name: "実通信の文書", exact: true }).click();
    assert.equal(await page.getByLabel("本文").inputValue(), "本文の確認");
    await page.getByLabel("本文").fill("復元して編集");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "ログアウト", exact: true }).click();
    await page.getByText("ログアウトしました。", { exact: true }).waitFor();
    assert.equal((await author.cookies()).some(cookie => cookie.name === "__Host-tenote-session"), false);
  } finally {
    await browser?.close(); await vite?.close();
    if (schemaCreated) await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end(); await rm(folder, { recursive: true, force: true });
  }
});
