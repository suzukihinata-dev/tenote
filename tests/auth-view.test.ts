import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { Window } from "happy-dom";
import type { HTMLInputElement, HTMLButtonElement, HTMLElement as HappyHTMLElement } from "happy-dom";
import { mountAuthView, type AuthService } from "../src/ui/auth/auth-view.ts";

test("ログイン・ログアウトで認証状態を切り替え、パスワードを消す", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let current: { email: string } | null = null;
  let credentials: string[] = [];
  const auth: AuthService = {
    async currentUser() { return current; },
    async signIn(email, password) { credentials = [email, password]; current = { email }; },
    async signUp() {},
    async signOut() { current = null; },
  };
  mountAuthView(root as unknown as HTMLElement, auth);
  await window.happyDOM.waitUntilComplete();
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = "test@example.org";
  const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  password.value = "example-password";
  root.querySelector("form")!.requestSubmit();
  await window.happyDOM.waitUntilComplete();
  deepStrictEqual(credentials, ["test@example.org", "example-password"]);
  strictEqual(password.value, "");
  strictEqual(root.textContent?.includes("test@example.org でログイン中"), true);
  Array.from(root.querySelectorAll("button")).find((button) => button.textContent === "ログアウト")!.click();
  await window.happyDOM.waitUntilComplete();
  strictEqual(root.textContent?.includes("ログアウトしました"), true);
  strictEqual((root.querySelector("form")!.parentElement as HappyHTMLElement).hidden, false);
  // 押したログアウトボタンが消えるため、キーボードで操作を続けられるようログイン欄の最初の入力欄へフォーカスを移す。
  strictEqual(window.document.activeElement, root.querySelector('input[type="email"]'));
  await window.happyDOM.close();
});

test("認証失敗時は情報を表示せず、再試行できる", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let attempts = 0;
  mountAuthView(root as unknown as HTMLElement, {
    async currentUser() { return null; },
    async signIn() { attempts++; throw new Error("secret internal detail"); },
    async signUp() {}, async signOut() {},
  });
  await window.happyDOM.waitUntilComplete();
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = "test@example.org";
  const password = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  password.value = "test-password";
  root.querySelector("form")!.requestSubmit();
  await window.happyDOM.waitUntilComplete();
  strictEqual(attempts, 1);
  strictEqual(password.value, "");
  strictEqual(root.textContent?.includes("ログインできませんでした"), true);
  strictEqual(root.textContent?.includes("secret internal detail"), false);
  strictEqual(root.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled, false);
  await window.happyDOM.close();
});

test("登録後にセッションがなければ確認を案内し、ログイン済みと表示しない", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let registration: string[] = [];
  mountAuthView(root as unknown as HTMLElement, {
    async currentUser() { return null; }, async signIn() {},
    async signUp(name, email, password) { registration = [name, email, password]; },
    async signOut() {},
  });
  await window.happyDOM.waitUntilComplete();
  Array.from(root.querySelectorAll("button")).find((button) => button.textContent === "アカウントを作成する")!.click();
  root.querySelector<HTMLInputElement>('input[autocomplete="name"]')!.value = "利用者";
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = "test@example.org";
  root.querySelector<HTMLInputElement>('input[type="password"]')!.value = "test-password";
  root.querySelector("form")!.requestSubmit();
  await window.happyDOM.waitUntilComplete();
  deepStrictEqual(registration, ["利用者", "test@example.org", "test-password"]);
  strictEqual(root.textContent?.includes("メールの確認が必要な場合"), true);
  strictEqual(root.textContent?.includes("でログイン中"), false);
  await window.happyDOM.close();
});
