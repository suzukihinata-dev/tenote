import test from "node:test";
import assert from "node:assert/strict";
import { createAuthHttpHandler, type AuthHttpDependencies } from "../server/auth/http-prototype.ts";
import { createSessionService, type SessionRecord, type SessionRepository } from "../server/auth/sessions.ts";

const origin = "https://tenote.example";
const csrfCookieName = "__Host-tenote-csrf";

function setup() {
  let now = 1000;
  const records = new Map<string, SessionRecord>();
  const repository: SessionRepository = {
    async create(record) { records.set(record.tokenHash, { ...record }); },
    async findByTokenHash(hash) { return records.get(hash) ?? null; },
    async deleteByTokenHash(hash) { records.delete(hash); },
  };
  const sessions = createSessionService(repository, () => now);
  const calls: string[] = [];
  const credentials = {
    async register(username: unknown, password: unknown) {
      calls.push("register");
      return username === "user" && password === "password" ? { id: "u1" } : null;
    },
    async authenticate(username: unknown, password: unknown) {
      calls.push("login");
      return username === "user" && password === "password" ? { id: "u1" } : null;
    },
  };
  const deps: AuthHttpDependencies = { origin, sessionTtlMs: 100, credentials, sessions,
    rateLimiter: { async allow() { return true; }, async allowCredentials() { return true; } },
    async deleteAccount(userId) {
      calls.push(`delete:${userId}`);
      for (const [tokenHash, record] of records) if (record.userId === userId) records.delete(tokenHash);
      return userId === "u1";
    } };
  return { deps, calls, advance(time: number) { now = time; } };
}

function req(path: string, method = "GET", headers: Record<string, string> = {}, body?: string): Request {
  return new Request(`${origin}${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
}

async function csrf(handler: (request: Request) => Promise<Response>) {
  const response = await handler(req("/auth/csrf"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const cookie = response.headers.get("set-cookie")!;
  assert.match(cookie, /^__Host-tenote-csrf=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  const token = (await response.json() as { csrfToken: string }).csrfToken;
  return { token, cookie: `${csrfCookieName}=${token}` };
}

function postHeaders(csrfData: { token: string; cookie: string }, extraCookie = "") {
  return { origin, "content-type": "application/json", "x-csrf-token": csrfData.token,
    cookie: csrfData.cookie + (extraCookie ? `; ${extraCookie}` : "") };
}
const loginBody = JSON.stringify({ username: "user", password: "password" });

test("CSRF を取得後に登録・ログイン・期限確認・ログアウトを行う", async () => {
  const state = setup();
  const handler = createAuthHttpHandler(state.deps);
  const csrfData = await csrf(handler);
  const registration = await handler(req("/auth/register", "POST", postHeaders(csrfData), loginBody));
  assert.equal(registration.status, 202);
  const login = await handler(req("/auth/login", "POST", postHeaders(csrfData), loginBody));
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie")!;
  assert.match(setCookie, /^__Host-tenote-session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  const sessionCookie = setCookie.split(";")[0];
  assert.doesNotMatch(await login.text(), /password|u1/);
  let current = await handler(req("/auth/session", "GET", { cookie: sessionCookie }));
  assert.deepEqual(await current.json(), { authenticated: true });
  state.advance(1100);
  current = await handler(req("/auth/session", "GET", { cookie: sessionCookie }));
  assert.deepEqual(await current.json(), { authenticated: false });
  state.advance(1050);
  const logout = await handler(req("/auth/logout", "POST", postHeaders(csrfData, sessionCookie)));
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie")!, /Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Strict/);
  current = await handler(req("/auth/session", "GET", { cookie: sessionCookie }));
  assert.deepEqual(await current.json(), { authenticated: false });
  assert.deepEqual(state.calls, ["register", "login"]);
});

test("アカウント削除は CSRF・有効セッション・現在のパスワードを要求し、成功時に Cookie を消す", async () => {
  const state = setup();
  const handler = createAuthHttpHandler(state.deps);
  const c = await csrf(handler);
  const login = await handler(req("/auth/login", "POST", postHeaders(c), loginBody));
  const sessionCookie = login.headers.get("set-cookie")!.split(";")[0];
  const headers = postHeaders(c, sessionCookie);

  const noSession = await handler(req("/auth/delete-account", "POST", postHeaders(c), loginBody));
  assert.equal(noSession.status, 401);
  const wrongPassword = await handler(req("/auth/delete-account", "POST", headers, JSON.stringify({ username: "user", password: "wrong" })));
  assert.equal(wrongPassword.status, 401);
  assert.equal(state.calls.includes("delete:u1"), false);
  const invalidCsrf = await handler(req("/auth/delete-account", "POST", { ...headers, "x-csrf-token": "B".repeat(43) }, loginBody));
  assert.equal(invalidCsrf.status, 403);

  const removed = await handler(req("/auth/delete-account", "POST", headers, loginBody));
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { ok: true });
  assert.match(removed.headers.get("set-cookie")!, /Max-Age=0/);
  assert.equal(state.calls.at(-1), "delete:u1");
  assert.deepEqual(await (await handler(req("/auth/session", "GET", { cookie: sessionCookie }))).json(), { authenticated: false });
});

test("登録結果によってユーザー名の存在を応答から判別させない", async () => {
  const state = setup();
  const handler = createAuthHttpHandler(state.deps);
  const c = await csrf(handler);
  const a = await handler(req("/auth/register", "POST", postHeaders(c), loginBody));
  const b = await handler(req("/auth/register", "POST", postHeaders(c), JSON.stringify({ username: "other", password: "password" })));
  assert.equal(a.status, 202);
  assert.equal(a.status, b.status);
  assert.equal(await a.text(), await b.text());
});

test("不正な Origin と CSRF、不一致・重複 Cookie は拒否される", async () => {
  const state = setup();
  const handler = createAuthHttpHandler(state.deps);
  const c = await csrf(handler);
  for (const headers of [
    { ...postHeaders(c), origin: "https://evil.example" },
    { ...postHeaders(c), origin: "null" },
    { ...postHeaders(c), origin: "" },
    { ...postHeaders(c), "x-csrf-token": "x".repeat(43) },
    { ...postHeaders(c), cookie: `${c.cookie}; ${c.cookie}` },
    { origin, "content-type": "application/json", cookie: c.cookie },
  ]) assert.equal((await handler(req("/auth/login", "POST", headers, loginBody))).status, 403);
  assert.deepEqual(state.calls, []);
});

test("再ログイン時に古いセッションを失効させ、新しいトークンを発行する", async () => {
  const state = setup();
  const handler = createAuthHttpHandler(state.deps);
  const c = await csrf(handler);
  const first = await handler(req("/auth/login", "POST", postHeaders(c), loginBody));
  const oldCookie = first.headers.get("set-cookie")!.split(";")[0];
  const second = await handler(req("/auth/login", "POST", postHeaders(c, oldCookie), loginBody));
  const newCookie = second.headers.get("set-cookie")!.split(";")[0];
  assert.notEqual(oldCookie, newCookie);
  const oldState = await handler(req("/auth/session", "GET", { cookie: oldCookie }));
  const newState = await handler(req("/auth/session", "GET", { cookie: newCookie }));
  assert.deepEqual(await oldState.json(), { authenticated: false });
  assert.deepEqual(await newState.json(), { authenticated: true });
});

test("レート制限が未設定・障害・拒否のとき認証を実行しない", async () => {
  const state = setup();
  const absent = createAuthHttpHandler({ ...state.deps, rateLimiter: undefined });
  assert.equal((await absent(req("/auth/csrf"))).status, 503);
  const failed = createAuthHttpHandler({ ...state.deps, rateLimiter: { async allow() { throw new Error("secret"); }, async allowCredentials() { return true; } } });
  const failedResponse = await failed(req("/auth/csrf"));
  assert.equal(failedResponse.status, 503);
  assert.doesNotMatch(await failedResponse.text(), /secret/);
  const denied = createAuthHttpHandler({ ...state.deps, rateLimiter: { async allow() { return false; }, async allowCredentials() { return true; } } });
  assert.equal((await denied(req("/auth/csrf"))).status, 429);
  const malformed = createAuthHttpHandler({ ...state.deps, rateLimiter: { async allow() { return undefined as unknown as boolean; }, async allowCredentials() { return true; } } });
  assert.equal((await malformed(req("/auth/csrf"))).status, 429);
  assert.deepEqual(state.calls, []);
});

test("メソッド・本文・認証失敗・保存先障害を検証し秘密を出さない", async () => {
  const state = setup();
  const handler = createAuthHttpHandler(state.deps);
  const c = await csrf(handler);
  assert.equal((await handler(req("/auth/login"))).status, 405);
  assert.equal((await handler(req("/missing"))).status, 404);
  for (const body of ["not-json", "[]", JSON.stringify({ username: "user" }), JSON.stringify({ username: "user", password: "p", extra: "x" }), "x".repeat(4097)]) {
    assert.equal((await handler(req("/auth/login", "POST", postHeaders(c), body))).status, 400);
  }
  const failed = await handler(req("/auth/login", "POST", postHeaders(c), JSON.stringify({ username: "user", password: "wrong" })));
  assert.equal(failed.status, 401);
  assert.equal(failed.headers.get("set-cookie"), null);
  const unavailable = createAuthHttpHandler({ ...state.deps, credentials: {
    ...state.deps.credentials, async authenticate() { throw new Error("SECRET DB PASSWORD"); },
  } });
  const error = await unavailable(req("/auth/login", "POST", postHeaders(c), loginBody));
  assert.equal(error.status, 503);
  assert.doesNotMatch(await error.text(), /SECRET|PASSWORD/);
  assert.equal(error.headers.get("set-cookie"), null);
  assert.equal(error.headers.get("cache-control"), "no-store");
});

test("ユーザー名ごとの制限を確認し、拒否・障害時は認証処理を実行しない", async () => {
  const state = setup();
  let username = "";
  state.deps.rateLimiter = { async allow() { return true; }, async allowCredentials(_request, action, value) { assert.equal(action, "login"); username = value; return false; } };
  const denied = createAuthHttpHandler(state.deps);
  const c = await csrf(denied);
  assert.equal((await denied(req("/auth/login", "POST", postHeaders(c), loginBody))).status, 429);
  assert.equal(username, "user");
  assert.deepEqual(state.calls, []);
  state.deps.rateLimiter = { async allow() { return true; }, async allowCredentials() { throw new Error("unavailable"); } };
  const failed = createAuthHttpHandler(state.deps);
  assert.equal((await failed(req("/auth/login", "POST", postHeaders(c), loginBody))).status, 503);
  assert.deepEqual(state.calls, []);
});

test("ログイン状態の応答は、本人のユーザー名を含め、引けないときや障害ではログイン状態だけを返す", async () => {
  for (const [usernameOf, expected] of [
    [async (id: string) => id === "u1" ? "user" : null, { authenticated: true, username: "user" }],
    [async () => null, { authenticated: true }],
    [async () => { throw new Error("db down"); }, { authenticated: true }],
  ] as const) {
    const state = setup();
    const handler = createAuthHttpHandler({ ...state.deps, credentials: { ...state.deps.credentials, usernameOf } });
    const c = await csrf(handler);
    const login = await handler(req("/auth/login", "POST", postHeaders(c), loginBody));
    const sessionCookie = login.headers.get("set-cookie")!.split(";")[0];
    assert.deepEqual(await (await handler(req("/auth/session", "GET", { cookie: sessionCookie }))).json(), expected);
    // ログインしていない要求には、ユーザー名を返さない。
    assert.deepEqual(await (await handler(req("/auth/session", "GET"))).json(), { authenticated: false });
  }
});
