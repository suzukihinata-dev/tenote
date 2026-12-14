import { confirmDialog } from "../confirm-dialog.ts";
/** ユーザー名・パスワード認証画面。同一オリジンの HTTP API は呼び出し側から受け取る。 */
export type UsernameAuthTransport = (path: string, init: {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}) => Promise<Response>;

/** HTTP API 版のユーザー名・パスワード認証画面。 */
export function mountUsernameAuthPrototype(root: HTMLElement, transport: UsernameAuthTransport | null, options: {
  /** ログイン状態が変わったときに呼ぶ。fromForm は、この画面のフォームやボタンの操作で変わったか（フォーカスの移動先を決めるため）。 */
  onAuthenticatedChange?: (authenticated: boolean, context: { fromForm: boolean }) => void;
  /** 未保存の変更があるときに、利用者へ確認してからログアウトしてよいか返す。 */
  canSignOut?: () => boolean | Promise<boolean>;
  /** 未保存の変更があるか。アカウント削除の確認の文に「保存していない変更も失われる」と足すために使う。 */
  hasUnsavedChanges?: () => boolean;
  /** 指定すると、ログアウトと危険な操作を別の場所へ置く（アカウント設定の並び順を呼び出し側で決めるため）。 */
  slots?: { logout: HTMLElement; danger: HTMLElement };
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
  // ログイン中のユーザー名。このページでログインしたときだけ分かるので、メモリ上にだけ持つ（API の形は変えない）。
  const userInfo = doc.createElement("p");
  userInfo.dataset.accountUser = "";
  let signedInName = "";
  const submit = doc.createElement("button");
  submit.type = "submit";
  submit.className = "button--primary";
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "button--secondary";
  const logout = doc.createElement("button");
  logout.type = "button";
  logout.className = "button--secondary";
  logout.textContent = "ログアウト";
  const dangerZone = doc.createElement("section");
  dangerZone.className = "danger-zone";
  dangerZone.setAttribute("aria-labelledby", "danger-zone-title");
  const dangerTitle = doc.createElement("h3");
  dangerTitle.id = "danger-zone-title";
  dangerTitle.textContent = "危険な操作";
  const accountPanel = doc.createElement("section");
  accountPanel.setAttribute("aria-labelledby", "account-delete-title");
  const accountTitle = doc.createElement("h4");
  accountTitle.id = "account-delete-title";
  accountTitle.textContent = "アカウントの削除";
  const accountExplanation = doc.createElement("p");
  accountExplanation.textContent = "削除すると、このアカウントの記事・共有リンク・ログイン中の端末情報を通常の利用画面から削除します。利用者は元に戻せません。Neon の復元用変更履歴は最大6時間です。Neon の公式ドキュメントにはデータバックアップを30日保持するとあります。削除したデータがバックアップから消える時期は未確認で、運営側の復旧操作により削除前の状態が戻る可能性があります。詳細: ";
  const backupPolicyLink = doc.createElement("a");
  backupPolicyLink.href = "https://neon.com/docs/security/security-overview";
  backupPolicyLink.target = "_blank";
  backupPolicyLink.rel = "noopener noreferrer";
  backupPolicyLink.textContent = "Neon セキュリティ情報";
  accountExplanation.append(backupPolicyLink);
  const showDeleteForm = doc.createElement("button");
  showDeleteForm.type = "button";
  showDeleteForm.className = "button--danger";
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
  confirmDelete.className = "button--danger";
  confirmDelete.textContent = "アカウントと保存データを削除";
  const cancelDelete = doc.createElement("button");
  cancelDelete.type = "button";
  cancelDelete.className = "button--secondary";
  cancelDelete.textContent = "キャンセル";
  // ユーザー名は再読み込み後などメモリに無いことがある。その場合だけ入力してもらう（API は username を求める）。
  const deleteUsernameLabel = doc.createElement("label");
  deleteUsernameLabel.textContent = "本人確認のためユーザー名も入力";
  const deleteUsername = doc.createElement("input");
  deleteUsername.autocomplete = "off";
  deleteUsername.required = true;
  deleteUsernameLabel.append(deleteUsername);
  deleteForm.append(deleteUsernameLabel, deletePasswordLabel, confirmDelete, cancelDelete);
  deleteForm.hidden = true;
  accountPanel.append(accountTitle, accountExplanation, showDeleteForm, deleteForm);
  dangerZone.append(dangerTitle, accountPanel);
  form.append(usernameLabel, passwordLabel, submit, toggle);
  if (options.slots) {
    root.replaceChildren(status, userInfo, recoveryNotice, form);
    options.slots.logout.replaceChildren(logout);
    options.slots.danger.replaceChildren(dangerZone);
  } else root.replaceChildren(status, userInfo, recoveryNotice, form, logout, dangerZone);
  let busy = true;
  let creating = false;
  let authenticated = false;
  let destroyed = false;
  let reported: boolean | undefined;
  // 次のログイン状態の通知が、この画面の操作によるものか。
  let changeFromForm = false;

  function render(): void {
    if (destroyed) return;
    if (reported !== authenticated) {
      reported = authenticated;
      const fromForm = changeFromForm;
      changeFromForm = false;
      options.onAuthenticatedChange?.(authenticated, { fromForm });
    }
    form.hidden = authenticated;
    logout.hidden = !authenticated;
    dangerZone.hidden = !authenticated;
    userInfo.hidden = !authenticated;
    deleteUsernameLabel.hidden = signedInName !== "";
    deleteUsername.required = signedInName === "";
    userInfo.textContent = signedInName ? `ログイン中のユーザー名：${signedInName}` : "ログイン中です";
    if (options.slots) { options.slots.logout.hidden = !authenticated; options.slots.danger.hidden = !authenticated; }
    password.autocomplete = creating ? "new-password" : "current-password";
    submit.textContent = creating ? "アカウントを作成" : "ログイン";
    toggle.textContent = creating ? "ログイン画面へ" : "アカウントを作成する";
    for (const control of [username, password, submit, toggle, logout, showDeleteForm, deleteUsername, deletePassword, confirmDelete, cancelDelete]) control.disabled = busy || !transport;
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

  /** ログイン状態と、サーバーが返したときは本人のユーザー名（再読み込みの後もアカウント設定に出すため）。 */
  async function currentSession(): Promise<{ authenticated: boolean; username: string | null }> {
    if (!transport) throw new Error("not configured");
    const response = await transport("/auth/session", { method: "GET" });
    if (!response.ok) throw new Error("session unavailable");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("authenticated" in data) || typeof data.authenticated !== "boolean") {
      throw new Error("bad session response");
    }
    const name = "username" in data && typeof data.username === "string" && data.username.length > 0 && data.username.length <= 128 ? data.username : null;
    return { authenticated: data.authenticated, username: data.authenticated ? name : null };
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
    // 通信中は入力欄とボタンを無効にするのでフォーカスが失われる。操作したことを先に覚えておく。
    const fromForm = form.contains(doc.activeElement);
    busy = true;
    const selected = creating;
    const payload = JSON.stringify({ username: username.value, password: password.value });
    status.textContent = selected ? "アカウントを作成しています…" : "ログインしています…";
    render();
    void (async () => {
      let registered = false;
      try {
        const post = async (path: string): Promise<Response> => transport(path, {
          method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": await csrf() }, body: payload,
        });
        if (selected) {
          const created = await post("/auth/register");
          if (!created.ok) throw new Error("auth failed");
          registered = true;
        }
        // アカウントを作ったら、同じユーザー名とパスワードでそのままログインする（もう一度入力させない）。
        const response = await post("/auth/login");
        if (!response.ok) throw new Error("auth failed");
        if (!(await currentSession()).authenticated) throw new Error("session unavailable after login");
        authenticated = true;
        changeFromForm = fromForm;
        signedInName = username.value;
        creating = false;
        // 登録の応答は既存のユーザー名でも同じなので、「作成した」とは断定しない。
        status.textContent = "ログインしました。";
      } catch {
        if (registered) creating = false;
        status.textContent = registered ? "アカウントを作成できませんでした。別のユーザー名を試すか、ログインしてください。"
          : selected ? "アカウントを作成できませんでした。" : "ログインできませんでした。";
      } finally {
        password.value = "";
        busy = false;
        render();
      }
    })();
  });
  function signOut(): void {
    if (busy || !transport) return;
    void (async () => {
      if (options.canSignOut && !await options.canSignOut()) return;
      if (busy || destroyed) return;
      performSignOut();
    })();
  }
  function performSignOut(): void {
    if (!transport) return;
    let signedOut = false;
    busy = true;
    status.textContent = "ログアウトしています…";
    render();
    void (async () => {
      try {
        const token = await csrf();
        const response = await transport("/auth/logout", { method: "POST", headers: { "X-CSRF-Token": token } });
        if (!response.ok) throw new Error("logout failed");
        authenticated = false;
        signedInName = "";
        signedOut = true;
        status.textContent = "ログアウトしました。";
      } catch { status.textContent = "ログアウトできませんでした。"; }
      finally {
        password.value = ""; busy = false; render();
        // 押したログアウトのボタンは消えるので、フォーカスが失われていたらログイン欄の最初の入力欄へ移す。
        const active = doc.activeElement;
        if (signedOut && (!active || active === doc.body || active.closest("[hidden]") || (active instanceof HTMLButtonElement && active.disabled))) username.focus();
      }
    })();
  }
  logout.addEventListener("click", signOut);

  showDeleteForm.addEventListener("click", () => {
    if (busy || !authenticated) return;
    deleteForm.hidden = false;
    showDeleteForm.hidden = true;
    (signedInName ? deletePassword : deleteUsername).focus();
  });
  cancelDelete.addEventListener("click", () => {
    if (busy) return;
    deletePassword.value = "";
    deleteUsername.value = "";
    deleteForm.hidden = true;
    showDeleteForm.hidden = false;
    showDeleteForm.focus();
  });
  deleteForm.addEventListener("submit", event => {
    event.preventDefault();
    if (busy || !transport || !authenticated || !deleteForm.reportValidity()) return;
    void (async () => {
      // 未保存の変更の確認は別に出さず、削除の確認の文に含めて1回にまとめる。
      const unsaved = options.hasUnsavedChanges?.() ? "保存していない変更も失われます。" : "";
      if (!await confirmDialog(doc, {
        title: "アカウントを削除しますか？",
        message: `${unsaved}アカウント、保存した記事、共有リンクを削除します。利用者は元に戻せません。運営側の復旧操作で削除前の状態が戻ることがあります。`,
        confirmLabel: "アカウントと保存データを削除", danger: true,
      })) return;
      if (busy || destroyed || !authenticated) return;
      performDeleteAccount();
    })();
  });
  function performDeleteAccount(): void {
    if (!transport) return;
    busy = true;
    status.textContent = "アカウントと保存データを削除しています…";
    render();
    void (async () => {
      let removed = false;
      try {
        const token = await csrf();
        const response = await transport("/auth/delete-account", {
          method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
          body: JSON.stringify({ username: signedInName || deleteUsername.value, password: deletePassword.value }),
        });
        if (!response.ok) throw new Error("account deletion failed");
        authenticated = false;
        signedInName = "";
        removed = true;
        deletePassword.value = "";
        deleteUsername.value = "";
        deleteForm.hidden = true;
        showDeleteForm.hidden = false;
        status.textContent = "アカウントと保存データを削除しました。";
      } catch { status.textContent = "アカウントを削除できませんでした。入力内容と接続を確認してください。"; }
      finally { deletePassword.value = ""; busy = false; render(); if (removed) username.focus(); }
    })();
 }

  render();
  if (!transport) { status.textContent = "認証サービスが設定されていません。"; busy = false; render(); }
  else void (async () => {
    status.textContent = "ログイン状態を確認しています…";
    try {
      const session = await currentSession();
      authenticated = session.authenticated;
      if (session.username) signedInName = session.username;
      // ログイン中の表示（ユーザー名の行）が別にあるので、重ねて出さない。
      status.textContent = authenticated ? "" : "ログインしてください。";
    } catch { status.textContent = "ログイン状態を確認できませんでした。"; }
    finally { busy = false; render(); }
  })();
  return { destroy(): void {
    destroyed = true; password.value = ""; root.replaceChildren();
    if (options.slots) { options.slots.logout.replaceChildren(); options.slots.danger.replaceChildren(); }
  }, signOut };
}
