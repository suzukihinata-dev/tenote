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
} = {}): { destroy(): void; signOut(): void } {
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
  const accountPanel = doc.createElement("section");
  accountPanel.setAttribute("aria-labelledby", "account-delete-title");
  const accountTitle = doc.createElement("h3");
  accountTitle.id = "account-delete-title";
  accountTitle.textContent = "アカウントの削除";
  const accountExplanation = doc.createElement("p");
  accountExplanation.textContent = "削除すると、このアカウントの文書・共有リンク・ログイン中の端末情報を通常の利用画面から削除します。利用者は元に戻せません。Neon の復元用変更履歴は最大6時間です。Neon の公開文書にはデータバックアップを30日保持するとあります。削除したデータがバックアップから消える時期は未確認で、運営側の復旧操作により削除前の状態が戻る可能性があります。詳細: ";
  const backupPolicyLink = doc.createElement("a");
  backupPolicyLink.href = "https://neon.com/docs/security/security-overview";
  backupPolicyLink.target = "_blank";
  backupPolicyLink.rel = "noopener noreferrer";
  backupPolicyLink.textContent = "Neon セキュリティ情報";
  accountExplanation.append(backupPolicyLink);
  const showDeleteForm = doc.createElement("button");
  showDeleteForm.type = "button";
  showDeleteForm.textContent = "アカウント削除へ進む";
  const deleteForm = doc.createElement("form");
  const deletePasswordLabel = doc.createElement("label");
  deletePasswordLabel.textContent = "本人確認のため現在のパスワードを入力";
  const deletePassword = doc.createElement("input");
  deletePassword.type = "password";
  deletePassword.autocomplete = "current-password";
  deletePassword.required = true;
  deletePasswordLabel.append(deletePassword);
  const confirmDelete = doc.createElement("button");
  confirmDelete.type = "submit";
  confirmDelete.textContent = "アカウントと保存データを削除";
  const cancelDelete = doc.createElement("button");
  cancelDelete.type = "button";
  cancelDelete.textContent = "キャンセル";
  deleteForm.append(deletePasswordLabel, confirmDelete, cancelDelete);
  deleteForm.hidden = true;
  accountPanel.append(accountTitle, accountExplanation, showDeleteForm, deleteForm);
  form.append(usernameLabel, passwordLabel, submit, toggle);
  root.replaceChildren(status, recoveryNotice, form, logout, accountPanel);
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
    accountPanel.hidden = !authenticated;
    password.autocomplete = creating ? "new-password" : "current-password";
    submit.textContent = creating ? "アカウントを作成" : "ログイン";
    toggle.textContent = creating ? "ログイン画面へ" : "アカウントを作成する";
    for (const control of [username, password, submit, toggle, logout, showDeleteForm, deletePassword, confirmDelete, cancelDelete]) control.disabled = busy || !transport;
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
  function signOut(): void {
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
  }
  logout.addEventListener("click", signOut);

  showDeleteForm.addEventListener("click", () => {
    if (busy || !authenticated) return;
    deleteForm.hidden = false;
    showDeleteForm.hidden = true;
    deletePassword.focus();
  });
  cancelDelete.addEventListener("click", () => {
    if (busy) return;
    deletePassword.value = "";
    deleteForm.hidden = true;
    showDeleteForm.hidden = false;
    showDeleteForm.focus();
  });
  deleteForm.addEventListener("submit", event => {
    event.preventDefault();
    if (busy || !transport || !authenticated || !deleteForm.reportValidity()) return;
    if (options.canSignOut && !options.canSignOut()) return;
    if (!doc.defaultView?.confirm("アカウント、保存文書、共有リンクを削除します。利用者は元に戻せません。運営側の復旧操作で削除前の状態が戻ることがあります。削除してよいですか？")) return;
    busy = true;
    status.textContent = "アカウントと保存データを削除しています…";
    render();
    void (async () => {
      let removed = false;
      try {
        const token = await csrf();
        const response = await transport("/auth/delete-account", {
          method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
          body: JSON.stringify({ username: username.value, password: deletePassword.value }),
        });
        if (!response.ok) throw new Error("account deletion failed");
        authenticated = false;
        removed = true;
        deletePassword.value = "";
        deleteForm.hidden = true;
        showDeleteForm.hidden = false;
        status.textContent = "アカウントと保存データを削除しました。";
      } catch { status.textContent = "アカウントを削除できませんでした。入力内容と接続を確認してください。"; }
      finally { deletePassword.value = ""; busy = false; render(); if (removed) username.focus(); }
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
  return { destroy(): void { destroyed = true; password.value = ""; root.replaceChildren(); }, signOut };
}
