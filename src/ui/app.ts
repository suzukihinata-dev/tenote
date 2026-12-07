import { createNeonAuthService } from "../infrastructure/neon-auth.ts";
import { mountAuthView, type AuthService } from "./auth/auth-view.ts";
import { mountEditorSessionPrototype } from "./editor/editor-session-prototype.ts";

/** 認証後に文書を編集できる。文書のサーバー保存は未接続。 */
export function mountApp(root: HTMLElement, options: { auth?: AuthService } = {}): void {
  root.innerHTML = `
    <main class="shell">
      <h1>tenote</h1>
      <p>執筆過程を振り返るためのアプリ</p>
      <section aria-labelledby="status-title">
        <h2 id="status-title">アカウント</h2>
        <div data-auth></div>
      </section>
      <section data-documents hidden aria-labelledby="document-title">
        <h2 id="document-title">文書</h2>
        <p>文書の保存機能は準備中です。画面を閉じると入力内容は失われます。必要に応じてテキストを書き出してください。</p>
        <button type="button" data-create>新しい文書</button>
        <div data-editor></div>
      </section>
    </main>`;
  const area = root.querySelector<HTMLElement>("[data-auth]")!;
  const documents = root.querySelector<HTMLElement>("[data-documents]")!;
  const editorArea = root.querySelector<HTMLElement>("[data-editor]")!;
  const dom = root.ownerDocument;
  const win = dom.defaultView;
  let editor: ReturnType<typeof mountEditorSessionPrototype> | null = null;
  const confirmDiscard = (): boolean => !editor || Boolean(win?.confirm("編集中の文書は保存されていません。内容を破棄しますか？"));
  const create = root.querySelector<HTMLButtonElement>("[data-create]")!;
  create.addEventListener("click", () => {
    if (!confirmDiscard()) return;
    editor?.destroy();
    const document = { id: crypto.randomUUID(), title: "", text: "", spans: [], updatedAt: new Date().toISOString() };
    editor = mountEditorSessionPrototype(editorArea, { document, isDirty: false, saveStatus: "idle" }, () => {}, () => {});
    const save = editorArea.querySelector<HTMLButtonElement>("button");
    if (save) save.hidden = true;
    // 作成したらすぐ本文を入力できるよう、キーボードのフォーカスを本文へ移す。
    editorArea.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  });
  win?.addEventListener("beforeunload", event => {
    if (editor) { event.preventDefault(); event.returnValue = ""; }
  });
  const authUrl = import.meta.env.VITE_NEON_AUTH_URL;
  if (!options.auth && !authUrl) {
    area.textContent = "認証サービスが設定されていません。";
    return;
  }
  try { mountAuthView(area, options.auth ?? createNeonAuthService(authUrl), {
    canSignOut: confirmDiscard,
    onUserChange(user) {
      documents.hidden = !user;
      // ログイン欄で操作してログインした場合は、ログイン欄が隠れる前に次の操作場所へフォーカスを移す。
      if (user && area.contains(dom.activeElement)) create.focus();
      if (!user) { editor?.destroy(); editor = null; }
    },
  }); }
  catch { area.textContent = "認証サービスの設定が正しくありません。"; }
}
