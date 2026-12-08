/** ユーザー名・パスワード認証画面。同一オリジンの HTTP API は呼び出し側から受け取る。 */
export type UsernameAuthTransport = (path: string, init: {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}) => Promise<Response>;

/** HTTP API 版のユーザー名・パスワード認証画面。 */
export function mountUsernameAuthPrototype(root: HTMLElement, transport: UsernameAuthTransport | null, options: {
  onAuthenticatedChange?: (authenticated: boolean) => void;
  canSignOut?: () => boolean;
} = {}): { destroy(): void } {
  const doc = root.ownerDocument;
  const status = doc.createElement("p");
  status.setAttribute("role", "status");
  const recoveryNotice = doc.createElement("p");
  recoveryNotice.setAttribute("role", "note");
  recoveryNotice.textContent = "ユーザー名またはパスワードを忘れた場合の復旧機能はありません。忘れないように保管してください。";
  const form = doc.createElement("form");
  const usernameLabel = doc.createElement("label");
  usernameLabel.textContent = "ユーザー名";
  const username = doc.createElement("input");
  username.autocomplete = "username";
  username.required = true;
  usernameLabel.append(username);
  const passwordLabel = doc.createElement("label");
  passwordLabel.textContent = "パスワード";
  const password = doc.createElement("input");
  password.type = "password";
  password.required = true;
  passwordLabel.append(password);
  const submit = doc.createElement("button");
  submit.type = "submit";
  const toggle = doc.createElement("button");
  toggle.type = "button";
  const logout = doc.createElement("button");
  logout.type = "button";
  logout.textContent = "ログアウト";
  form.append(usernameLabel, passwordLabel, submit, toggle);
  root.replaceChildren(status, recoveryNotice, form, logout);
  let busy = true;
  let creating = false;
  let authenticated = false;
  let destroyed = false;
  let reported: boolean | undefined;

  function render(): void {
    if (destroyed) return;
    if (reported !== authenticated) {
      reported = authenticated;
      options.onAuthenticatedChange?.(authenticated);
    }
    form.hidden = authenticated;
    logout.hidden = !authenticated;
    password.autocomplete = creating ? "new-password" : "current-password";
    submit.textContent = creating ? "アカウントを作成" : "ログイン";
    toggle.textContent = creating ? "ログイン画面へ" : "アカウントを作成する";
    for (const control of [username, password, submit, toggle, logout]) control.disabled = busy || !transport;
  }

  async function csrf(): Promise<string> {
    if (!transport) throw new Error("not configured");
    const result = await transport("/auth/csrf", { method: "GET" });
    if (!result.ok) throw new Error("csrf unavailable");
    const data: unknown = await result.json();
    if (!data || typeof data !== "object" || !("csrfToken" in data) ||
        typeof data.csrfToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.csrfToken)) throw new Error("bad csrf response");
    return data.csrfToken;
  }

  async function currentSession(): Promise<boolean> {
    if (!transport) throw new Error("not configured");
    const response = await transport("/auth/session", { method: "GET" });
    if (!response.ok) throw new Error("session unavailable");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("authenticated" in data) || typeof data.authenticated !== "boolean") {
      throw new Error("bad session response");
    }
    return data.authenticated;
  }

  toggle.addEventListener("click", () => {
    if (busy || !transport) return;
    creating = !creating;
    password.value = "";
    status.textContent = "";
    render();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !transport || !form.reportValidity()) return;
    busy = true;
    const selected = creating;
    const payload = JSON.stringify({ username: username.value, password: password.value });
    status.textContent = selected ? "アカウントを作成しています…" : "ログインしています…";
    render();
    void (async () => {
      try {
        const token = await csrf();
        const response = await transport(selected ? "/auth/register" : "/auth/login", {
          method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: payload,
        });
        if (!response.ok) throw new Error("auth failed");
        if (selected) { creating = false; status.textContent = "登録手続きを受け付けました。ログインをお試しください。"; }
        else {
          if (!await currentSession()) throw new Error("session unavailable after login");
          authenticated = true;
          status.textContent = "ログインしました。";
        }
      } catch {
        status.textContent = selected ? "アカウントを作成できませんでした。" : "ログインできませんでした。";
      } finally {
        password.value = "";
        busy = false;
        render();
      }
    })();
  });
  logout.addEventListener("click", () => {
    if (busy || !transport || (options.canSignOut && !options.canSignOut())) return;
    busy = true;
    status.textContent = "ログアウトしています…";
    render();
    void (async () => {
      try {
        const token = await csrf();
        const response = await transport("/auth/logout", { method: "POST", headers: { "X-CSRF-Token": token } });
        if (!response.ok) throw new Error("logout failed");
        authenticated = false;
        status.textContent = "ログアウトしました。";
      } catch { status.textContent = "ログアウトできませんでした。"; }
      finally { password.value = ""; busy = false; render(); }
    })();
  });

  render();
  if (!transport) { status.textContent = "認証サービスが設定されていません。"; busy = false; render(); }
  else void (async () => {
    status.textContent = "ログイン状態を確認しています…";
    try {
      authenticated = await currentSession();
      status.textContent = authenticated ? "ログイン中です。" : "ログインしてください。";
    } catch { status.textContent = "ログイン状態を確認できませんでした。"; }
    finally { busy = false; render(); }
  })();
  return { destroy(): void { destroyed = true; password.value = ""; root.replaceChildren(); } };
}
