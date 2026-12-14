import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import type { HTMLInputElement, HTMLButtonElement } from "happy-dom";
import { mountUsernameAuthPrototype, type UsernameAuthTransport } from "../src/ui/auth/username-auth-prototype.ts";
import { createAuthHttpHandler } from "../server/auth/http-prototype.ts";
import { createSessionService, type SessionRecord } from "../server/auth/sessions.ts";

function createFakeTransport(): UsernameAuthTransport {
  const origin = "https://tenote.test";
  const users = new Map<string, string>();
  const sessions = new Map<string, SessionRecord>();
  const sessionService = createSessionService({
    async create(record) { sessions.set(record.tokenHash, { ...record }); },
    async findByTokenHash(hash) { return sessions.get(hash) ?? null; },
    async deleteByTokenHash(hash) { sessions.delete(hash); },
  }, () => 1000);
  const handler = createAuthHttpHandler({ origin, sessionTtlMs: 1000, sessions: sessionService,
    rateLimiter: { async allow() { return true; }, async allowCredentials() { return true; } }, credentials: {
      async register(username, password) {
        if (typeof username !== "string" || typeof password !== "string" || users.has(username)) return null;
        users.set(username, password);
        return { id: username };
      },
      async authenticate(username, password) {
        return typeof username === "string" && users.get(username) === password ? { id: username } : null;
      },
    },
  });
  const cookies = new Map<string, string>();
  return async (path, init) => {
    const headers = new Headers(init.headers);
    if (init.method === "POST") headers.set("Origin", origin);
    if (cookies.size) headers.set("Cookie", [...cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    const response = await handler(new Request(`${origin}${path}`, { method: init.method, headers, body: init.body }));
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) {
      const [name, value] = setCookie.split(";")[0].split("=");
      if (/Max-Age=0/.test(setCookie)) cookies.delete(name);
      else cookies.set(name, value);
    }
    return response;
  };
}

test("偽 HTTP によるユーザー名登録・ログイン・ログアウトでパスワードを消去する", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const view = mountUsernameAuthPrototype(root as unknown as HTMLElement, createFakeTransport());
  await window.happyDOM.waitUntilComplete();
  assert.match(root.textContent!, /復旧機能はありません/);
  assert.match(root.textContent!, /ログインしてください/);
  root.querySelectorAll("button")[1].click();
  const username = root.querySelector<HTMLInputElement>('input[autocomplete="username"]')!;
  const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  username.value = "木村";
  password.value = "秘密のパスワード";
  root.querySelector("form")!.requestSubmit();
  await window.happyDOM.waitUntilComplete();
  assert.equal(password.value, "");
  // アカウントを作ったら、パスワードを入れ直さなくても、そのままログインした状態になる。
  assert.match(root.textContent!, /ログインしました/);
  assert.equal(root.querySelector("form")!.hidden, true);
  assert.match(root.querySelector("[data-account-user]")!.textContent!, /ログイン中のユーザー名：木村/);
  [...root.querySelectorAll("button")].find((button) => button.textContent === "ログアウト")!.click();
  await window.happyDOM.waitUntilComplete();
  assert.match(root.textContent!, /ログアウトしました/);
  view.destroy();
  assert.equal(root.childNodes.length, 0);
  await window.happyDOM.close();
});

test("未設定は送信不可、接続失敗時は秘密を表示せず再試行可能", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  mountUsernameAuthPrototype(root as unknown as HTMLElement, null);
  assert.match(root.textContent!, /設定されていません/);
  assert.equal(root.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.disabled, true);
  mountUsernameAuthPrototype(root as unknown as HTMLElement, async (path) => {
    if (path === "/auth/session") return Response.json({ authenticated: false });
    throw new Error("secret internal detail");
  });
  await window.happyDOM.waitUntilComplete();
  root.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.value = "user";
  const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  password.value = "secret-password";
  root.querySelector("form")!.requestSubmit();
  await window.happyDOM.waitUntilComplete();
  assert.equal(password.value, "");
  assert.match(root.textContent!, /ログインできませんでした/);
  assert.doesNotMatch(root.textContent!, /secret/);
  assert.equal(root.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled, false);
  await window.happyDOM.close();
});

test("ログイン応答が成功してもセッション未成立や確認失敗を成功扱いしない", async () => {
  for (const failCheck of [false, true]) {
    const window = new Window();
    const root = window.document.createElement("main");
    window.document.body.append(root);
    let sessionCalls = 0;
    mountUsernameAuthPrototype(root as unknown as HTMLElement, async (path) => {
      if (path === "/auth/session") {
        sessionCalls++;
        if (failCheck && sessionCalls > 1) throw new Error("session check failed");
        return Response.json({ authenticated: false });
      }
      if (path === "/auth/csrf") return Response.json({ csrfToken: "A".repeat(43) });
      if (path === "/auth/login") return Response.json({ ok: true });
      throw new Error("unexpected request");
    });
    await window.happyDOM.waitUntilComplete();
    root.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.value = "user";
    const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
    password.value = "password";
    root.querySelector("form")!.requestSubmit();
    await window.happyDOM.waitUntilComplete();
    assert.equal(sessionCalls, 2);
    assert.equal(password.value, "");
    assert.match(root.textContent!, /ログインできませんでした/);
    assert.doesNotMatch(root.textContent!, /ログインしました/);
    assert.equal(root.querySelector("form")!.hidden, false);
    await window.happyDOM.close();
  }
});

test("非同期処理中は二重送信を防ぐ", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let release!: (response: Response) => void;
  let csrfCalls = 0;
  const wait = new Promise<Response>((resolve) => { release = resolve; });
  mountUsernameAuthPrototype(root as unknown as HTMLElement, async (path) => {
    if (path === "/auth/session") return Response.json({ authenticated: false });
    if (path === "/auth/csrf") { csrfCalls++; return wait; }
    return new Response(null, { status: 503 });
  });
  await window.happyDOM.waitUntilComplete();
  root.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.value = "user";
  const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  password.value = "password";
  const form = root.querySelector("form")!;
  form.requestSubmit();
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(csrfCalls, 1);
  release(Response.json({ csrfToken: "A".repeat(43) }));
  await window.happyDOM.waitUntilComplete();
  assert.equal(password.value, "");
  assert.equal(csrfCalls, 1);
  await window.happyDOM.close();
});

test("アカウント作成後のログインに失敗したら、別のユーザー名かログインを案内してパスワードを消す", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  mountUsernameAuthPrototype(root as unknown as HTMLElement, async (path) => {
    if (path === "/auth/session") return Response.json({ authenticated: false });
    if (path === "/auth/csrf") return Response.json({ csrfToken: "A".repeat(43) });
    if (path === "/auth/register") return new Response(null, { status: 202 });
    return new Response(null, { status: 401 });
  });
  await window.happyDOM.waitUntilComplete();
  root.querySelectorAll("button")[1].click();
  root.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.value = "user";
  const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  password.value = "password";
  root.querySelector("form")!.requestSubmit();
  await window.happyDOM.waitUntilComplete();
  assert.equal(password.value, "");
  assert.match(root.textContent!, /アカウントを作成できませんでした。別のユーザー名を試すか、ログインしてください。/);
  assert.equal(root.querySelector("form")!.hidden, false);
  await window.happyDOM.close();
});
