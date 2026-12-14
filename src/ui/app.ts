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
import { createReaderBody } from "./publications/article-view.ts";
import { createIcon, type IconName } from "./icons.ts";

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
      <header class="app-header" data-app-header>
        <div class="header-bar">
          <h1><a href="#feed">tenote</a></h1>
          <nav class="app-nav" aria-label="機能の切り替え">
            <button type="button" class="icon-button" data-view-button="feed" aria-label="フィード"></button>
            <button type="button" class="icon-button" data-view-button="documents" aria-label="記事を書く"></button>
            <div class="account-area" data-account-area>
              <button type="button" class="icon-button" data-view-button="account" data-account-menu-button aria-label="アカウント"></button>
              <ul class="account-menu" id="account-menu" data-account-menu hidden>
                <li><button type="button" data-account-item="account"><span>アカウント設定</span></button></li>
                <li data-account-item-recovery><button type="button" data-account-item="recovery"><span>削除した記事</span></button></li>
                <li><button type="button" data-account-item="logout"><span>ログアウト</span></button></li>
              </ul>
            </div>
          </nav>
          <button type="button" class="icon-button search-toggle" data-search-toggle aria-label="検索" aria-expanded="false" aria-controls="header-search"></button>
          <form class="header-search" id="header-search" data-search role="search">
            <label for="article-search">記事検索</label>
            <input id="article-search" name="q" type="search" maxlength="100" placeholder="記事を検索">
            <button type="submit" class="icon-button" data-search-submit aria-label="検索"></button>
            <button type="button" class="icon-button search-close" data-search-close aria-label="検索を閉じる"></button>
          </form>
        </div>
      </header>
      <section data-view="feed" aria-label="フィード"><div data-feed></div></section>
      <section class="documents-panel" data-view="article" hidden aria-label="公開記事"><div data-article></div></section>
      <section class="account-panel" data-view="account" aria-labelledby="status-title">
        <h2 id="status-title">ログイン</h2>
        <div data-auth></div>
        <div data-profile></div>
      </section>
      <section class="documents-panel" data-documents data-view="documents" hidden aria-labelledby="document-title">
        <h2 id="document-title">記事の執筆</h2>
        <div data-workspace></div>
      </section>
      <section class="documents-panel" data-view="recovery" hidden aria-label="削除した記事"><div data-recovery></div></section>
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
  const header = root.querySelector<HTMLElement>("[data-app-header]")!;
  const accountButton = root.querySelector<HTMLButtonElement>("[data-account-menu-button]")!;
  const accountArea = root.querySelector<HTMLElement>("[data-account-area]")!;
  const accountMenu = root.querySelector<HTMLElement>("[data-account-menu]")!;
  const searchInput = searchForm.querySelector<HTMLInputElement>("input")!;
  const searchToggle = root.querySelector<HTMLButtonElement>("[data-search-toggle]")!;
  const searchClose = root.querySelector<HTMLButtonElement>("[data-search-close]")!;
  const navButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-view-button]"));
  const panels = Array.from(root.querySelectorAll<HTMLElement>("[data-view]"));
  const dom = root.ownerDocument;
  const win = dom.defaultView;
  let workspace: DocumentWorkspace | null = null;
  let recoveryView: { destroy(): void; reload(): void } | null = null;
  let shareView: { destroy(): void } | null = null;
  type View = "feed" | "article" | "documents" | "recovery" | "sharing" | "account";
  let signedIn = false;
  let sharingAvailable = false;
  let pendingWrite = false;
  // ログイン前に開こうとした画面。ログインできたらそこへ進む（再読み込みした #recovery を、ログイン後に復元画面として開くため）。
  let pendingTarget: View = "documents";
  let currentView: View = "feed";
  let articleRevision = 0;
  let profileView: { destroy(): void } | null = null;
  const publications = options.httpTransport ? new HttpPublications(options.httpTransport) : null;
  const feed = mountFeed(feedRoot, publications, id => { navigate("article", id); }, () => { searchForm.reset(); });
  // ナビのボタンの絵。名前は aria-label が担い、SVG は読み上げから外す。
  const setIcon = (button: HTMLElement, name: IconName): void => { button.replaceChildren(createIcon(dom, name)); };
  setIcon(root.querySelector<HTMLElement>('[data-view-button="feed"]')!, "house");
  setIcon(root.querySelector<HTMLElement>('[data-view-button="documents"]')!, "penLine");
  setIcon(accountButton, "userRound");
  setIcon(searchToggle, "search");
  setIcon(searchForm.querySelector<HTMLElement>("[data-search-submit]")!, "search");
  setIcon(searchClose, "x");
  const menuIcons: Record<string, IconName> = { account: "settings", recovery: "trash2", logout: "logOut" };
  for (const item of accountMenu.querySelectorAll<HTMLButtonElement>("[data-account-item]")) {
    item.prepend(createIcon(dom, menuIcons[item.dataset.accountItem!]!));
  }
  const recoveryItem = accountMenu.querySelector<HTMLElement>("[data-account-item-recovery]")!;
  recoveryItem.hidden = !options.httpTransport;

  // アカウントのメニュー。ログイン中だけ開閉ボタンになり、未ログインとローカル版は画面を直接開く。
  let localMode = false;
  let menuOpen = false;
  let signOutAction: (() => void) | null = null;
  const setMenu = (open: boolean, focusButton = false): void => {
    menuOpen = open;
    accountMenu.hidden = !open;
    if (accountButton.hasAttribute("aria-expanded")) accountButton.setAttribute("aria-expanded", String(open));
    if (focusButton) accountButton.focus();
  };
  const syncAccountButton = (): void => {
    const asMenu = signedIn && !localMode;
    const label = localMode ? "保存方法" : "アカウント";
    // 画面の見出しは、ログイン中は「アカウント設定」、未ログインは「ログイン」、ローカル版は「保存方法」にする。
    const title = localMode ? "保存方法" : signedIn ? "アカウント設定" : "ログイン";
    if (statusTitle.textContent !== title) statusTitle.textContent = title;
    if (accountButton.getAttribute("aria-label") !== label) { accountButton.setAttribute("aria-label", label); setIcon(accountButton, localMode ? "hardDrive" : "userRound"); }
    if (asMenu) { accountButton.setAttribute("aria-controls", accountMenu.id); accountButton.setAttribute("aria-expanded", String(menuOpen)); }
    else { accountButton.removeAttribute("aria-controls"); accountButton.removeAttribute("aria-expanded"); setMenu(false); }
  };
  accountButton.addEventListener("click", () => {
    if (accountButton.hasAttribute("aria-expanded")) setMenu(!menuOpen);
    else navigate("account");
  });
  accountMenu.addEventListener("click", event => {
    const item = (event.target as Element).closest<HTMLButtonElement>("[data-account-item]");
    if (!item) return;
    // 項目を選んだらメニューを閉じ、消える項目に代わってフォーカスをボタンへ戻す。
    setMenu(false, true);
    const action = item.dataset.accountItem;
    if (action === "logout") signOutAction?.(); else navigate(action as View);
  });
  accountArea.addEventListener("keydown", event => {
    if (event.key === "Escape" && menuOpen) { event.preventDefault(); setMenu(false, true); }
  });
  accountArea.addEventListener("focusout", event => {
    const next = event.relatedTarget as Node | null;
    // Tab でメニューの外へ出たら閉じる（next が null のときはウィンドウの切り替えなので閉じない）。
    if (menuOpen && next && !accountArea.contains(next)) setMenu(false);
  });
  dom.addEventListener("click", event => {
    if (!menuOpen || accountArea.contains(event.target as Node)) return;
    // 外側を押したら閉じる。ほかの入力欄を押して移ったフォーカスは奪わない。
    const active = dom.activeElement;
    setMenu(false, !active || active === dom.body || accountArea.contains(active));
  });

  // 検索欄。広い幅では常に右端に出し、狭い幅では虫めがねで帯の上に重ねて開く。
  const setSearchOpen = (open: boolean, focus: boolean): void => {
    header.toggleAttribute("data-search-open", open);
    searchToggle.setAttribute("aria-expanded", String(open));
    if (focus) (open ? searchInput : searchToggle).focus();
  };
  searchToggle.addEventListener("click", () => { setSearchOpen(true, true); });
  searchClose.addEventListener("click", () => { setSearchOpen(false, true); });
  // Tab で検索欄の外へ出たら閉じる（next が null のときはウィンドウの切り替えなので閉じない）。
  searchForm.addEventListener("focusout", event => {
    const next = event.relatedTarget as Node | null;
    if (header.hasAttribute("data-search-open") && next && !searchForm.contains(next)) setSearchOpen(false, false);
  });
  // 幅を広げて検索欄が常時表示になったら、狭い幅用の開いた状態を残さない。
  win?.matchMedia?.("(min-width: 720px)").addEventListener("change", event => {
    if (event.matches && header.hasAttribute("data-search-open")) setSearchOpen(false, false);
  });
  // ツールチップは Esc で消せる（WCAG 1.4.13）。フォーカスの移動かポインターの出入りで元に戻す。
  header.addEventListener("keydown", event => {
    if (event.key === "Escape") header.setAttribute("data-tooltip-dismissed", "");
  });
  for (const type of ["focusin", "pointerout"]) header.addEventListener(type, () => { header.removeAttribute("data-tooltip-dismissed"); });
  searchForm.addEventListener("keydown", event => {
    if (event.key === "Escape" && header.hasAttribute("data-search-open")) { event.preventDefault(); setSearchOpen(false, true); }
  });

  const showView = (view: View): void => {
    if (view !== "account" && view !== "feed" && view !== "article" && !signedIn) { pendingWrite = true; pendingTarget = view; view = "account"; }
    if (view === "recovery" && !options.httpTransport) view = "documents";
    if (view === "sharing" && !sharingAvailable) view = "documents";
    // 戻る・進むなどで画面が変わったとき、開いたままのメニューを残さない（フォーカスがメニュー内ならボタンへ戻す）。
    if (view !== currentView && menuOpen) setMenu(false, accountArea.contains(dom.activeElement));
    currentView = view;
    syncAccountButton();
    for (const panel of panels) panel.hidden = panel.dataset.view !== view;
    // 復元画面はアカウントの下、共有の画面は記事を書くの下にあるので、上位のボタンを控えめに示す。
    const section: View = view === "recovery" ? "account" : view === "sharing" ? "documents" : view;
    for (const button of navButtons) {
      const name = button.dataset.viewButton;
      if (name === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      button.toggleAttribute("data-section-current", name === section && name !== view);
    }
  };
  async function openArticle(id: string): Promise<void> {
    const revision = ++articleRevision; articleRoot.textContent = "記事を読み込んでいます…";
    if (!publications) { articleRoot.textContent = "公開記事を読み込めません。"; return; }
    try {
      const article = await publications.article(id); if (revision !== articleRevision) return;
      const title = dom.createElement("h2"); title.textContent = article.title.trim() || "無題の記事";
      const meta = dom.createElement("p"); meta.className = "article-card__meta"; meta.textContent = `${article.author} · ${new Date(article.publishedAt).toLocaleDateString("ja-JP")}`;
      const tags = dom.createElement("p"); tags.textContent = article.tags.map(tag => `#${tag}`).join(" ");
      // 本文は Markdown を描画したまま、右上の切り替えで入力の色を付ける。本文の下に色付きの別の表示は置かない。
      const body = createReaderBody(dom); body.render({ text: article.text, spans: article.spans });
      const author = dom.createElement("p"); author.className = "article-author"; author.textContent = article.authorBio ? `${article.author}：${article.authorBio}` : article.author;
      articleRoot.replaceChildren(meta, title, tags, body.element, author);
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
    if (currentView === "recovery") recoveryView?.reload();
  }
  // ログアウトで保護された画面を離れるとき、表示だけでなく URL も #account にそろえる（再読み込みで #documents を目指さないよう履歴は増やさない）。
  // 起動直後の未ログインの通知では URL を変えない（再読み込みした #documents を、ログイン後に開くため）。
  const leaveToAccount = (rewriteUrl: boolean): void => {
    if (currentView === "feed" || currentView === "article") { showView(currentView); return; }
    showView("account");
    if (rewriteUrl && win && win.location.hash !== "#account") win.history.replaceState(null, "", "#account");
  };
  const route = () => {
    const value = win?.location.hash ?? "";
    if (value.startsWith("#article=")) { try { navigate("article", decodeURIComponent(value.slice(9)), false); } catch { navigate("feed", undefined, false); } }
    // 取り除いた「入力の特徴」の URL は、編集中ならその編集画面、そうでなければフィードへ履歴を増やさずに転送する。
    else if (value === "#attributes") {
      const target: View = workspace?.isEditing() ? "documents" : "feed";
      win?.history.replaceState(null, "", `#${target}`);
      navigate(target, undefined, false);
    }
    else if (["#documents", "#recovery", "#account", "#sharing"].includes(value)) navigate(value.slice(1) as View, undefined, false);
    else navigate("feed", undefined, false);
  };
  for (const button of navButtons) {
    if (button === accountButton) continue;
    button.addEventListener("click", () => {
      if (button.dataset.viewButton === "documents" && options.focusMode !== false && workspace) {
        // 別の画面から戻るときは、開いていた編集画面（未保存の変更を含む）にそのまま戻る。
        // 「記事を書く」の画面で編集中に押したときだけ、「← 記事一覧へ戻る」と同じ動作（未保存なら破棄の確認）にする。
        if ((currentView === "documents" || !workspace.isEditing()) && !workspace.showList()) return;
      }
      navigate(button.dataset.viewButton as View);
    });
  }
  searchForm.addEventListener("submit", event => {
    event.preventDefault();
    navigate("feed"); feed.search(searchInput.value);
    if (header.hasAttribute("data-search-open")) setSearchOpen(false, true);
  });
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
      now: options.now, controls: tools.controls, onRecovery: tools.saveabilityChanged,
    });
    const previewButton = dom.createElement("button"); previewButton.type = "button"; previewButton.textContent = "Markdown プレビュー"; previewButton.setAttribute("aria-expanded", "false");
    const preview = dom.createElement("section"); preview.className = "markdown-preview"; preview.hidden = true; preview.setAttribute("aria-label", "Markdown プレビュー");
    // プレビューも公開記事と同じ部品で描き、右上の切り替えで入力の色を付ける（初期値は単色）。
    // 本文欄の切り替えと同じ画面に並ぶので、読み上げの名前で区別する。
    const previewBody = createReaderBody(dom, { label: "プレビューの入力の色" }); preview.append(previewBody.element);
    let editorState = state;
    const renderPreview = (): void => { const current = editorState.document; previewBody.render({ text: current?.text ?? "", spans: current?.spans ?? [] }); };
    previewButton.addEventListener("click", () => {
      preview.hidden = !preview.hidden; previewButton.setAttribute("aria-expanded", String(!preview.hidden));
      if (!preview.hidden) renderPreview();
    });
    tools.controls.append(previewButton, preview);
    const publicationControls = publications ? mountPublicationControls(tools.controls, publications, state, () => feed.reload(), () => !tools.isBusy() && !editor.inRecovery()) : null;
    // 編集画面自身の保存ボタンは隠し、文書管理の保存ボタンだけを出す。最初のボタンは入力の色の切り替えなので名指しで探す。
    const own = editorRoot.querySelector<HTMLButtonElement>("[data-editor-save]");
    if (own) own.hidden = true;
    // 開いたらすぐ本文を入力できるよう、フォーカスを本文へ移す。
    editorRoot.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    return {
      update(next): void { editorState = next; editor.update(next); publicationControls?.update(next); if (!preview.hidden) renderPreview(); },
      destroy(): void { publicationControls?.destroy(); previewBody.destroy(); editor.destroy(); },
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
        sharingRoot.querySelector<HTMLElement>("h3")?.focus();
      } } : {}),
      mountEditor: mountWorkspaceEditor,
    });
    workspace = instance;
    if (repository instanceof HttpDocumentRepository) {
      recoveryView = mountRecoveryView(recoveryRoot, repository, () => { void instance.refresh(); });
      if (currentView === "recovery") recoveryView.reload();
    }
    void instance.refresh().then(() => {
      // 一覧が揃ってから、次に操作する「新しい文書」へフォーカスを移す。
      if (workspace === instance && focusNext) createButton()?.focus();
    });
  };
  const closeWorkspace = (): void => { profileView?.destroy(); profileView = null; shareView?.destroy(); shareView = null; sharingAvailable = false; recoveryView?.destroy(); recoveryView = null; workspace?.destroy(); workspace = null; };
  const canSignOut = (): boolean => !workspace || workspace.canClose() ||
    Boolean(win?.confirm("保存していない変更や保存中の内容は失われることがあります。ログアウトしますか？"));
  if (options.httpTransport) {
    const auth = mountUsernameAuthPrototype(area, options.httpTransport, {
      canSignOut,
      onAuthenticatedChange(authenticated) {
        signedIn = authenticated;
        if (authenticated) { openWorkspace(area.contains(dom.activeElement) && pendingWrite && pendingTarget === "documents"); if (publications) profileView = mountProfile(profileRoot, publications); if (pendingWrite) { pendingWrite = false; navigate(pendingTarget); } else showView(currentView); }
        else { const wasSignedIn = workspace !== null; closeWorkspace(); leaveToAccount(wasSignedIn); }
      },
    });
    signOutAction = auth.signOut;
    return;
  }

  const authUrl = import.meta.env.VITE_NEON_AUTH_URL;
  if (!options.auth && !authUrl) {
    // 認証先が未設定でも、利用者が初回起動で行き止まりにならないよう端末内保存で開く。
    // IndexedDB はアカウント境界を持たないため、同じブラウザープロファイルを使う人は文書を閲覧できる。
    statusTitle.textContent = "保存方法";
    localMode = true;
    area.textContent = "ログインせず、この端末のブラウザー内に保存して利用しています。ブラウザーデータを消すと文書も失われます。同じブラウザーを使える人は保存した文書を閲覧できます。";
    signedIn = true;
    if (pendingWrite) { pendingWrite = false; showView("documents"); } else showView(currentView);
    openWorkspace(false);
    return;
  }
  try { const auth = mountAuthView(area, options.auth ?? createNeonAuthService(authUrl), {
    canSignOut,
    onUserChange(user) {
      signedIn = Boolean(user);
      if (user) {
        if (pendingWrite) { pendingWrite = false; navigate(pendingTarget); } else showView(currentView);
        // ログイン欄で操作してログインした場合は、ログイン欄が隠れる前にフォーカスの移動先を決める。
        openWorkspace(area.contains(dom.activeElement));
      } else { const wasSignedIn = workspace !== null; closeWorkspace(); leaveToAccount(wasSignedIn); }
    },
  }); signOutAction = auth.signOut; }
  catch { area.textContent = "認証サービスの設定が正しくありません。"; showView("account"); }
}
