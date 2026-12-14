export interface AuthUser { email: string }
export interface AuthService {
  currentUser(): Promise<AuthUser | null>;
  signIn(email: string, password: string): Promise<void>;
  signUp(name: string, email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
}

/** 認証情報の保持や認証処理は認証サービスに任せる。 */
export function mountAuthView(root: HTMLElement, auth: AuthService, options: {
  onUserChange?: (user: AuthUser | null) => void;
  canSignOut?: () => boolean | Promise<boolean>;
  /** 指定すると、ログアウトのボタンを別の場所へ置く（アカウント設定の並び順を呼び出し側で決めるため）。 */
  logoutSlot?: HTMLElement;
} = {}): { signOut(): void } {
  const dom = root.ownerDocument;
  const status = dom.createElement("p");
  status.setAttribute("role", "status");
  const area = dom.createElement("div");
  const userArea = dom.createElement("div");
  root.replaceChildren(status, area, userArea);
  const form = dom.createElement("form");
  const nameLabel = dom.createElement("label");
  nameLabel.textContent = "名前";
  const name = dom.createElement("input");
  name.autocomplete = "name";
  nameLabel.append(name);
  const emailLabel = dom.createElement("label");
  emailLabel.textContent = "メールアドレス";
  const email = dom.createElement("input");
  email.type = "email";
  email.autocomplete = "email";
  email.required = true;
  emailLabel.append(email);
  const passwordLabel = dom.createElement("label");
  passwordLabel.textContent = "パスワード";
  const password = dom.createElement("input");
  password.type = "password";
  password.autocomplete = "current-password";
  password.required = true;
  passwordLabel.append(password);
  const submit = dom.createElement("button");
  submit.type = "submit";
  submit.className = "button--primary";
  const toggle = dom.createElement("button");
  toggle.type = "button";
  toggle.className = "button--secondary";
  const logout = dom.createElement("button");
  logout.type = "button";
  logout.className = "button--secondary";
  logout.textContent = "ログアウト";
  form.append(nameLabel, emailLabel, passwordLabel, submit, toggle);
  area.append(form);
  let creating = false;
  let busy = true;
  let user: AuthUser | null = null;
  let reported: AuthUser | null | undefined;

  function render(): void {
    if (reported !== user) {
      reported = user;
      options.onUserChange?.(user);
    }
    area.hidden = user !== null;
    userArea.hidden = user === null;
    nameLabel.hidden = !creating;
    name.required = creating;
    password.autocomplete = creating ? "new-password" : "current-password";
    submit.textContent = creating ? "アカウントを作成" : "ログイン";
    toggle.textContent = creating ? "ログイン画面へ" : "アカウントを作成する";
    for (const control of [name, email, password, submit, toggle, logout]) control.disabled = busy;
    if (user) {
      const info = dom.createElement("p");
      info.textContent = `${user.email} でログイン中です。`;
      userArea.replaceChildren(info);
      if (options.logoutSlot) { options.logoutSlot.replaceChildren(logout); options.logoutSlot.hidden = false; }
      else userArea.append(logout);
    } else {
      userArea.replaceChildren();
      if (options.logoutSlot) { options.logoutSlot.replaceChildren(); options.logoutSlot.hidden = true; }
    }
  }
  toggle.addEventListener("click", () => {
    creating = !creating;
    password.value = "";
    status.textContent = "";
    render();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    busy = true;
    const address = email.value.trim();
    const secret = password.value;
    const displayName = name.value.trim();
    const signup = creating;
    status.textContent = signup ? "アカウントを作成しています…" : "ログインしています…";
    render();
    void (async () => {
      try {
        if (signup) await auth.signUp(displayName, address, secret);
        else await auth.signIn(address, secret);
        user = await auth.currentUser();
        // 作成できたら、次にログアウトしたときに作成のフォームのまま出さないよう、ログインのフォームへ戻しておく。
        if (signup) { creating = false; name.value = ""; }
        status.textContent = user ? "ログインしました。" : "メールの確認が必要な場合は、届いた案内を確認してからログインしてください。";
      } catch {
        status.textContent = signup ? "アカウントを作成できませんでした。入力内容を確認して再試行してください。" : "ログインできませんでした。入力内容を確認して再試行してください。";
      } finally {
        password.value = "";
        busy = false;
        render();
      }
    })();
  });
  function signOut(): void {
    if (busy) return;
    void (async () => {
      if (options.canSignOut && !await options.canSignOut()) return;
      if (busy) return;
      performSignOut();
    })();
  }
  function performSignOut(): void {
    busy = true;
    status.textContent = "ログアウトしています…";
    render();
    void (async () => {
      let signedOut = false;
      try {
        await auth.signOut();
        user = null;
        signedOut = true;
        // ログアウトの後はログインのフォームを出す（作成のフォームのまま残さない）。
        creating = false;
        name.value = "";
        status.textContent = "ログアウトしました。";
      } catch { status.textContent = "ログアウトできませんでした。もう一度お試しください。"; }
      finally { busy = false; render(); }
      // 押したボタンが消えるため、キーボードで操作を続けられるようにログイン欄の最初の入力欄へ移す。
      if (signedOut) email.focus();
    })();
  }
  logout.addEventListener("click", signOut);
  status.textContent = "ログイン状態を確認しています…";
  render();
  void (async () => {
    try {
      user = await auth.currentUser();
      status.textContent = user ? "" : "ログインしてください。";
    } catch { status.textContent = "ログイン状態を確認できませんでした。接続を確認して再読み込みしてください。"; }
    finally { busy = false; render(); }
  })();
  return { signOut };
}
