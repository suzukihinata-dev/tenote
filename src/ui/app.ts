import { createNeonAuthService } from "../infrastructure/neon-auth.ts";
import { IndexedDbDocumentRepository } from "../infrastructure/indexeddb-document-repository.ts";
import { HttpDocumentRepository, type DocumentTransport } from "../infrastructure/http-document-repository.ts";
import type { TenoteDocument } from "../contracts/document.ts";
import type { EditorState } from "../contracts/editor.ts";
import type { CheckedDocumentRepository } from "../core/checked-document-repository.ts";
import { mountAuthView, type AuthService } from "./auth/auth-view.ts";
import { mountUsernameAuthPrototype } from "./auth/username-auth-prototype.ts";
import { mountEditorSessionPrototype } from "./editor/editor-session-prototype.ts";
import { DocumentWorkspace, type WorkspaceEditor, type WorkspaceEditorTools } from "./documents/document-workspace.ts";
import { mountRecoveryView } from "./documents/recovery-view.ts";
import { HttpSharing } from "../infrastructure/http-sharing.ts";
import { mountShareView } from "./sharing/share-view.ts";
import { mountSharedView } from "./sharing/shared-view.ts";

export interface AppOptions {
  auth?: AuthService;
  /** 既定はブラウザ内の暫定な保存先。 */
  repository?: CheckedDocumentRepository;
  /** 編集画面が入力間隔を測る時計。確認用に切り替えられる。 */
  now?: () => number;
  /** 保存先をHTTP APIへ切り替える通信手段。Cookieは同一オリジンで送る。 */
  httpTransport?: DocumentTransport;
  storageExplanation?: string;
}

/**
 * 認証後に文書を作成・編集する。既定はブラウザ内保存で、指定すると HTTP API を使う。
 */
export function mountApp(root: HTMLElement, options: AppOptions = {}): void {
  const hash = root.ownerDocument.defaultView?.location.hash ?? "";
  if (options.httpTransport && hash.startsWith("#share=")) {
    mountSharedView(root, new HttpSharing(options.httpTransport), hash.slice("#share=".length));
    return;
  }
  root.innerHTML = `
    <main class="shell">
      <header class="app-header">
        <p class="app-kicker">YOUR WORDS, YOUR PACE</p>
        <h1>tenote</h1>
        <p class="app-description">書く時間を、あとから振り返る。</p>
        <p class="app-intro">入力の速さや貼り付けた部分を色で見ながら、あなたの言葉を残せます。</p>
        <nav class="app-nav" aria-label="機能の切り替え">
          <button type="button" data-view-button="documents">文書</button>
          <button type="button" data-view-button="attributes">入力の特徴</button>
          <button type="button" data-view-button="recovery" hidden>削除した文書</button>
          <button type="button" data-view-button="sharing" hidden>共有</button>
          <button type="button" data-view-button="account">アカウント</button>
        </nav>
      </header>
      <section class="account-panel" data-view="account" aria-labelledby="status-title">
        <h2 id="status-title">アカウント</h2>
        <div data-auth></div>
      </section>
      <section class="documents-panel" data-documents data-view="documents" hidden aria-labelledby="document-title">
        <h2 id="document-title">文書</h2>
        <div data-workspace></div>
      </section>
      <section class="documents-panel" data-view="attributes" hidden aria-label="入力の特徴">
        <p data-attributes-empty>文書を開くと、入力の特徴を確認できます。</p>
        <div data-attributes></div>
      </section>
      <section class="documents-panel" data-view="recovery" hidden aria-label="削除した文書"><div data-recovery></div></section>
      <section class="documents-panel" data-view="sharing" hidden aria-label="共有"><div data-sharing></div></section>
    </main>`;
  const area = root.querySelector<HTMLElement>("[data-auth]")!;
  const statusTitle = root.querySelector<HTMLElement>("#status-title")!;
  const workspaceRoot = root.querySelector<HTMLElement>("[data-workspace]")!;
  const recoveryRoot = root.querySelector<HTMLElement>("[data-recovery]")!;
  const sharingRoot = root.querySelector<HTMLElement>("[data-sharing]")!;
  const attributeRoot = root.querySelector<HTMLElement>("[data-attributes]")!;
  const attributeEmpty = root.querySelector<HTMLElement>("[data-attributes-empty]")!;
  const navButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-view-button]"));
  const panels = Array.from(root.querySelectorAll<HTMLElement>("[data-view]"));
  const dom = root.ownerDocument;
  const win = dom.defaultView;
  let workspace: DocumentWorkspace | null = null;
  let recoveryView: { destroy(): void } | null = null;
  let shareView: { destroy(): void } | null = null;
  type View = "documents" | "attributes" | "recovery" | "sharing" | "account";
  let signedIn = false;
  let sharingAvailable = false;
  const showView = (view: View): void => {
    if (view !== "account" && !signedIn) view = "account";
    if (view === "recovery" && !options.httpTransport) view = "documents";
    if (view === "sharing" && !sharingAvailable) view = "documents";
    for (const panel of panels) panel.hidden = panel.dataset.view !== view;
    for (const button of navButtons) {
      const name = button.dataset.viewButton;
      button.hidden = (name !== "account" && !signedIn) || (name === "recovery" && !options.httpTransport) || (name === "sharing" && !sharingAvailable);
      if (name === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    attributeEmpty.hidden = attributeRoot.childElementCount > 0;
  };
  for (const button of navButtons) button.addEventListener("click", () => showView(button.dataset.viewButton as View));
  showView("account");
  const confirmDiscard = (): boolean => Boolean(win?.confirm("保存されていない変更があります。破棄しますか？"));
  const createButton = (): HTMLButtonElement | null => workspaceRoot.querySelector<HTMLButtonElement>("[data-create]");

  /** 編集画面と保存操作を結ぶ。保存は編集画面自身のボタンではなく、文書管理のものを使う。 */
  const mountWorkspaceEditor = (
    editorRoot: HTMLElement, state: EditorState,
    onChange: (document: TenoteDocument) => void, tools: WorkspaceEditorTools,
  ): WorkspaceEditor => {
    const editor = mountEditorSessionPrototype(editorRoot, state, onChange, () => {}, {
      now: options.now, controls: tools.controls, onRecovery: tools.saveabilityChanged, attributeRoot,
    });
    attributeEmpty.hidden = true;
    const own = editorRoot.querySelector<HTMLButtonElement>("button");
    if (own) own.hidden = true;
    // 開いたらすぐ本文を入力できるよう、フォーカスを本文へ移す。
    editorRoot.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    return {
      update(next): void { editor.update(next); },
      destroy(): void { editor.destroy(); },
      canSave(): boolean { return !editor.inRecovery(); },
    };
  };
  /** ログイン後に文書の一覧と編集画面を組み立てる。ログインするまで文書は読み込まない。 */
  const openWorkspace = (focusNext: boolean): void => {
    const repository = options.httpTransport ? new HttpDocumentRepository(options.httpTransport) :
      options.repository ?? new IndexedDbDocumentRepository();
    const instance = new DocumentWorkspace(workspaceRoot, repository, {
      createId: () => crypto.randomUUID(),
      now: () => new Date().toISOString(),
      confirmDiscard,
      headingLevel: "h3",
      ...(options.httpTransport ? { storageExplanation: options.storageExplanation ?? "HTTP APIを使う保存画面です。保存先と認証の運用を確認してください。テキスト書き出しでは本文のみを保存します。" } : {}),
      recoveryAvailable: Boolean(options.httpTransport),
      ...(options.httpTransport ? { onShare: (document: TenoteDocument) => {
        shareView?.destroy();
        shareView = mountShareView(sharingRoot, new HttpSharing(options.httpTransport!), document.id, document.title);
        sharingAvailable = true;
        showView("sharing");
        root.querySelector<HTMLButtonElement>('[data-view-button="sharing"]')?.focus();
      } } : {}),
      mountEditor: mountWorkspaceEditor,
    });
    workspace = instance;
    if (repository instanceof HttpDocumentRepository) recoveryView = mountRecoveryView(recoveryRoot, repository, () => { void instance.refresh(); });
    void instance.refresh().then(() => {
      // 一覧が揃ってから、次に操作する「新しい文書」へフォーカスを移す。
      if (workspace === instance && focusNext) createButton()?.focus();
    });
  };
  const closeWorkspace = (): void => { shareView?.destroy(); shareView = null; sharingAvailable = false; recoveryView?.destroy(); recoveryView = null; workspace?.destroy(); workspace = null; attributeEmpty.hidden = false; };
  const canSignOut = (): boolean => !workspace || workspace.canClose() ||
    Boolean(win?.confirm("保存していない変更や保存中の内容は失われることがあります。ログアウトしますか？"));
  if (options.httpTransport) {
    mountUsernameAuthPrototype(area, options.httpTransport, {
      canSignOut,
      onAuthenticatedChange(authenticated) {
        signedIn = authenticated;
        if (authenticated) { showView("documents"); openWorkspace(area.contains(dom.activeElement)); }
        else { closeWorkspace(); showView("account"); }
      },
    });
    return;
  }

  const authUrl = import.meta.env.VITE_NEON_AUTH_URL;
  if (!options.auth && !authUrl) {
    // 認証先が未設定でも、利用者が初回起動で行き止まりにならないよう端末内保存で開く。
    // IndexedDB はアカウント境界を持たないため、同じブラウザープロファイルを使う人は文書を閲覧できる。
    statusTitle.textContent = "保存方法";
    root.querySelector<HTMLButtonElement>('[data-view-button="account"]')!.textContent = "保存方法";
    area.textContent = "ログインせず、この端末のブラウザー内に保存して利用しています。ブラウザーデータを消すと文書も失われます。同じブラウザーを使える人は保存した文書を閲覧できます。";
    signedIn = true;
    showView("documents");
    openWorkspace(false);
    return;
  }
  try { mountAuthView(area, options.auth ?? createNeonAuthService(authUrl), {
    canSignOut,
    onUserChange(user) {
      signedIn = Boolean(user);
      if (user) {
        showView("documents");
        // ログイン欄で操作してログインした場合は、ログイン欄が隠れる前にフォーカスの移動先を決める。
        openWorkspace(area.contains(dom.activeElement));
      } else { closeWorkspace(); showView("account"); }
    },
  }); }
  catch { area.textContent = "認証サービスの設定が正しくありません。"; showView("account"); }
}
