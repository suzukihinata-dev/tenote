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
import { HttpPublications } from "../infrastructure/http-publications.ts";
import { mountFeed } from "./publications/feed-view.ts";
import { mountProfile } from "./publications/profile-view.ts";
import { mountPublicationControls } from "./publications/publication-controls.ts";
import { createAttributeView, getAttributeSegments } from "./editor/attribute-view.ts";
import { findAttributeCategory } from "./editor/attribute-style.ts";
import { renderMarkdown } from "./publications/markdown-view.ts";

export interface AppOptions {
  auth?: AuthService;
  /** 既定はブラウザ内の暫定な保存先。 */
  repository?: CheckedDocumentRepository;
  /** 編集画面が入力間隔を測る時計。確認用に切り替えられる。 */
  now?: () => number;
  /** 保存先をHTTP APIへ切り替える通信手段。Cookieは同一オリジンで送る。 */
  httpTransport?: DocumentTransport;
  storageExplanation?: string;
  /** 組み込み先が一覧を常時表示したい場合は false。 */
  focusMode?: boolean;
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
        <div class="header-top"><h1>tenote</h1>
        <form class="header-search" data-search><label for="article-search">記事検索</label><input id="article-search" name="q" type="search" maxlength="100" placeholder="記事を検索"><button type="submit">検索</button></form>
        <nav class="app-nav" aria-label="機能の切り替え">
          <button type="button" data-view-button="feed">フィード</button>
          <button type="button" data-view-button="documents">記事を書く</button>
          <button type="button" data-view-button="attributes">入力の特徴</button>
          <button type="button" data-view-button="recovery" hidden>削除した文書</button>
          <button type="button" data-view-button="sharing" hidden>共有</button>
          <button type="button" data-view-button="account">アカウント</button>
        </nav></div>
      </header>
      <section data-view="feed" aria-label="フィード"><div data-feed></div></section>
      <section class="documents-panel" data-view="article" hidden aria-label="公開記事"><div data-article></div></section>
      <section class="account-panel" data-view="account" aria-labelledby="status-title">
        <h2 id="status-title">アカウント</h2>
        <div data-auth></div>
        <div data-profile></div>
      </section>
      <section class="documents-panel" data-documents data-view="documents" hidden aria-labelledby="document-title">
        <h2 id="document-title">記事の執筆</h2>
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
  const feedRoot = root.querySelector<HTMLElement>("[data-feed]")!;
  const articleRoot = root.querySelector<HTMLElement>("[data-article]")!;
  const profileRoot = root.querySelector<HTMLElement>("[data-profile]")!;
  const searchForm = root.querySelector<HTMLFormElement>("[data-search]")!;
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
  type View = "feed" | "article" | "documents" | "attributes" | "recovery" | "sharing" | "account";
  let signedIn = false;
  let sharingAvailable = false;
  let pendingWrite = false;
  let currentView: View = "feed";
  let articleRevision = 0;
  let profileView: { destroy(): void } | null = null;
  const publications = options.httpTransport ? new HttpPublications(options.httpTransport) : null;
  const feed = mountFeed(feedRoot, publications, id => { navigate("article", id); });
  const showView = (view: View): void => {
    if (view !== "account" && view !== "feed" && view !== "article" && !signedIn) { pendingWrite = true; view = "account"; }
    if (view === "recovery" && !options.httpTransport) view = "documents";
    if (view === "sharing" && !sharingAvailable) view = "documents";
    currentView = view;
    for (const panel of panels) panel.hidden = panel.dataset.view !== view;
    for (const button of navButtons) {
      const name = button.dataset.viewButton;
      button.hidden = ((name === "attributes" || name === "recovery") && !signedIn) || (name === "recovery" && !options.httpTransport) || (name === "sharing" && !sharingAvailable);
      if (name === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    attributeEmpty.hidden = attributeRoot.childElementCount > 0;
  };
  async function openArticle(id: string): Promise<void> {
    const revision = ++articleRevision; articleRoot.textContent = "記事を読み込んでいます…";
    if (!publications) { articleRoot.textContent = "公開記事を読み込めません。"; return; }
    try {
      const article = await publications.article(id); if (revision !== articleRevision) return;
      const title = dom.createElement("h2"); title.textContent = article.title.trim() || "無題の記事";
      const meta = dom.createElement("p"); meta.className = "article-card__meta"; meta.textContent = `${article.author} · ${new Date(article.publishedAt).toLocaleDateString("ja-JP")}`;
      const tags = dom.createElement("p"); tags.textContent = article.tags.map(tag => `#${tag}`).join(" ");
      const document = { id: article.id, title: article.title, text: article.text, spans: article.spans, updatedAt: article.publishedAt };
      const content = renderMarkdown(dom, article.text);
      const coloredSource = dom.createElement("p"); coloredSource.className = "article-body";
      for (const segment of getAttributeSegments(document)) {
        const span = dom.createElement("span"); span.textContent = segment.text; span.style.color = findAttributeCategory(segment.kind, segment.speed).color; coloredSource.append(span);
      }
      const author = dom.createElement("p"); author.className = "article-author"; author.textContent = article.authorBio ? `${article.author}：${article.authorBio}` : article.author;
      const details = dom.createElement("details"); const summary = dom.createElement("summary"); summary.textContent = "入力の特徴を見る";
      details.append(summary, coloredSource, createAttributeView(document));
      articleRoot.replaceChildren(meta, title, tags, content, author, details);
    } catch (error) {
      if (revision !== articleRevision) return;
      if (error instanceof Error && error.message === "見つかりません") articleRoot.textContent = "記事が見つからないか、公開が停止されています。";
      else {
        const message = dom.createElement("p"); message.textContent = "記事を読み込めませんでした。";
        const retry = dom.createElement("button"); retry.type = "button"; retry.textContent = "再試行"; retry.addEventListener("click", () => { void openArticle(id); });
        articleRoot.replaceChildren(message, retry);
      }
    }
  }
  function navigate(view: View, id?: string, push = true): void {
    showView(view);
    if (push && win) {
      const hash = currentView === "article" && id ? `#article=${encodeURIComponent(id)}` : `#${currentView}`;
      if (win.location.hash !== hash) win.history.pushState(null, "", hash);
    }
    if (currentView === "article" && id) void openArticle(id);
    if (currentView === "feed") feed.reload();
  }
  const route = () => {
    const value = win?.location.hash ?? "";
    if (value.startsWith("#article=")) { try { navigate("article", decodeURIComponent(value.slice(9)), false); } catch { navigate("feed", undefined, false); } }
    else if (["#documents", "#attributes", "#recovery", "#account", "#sharing"].includes(value)) navigate(value.slice(1) as View, undefined, false);
    else navigate("feed", undefined, false);
  };
  for (const button of navButtons) button.addEventListener("click", () => {
    if (button.dataset.viewButton === "documents" && options.focusMode !== false && workspace && !workspace.showList()) return;
    navigate(button.dataset.viewButton as View);
  });
  searchForm.addEventListener("submit", event => { event.preventDefault(); const input = searchForm.querySelector<HTMLInputElement>("input")!; navigate("feed"); feed.search(input.value); });
  win?.addEventListener("popstate", route);
  route();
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
    const previewButton = dom.createElement("button"); previewButton.type = "button"; previewButton.textContent = "Markdown プレビュー"; previewButton.setAttribute("aria-expanded", "false");
    const preview = dom.createElement("section"); preview.className = "markdown-preview"; preview.hidden = true; preview.setAttribute("aria-label", "Markdown プレビュー");
    let editorState = state;
    previewButton.addEventListener("click", () => {
      preview.hidden = !preview.hidden; previewButton.setAttribute("aria-expanded", String(!preview.hidden));
      if (!preview.hidden) preview.replaceChildren(renderMarkdown(dom, editorState.document?.text ?? ""));
    });
    tools.controls.append(previewButton, preview);
    const publicationControls = publications ? mountPublicationControls(tools.controls, publications, state, () => feed.reload(), () => !tools.isBusy() && !editor.inRecovery()) : null;
    attributeEmpty.hidden = true;
    const own = editorRoot.querySelector<HTMLButtonElement>("button");
    if (own) own.hidden = true;
    // 開いたらすぐ本文を入力できるよう、フォーカスを本文へ移す。
    editorRoot.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    return {
      update(next): void { editorState = next; editor.update(next); publicationControls?.update(next); if (!preview.hidden) preview.replaceChildren(renderMarkdown(dom, next.document?.text ?? "")); },
      destroy(): void { publicationControls?.destroy(); editor.destroy(); },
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
      focusMode: options.focusMode !== false,
      ...(publications ? { loadPublishedIds: () => publications.publishedIds() } : {}),
      ...(options.httpTransport ? { storageExplanation: options.storageExplanation ?? "HTTP APIを使う保存画面です。保存先と認証の運用を確認してください。テキスト書き出しでは本文のみを保存します。" } : {}),
      recoveryAvailable: Boolean(options.httpTransport),
      ...(options.httpTransport ? { onShare: (document: TenoteDocument) => {
        shareView?.destroy();
        shareView = mountShareView(sharingRoot, new HttpSharing(options.httpTransport!), document.id, document.title);
        sharingAvailable = true;
        navigate("sharing");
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
  const closeWorkspace = (): void => { profileView?.destroy(); profileView = null; shareView?.destroy(); shareView = null; sharingAvailable = false; recoveryView?.destroy(); recoveryView = null; workspace?.destroy(); workspace = null; attributeEmpty.hidden = false; };
  const canSignOut = (): boolean => !workspace || workspace.canClose() ||
    Boolean(win?.confirm("保存していない変更や保存中の内容は失われることがあります。ログアウトしますか？"));
  if (options.httpTransport) {
    mountUsernameAuthPrototype(area, options.httpTransport, {
      canSignOut,
      onAuthenticatedChange(authenticated) {
        signedIn = authenticated;
        if (authenticated) { openWorkspace(area.contains(dom.activeElement) && pendingWrite); if (publications) profileView = mountProfile(profileRoot, publications); if (pendingWrite) { pendingWrite = false; navigate("documents"); } else showView(currentView); }
        else { closeWorkspace(); if (currentView !== "feed" && currentView !== "article") showView("account"); else showView(currentView); }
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
    if (pendingWrite) { pendingWrite = false; showView("documents"); } else showView(currentView);
    openWorkspace(false);
    return;
  }
  try { mountAuthView(area, options.auth ?? createNeonAuthService(authUrl), {
    canSignOut,
    onUserChange(user) {
      signedIn = Boolean(user);
      if (user) {
        if (pendingWrite) { pendingWrite = false; navigate("documents"); } else showView(currentView);
        // ログイン欄で操作してログインした場合は、ログイン欄が隠れる前にフォーカスの移動先を決める。
        openWorkspace(area.contains(dom.activeElement));
      } else { closeWorkspace(); if (currentView !== "feed" && currentView !== "article") showView("account"); else showView(currentView); }
    },
  }); }
  catch { area.textContent = "認証サービスの設定が正しくありません。"; showView("account"); }
}
