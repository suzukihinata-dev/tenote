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
import { openShareDialog } from "./sharing/share-view.ts";
import { mountSharedView } from "./sharing/shared-view.ts";
import { HttpPublications } from "../infrastructure/http-publications.ts";
import { mountFeed } from "./publications/feed-view.ts";
import { mountProfile } from "./publications/profile-view.ts";
import { mountPublicationControls } from "./publications/publication-controls.ts";
import { createArticleTitle, createReaderBody } from "./publications/article-view.ts";
import { articleEmoji } from "./publications/article-emoji.ts";
import { createIcon, type IconName } from "./icons.ts";
import { createToolbarPopup } from "./editor/toolbar-popup.ts";
import { confirmDialog, dismissConfirmDialogs } from "./confirm-dialog.ts";
import { API_STORAGE_EXPLANATION, BROWSER_STORAGE_EXPLANATION, LOCAL_STORAGE_EXPLANATION } from "./storage-explanation.ts";

/** 「…」のメニューの ID。同じ画面に複数の編集画面があっても重ならないようにする。 */
let moreCount = 0;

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
 * 認証後に記事を作成・編集する。既定はブラウザ内保存で、指定すると HTTP API を使う。
 */
export function mountApp(root: HTMLElement, options: AppOptions = {}): void {
  const hash = root.ownerDocument.defaultView?.location.hash ?? "";
  if (options.httpTransport && hash.startsWith("#share=")) {
    mountSharedView(root, new HttpSharing(options.httpTransport), hash.slice("#share=".length));
    return;
  }
  root.innerHTML = `
    <div class="shell">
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
      <p class="visually-hidden" role="status" data-app-announcer></p>
      <main>
      <section data-view="feed" aria-label="フィード"><div data-feed></div></section>
      <section class="documents-panel" data-view="article" hidden aria-label="公開記事"><div data-article></div></section>
      <section class="account-panel" data-view="account" aria-labelledby="status-title">
        <h2 id="status-title">ログイン</h2>
        <section class="login-prompt" data-login-prompt hidden aria-label="tenote について">
          <p class="login-prompt__required" role="status" data-login-required></p>
          <p>tenote は、文章を入力する速さに応じて文字に色を付け、貼り付けた文字を区別して見せる、執筆と共有のアプリです。</p>
          <p class="login-prompt__sample" data-attribute-colors="on" data-login-sample>例：<span class="attr attr--fast">速く入力した文字は青</span>、<span class="attr attr--medium">ふつうの速さの文字は緑</span>、<span class="attr attr--slow">ゆっくり入力した文字は茶色</span>、<span class="attr attr--pasted">貼り付けた文字は黄色の背景と下線</span>で表示されます。</p>
        </section>
        <div data-auth></div>
        <div data-profile></div>
        <section class="storage-info" data-storage-info hidden aria-labelledby="storage-info-title">
          <h3 id="storage-info-title">保存とデータについて</h3>
          <p class="storage-explanation" data-storage-text></p>
        </section>
        <div class="account-section" data-account-logout hidden></div>
        <div data-account-danger></div>
      </section>
      <section class="documents-panel" data-documents data-view="documents" hidden aria-label="記事を書く">
        <div data-workspace></div>
      </section>
      <section class="documents-panel" data-view="recovery" hidden aria-label="削除した記事"><div data-recovery></div></section>
      </main>
    </div>`;
  const area = root.querySelector<HTMLElement>("[data-auth]")!;
  const feedRoot = root.querySelector<HTMLElement>("[data-feed]")!;
  const articleRoot = root.querySelector<HTMLElement>("[data-article]")!;
  const profileRoot = root.querySelector<HTMLElement>("[data-profile]")!;
  const searchForm = root.querySelector<HTMLFormElement>("[data-search]")!;
  const statusTitle = root.querySelector<HTMLElement>("#status-title")!;
  const storageInfo = root.querySelector<HTMLElement>("[data-storage-info]")!;
  const storageText = root.querySelector<HTMLElement>("[data-storage-text]")!;
  // 保存先とバックアップ・復旧の説明は、アカウント設定（ローカル版は「保存方法」）の「保存とデータについて」に出す。
  storageText.textContent = options.httpTransport ? options.storageExplanation ?? API_STORAGE_EXPLANATION : options.storageExplanation ?? BROWSER_STORAGE_EXPLANATION;
  const workspaceRoot = root.querySelector<HTMLElement>("[data-workspace]")!;
  const recoveryRoot = root.querySelector<HTMLElement>("[data-recovery]")!;
  const loginPrompt = root.querySelector<HTMLElement>("[data-login-prompt]")!;
  const loginRequired = root.querySelector<HTMLElement>("[data-login-required]")!;
  const logoutSlot = root.querySelector<HTMLElement>("[data-account-logout]")!;
  const dangerSlot = root.querySelector<HTMLElement>("[data-account-danger]")!;
  const header = root.querySelector<HTMLElement>("[data-app-header]")!;
  // 画面が切り替わって、その画面の中の状態の文が読み上げられないときの告知（例：ログインして「記事を書く」へ移ったとき）。
  const announcer = root.querySelector<HTMLElement>("[data-app-announcer]")!;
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
  let shareDialog: { close(): void } | null = null;
  type View = "feed" | "article" | "documents" | "recovery" | "account";
  let signedIn = false;
  let pendingWrite = false;
  // 未ログインで「記事を書く」を押してログイン画面に来たことを示す（案内の文を出す）。フィードや記事へ移ったら消す。
  let loginNeeded = false;
  // ログイン前に開こうとした画面。ログインできたらそこへ進む（再読み込みした #recovery を、ログイン後に復元画面として開くため）。
  let pendingTarget: View = "documents";
  let currentView: View = "feed";
  let articleRevision = 0;
  let profileView: { destroy(): void } | null = null;
  const publications = options.httpTransport ? new HttpPublications(options.httpTransport) : null;
  // ブラウザーのタブの題名。画面ごと（フィードは検索語・タグ、記事は記事のタイトル、編集中は編集する記事のタイトル）に変える。
  let articleTitle: string | null = null;
  let editingTitle: string | null = null;
  let updateTitle = (): void => {};
  const feed = mountFeed(feedRoot, publications, id => { navigate("article", id); }, () => { searchForm.reset(); }, () => { updateTitle(); });
  // 画面の見出しは、押したボタンが消えたときのフォーカスの移動先にする（Tab の順には入れない）。
  const feedTitle = feedRoot.querySelector<HTMLElement>("#feed-title");
  feedTitle?.setAttribute("tabindex", "-1");
  statusTitle.tabIndex = -1;
  const announce = (message: string): void => {
    announcer.textContent = "";
    // 同じ文でも読み上げられるよう、空にしてから次の瞬間に入れる。
    win?.setTimeout(() => { announcer.textContent = message; }, 50);
  };
  /** 押したボタンや入力欄が、隠れた・無効になった・消えたことで、フォーカスが失われているか。 */
  const focusLost = (): boolean => {
    const active = dom.activeElement;
    return !active || active === dom.body || Boolean(active.closest("[hidden]")) || (active as HTMLButtonElement).disabled === true;
  };
  /** 画面の見出し（記事を書くと記事は、それぞれの部品がフォーカスを移す）。 */
  const viewHeading = (view: View): HTMLElement | null =>
    view === "feed" ? feedTitle : view === "account" ? statusTitle : view === "recovery" ? recoveryRoot.querySelector<HTMLElement>("h2") : null;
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

  updateTitle = (): void => {
    let name: string;
    if (currentView === "feed") { const query = feed.currentQuery(), tag = feed.currentTag(); name = query ? `「${query}」の検索結果` : tag ? `#${tag}` : "フィード"; }
    else if (currentView === "article") name = articleTitle ?? "記事";
    else if (currentView === "documents") name = editingTitle !== null ? `${editingTitle.trim() || "無題の記事"} を編集` : "記事を書く";
    else if (currentView === "recovery") name = "削除した記事";
    else name = localMode ? "保存方法" : signedIn ? "アカウント設定" : "ログイン";
    dom.title = `${name} – tenote`;
  };
  const showView = (view: View): void => {
    if (view !== "account" && view !== "feed" && view !== "article" && !signedIn) { pendingWrite = true; pendingTarget = view; view = "account"; if (pendingTarget === "documents") loginNeeded = true; }
    // フィードや記事へ移ったとき、ログインできたときは案内を消す（後でログアウトしたときに、押していない「記事を書く」の案内を出さない）。
    else if (view === "feed" || view === "article" || signedIn) loginNeeded = false;
    if (view === "recovery" && !options.httpTransport) view = "documents";
    // 戻る・進むなどで画面が変わったとき、開いたままのメニューを残さない（フォーカスがメニュー内ならボタンへ戻す）。
    if (view !== currentView && menuOpen) setMenu(false, accountArea.contains(dom.activeElement));
    currentView = view;
    syncAccountButton();
    storageInfo.hidden = !signedIn;
    // ログイン画面（未ログインのアカウント画面）では、アプリの短い説明と色付きの例文を示す。「記事を書く」から来たときは、理由も読み上げる。
    loginPrompt.hidden = signedIn || localMode;
    const reason = loginNeeded && !signedIn && !localMode ? "記事を書くにはログインが必要です" : "";
    if (loginRequired.textContent !== reason) loginRequired.textContent = reason;
    for (const panel of panels) panel.hidden = panel.dataset.view !== view;
    // 復元画面はアカウントの下にあるので、上位のボタンを控えめに示す。
    const section: View = view === "recovery" ? "account" : view;
    for (const button of navButtons) {
      const name = button.dataset.viewButton;
      if (name === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      button.toggleAttribute("data-section-current", name === section && name !== view);
    }
    updateTitle();
  };
  async function openArticle(id: string): Promise<void> {
    const revision = ++articleRevision; articleRoot.textContent = "記事を読み込んでいます…";
    articleTitle = null; updateTitle();
    if (!publications) { articleRoot.textContent = "公開記事を読み込めません。"; return; }
    try {
      const article = await publications.article(id); if (revision !== articleRevision) return;
      // 戻るリンク、大きなタイトル、その下の著者と日付、押せるタグ、本文の順に並べる。
      const back = dom.createElement("a"); back.className = "article-back"; back.href = "#feed"; back.textContent = "← フィードへ戻る";
      back.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); navigate("feed");
      });
      const title = createArticleTitle(dom, article.title);
      // 記事 ID から決まる絵文字を小さく添える（装飾。読み上げない）。
      const { emoji, background } = articleEmoji(article.id);
      const mark = dom.createElement("span"); mark.className = "article-emoji"; mark.setAttribute("aria-hidden", "true"); mark.style.background = background; mark.textContent = emoji;
      const head = dom.createElement("div"); head.className = "article-head"; head.append(mark, title);
      const byline = dom.createElement("p"); byline.className = "article-byline";
      const when = new Date(article.publishedAt);
      const time = dom.createElement("time");
      if (!Number.isNaN(when.getTime())) { time.dateTime = article.publishedAt; time.textContent = when.toLocaleDateString("ja-JP"); }
      byline.append(dom.createTextNode(`${article.author} · `), time);
      // タグはフィードのタグと同じ動作（そのタグで絞り込んだフィードを開く）。選択中の印も同じ。
      const tags = dom.createElement("div"); tags.className = "article-tags";
      for (const name of article.tags) {
        const tagButton = dom.createElement("button"); tagButton.type = "button"; tagButton.textContent = `#${name}`; tagButton.dataset.tagValue = name;
        tagButton.setAttribute("aria-pressed", String(feed.currentTag() === name));
        tagButton.addEventListener("click", () => { feed.setTag(name); navigate("feed"); });
        tags.append(tagButton);
      }
      tags.hidden = article.tags.length === 0;
      // 本文は Markdown を描画したまま、右上の切り替えで入力の色を付ける。本文の下に色付きの別の表示は置かない。
      const body = createReaderBody(dom); body.render({ text: article.text, spans: article.spans });
      const author = dom.createElement("p"); author.className = "article-author"; author.textContent = article.authorBio ? `${article.author}：${article.authorBio}` : article.author;
      articleRoot.replaceChildren(back, head, byline, tags, body.element, author);
      articleTitle = article.title.trim() || "無題の記事"; updateTitle();
      // 読み込めたら、記事のタイトルへフォーカスを移す（読み上げ・キーボードの利用者が記事の先頭から読めるように）。
      // 読み込みの間に検索欄などへ移って入力している人からは、フォーカスを奪わない（見えている入力欄にあるときは動かさない）。
      const active = dom.activeElement;
      const typing = (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) && active.getClientRects().length > 0;
      if (!typing) title.focus();
    } catch (error) {
      if (revision !== articleRevision) return;
      if (error instanceof Error && error.message === "見つかりません") showArticleNotFound();
      else {
        const message = dom.createElement("p"); message.textContent = "記事を読み込めませんでした。";
        const retry = dom.createElement("button"); retry.type = "button"; retry.textContent = "再試行"; retry.addEventListener("click", () => { void openArticle(id); });
        articleRoot.replaceChildren(message, retry);
      }
    }
  }
  let routed = false;
  function showArticleNotFound(): void {
    articleRevision++;
    articleRoot.textContent = "記事が見つからないか、公開が停止されています。";
    articleTitle = "記事が見つかりません"; updateTitle();
  }
  function navigate(view: View, id?: string, push = true): void {
    const previous = currentView;
    showView(view);
    // 画面が変わり、押したボタン（記事の「← フィードへ戻る」やタグなど）が隠れてフォーカスが失われたら、新しい画面の見出しへ移す。
    // 起動直後の表示ではフォーカスを動かさない。
    if (routed && previous !== currentView && focusLost()) viewHeading(currentView)?.focus();
    if (push && win) {
      const hash = currentView === "article" && id ? `#article=${encodeURIComponent(id)}` : `#${currentView}`;
      if (win.location.hash !== hash) win.history.pushState(null, "", hash);
    }
    if (currentView === "article" && id) void openArticle(id);
    // ID のない #article= では、直前の記事を残さず「見つかりません」を出す。
    else if (currentView === "article") showArticleNotFound();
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
    // 戻る・進むで画面が変わるとき、開いたままの確認ダイアログは取り消す（見えない編集を破棄してしまわないため）。
    dismissConfirmDialogs(dom);
    // 共有のダイアログも閉じる（記事一覧の画面を離れた後のフィードなどの上に残さない）。
    shareDialog?.close(); shareDialog = null;
    const value = win?.location.hash ?? "";
    // 共有ページは別の組み立て（起動時に #share= を見て決める）なので、hash だけで共有リンクへ移ったら開き直す。
    if (options.httpTransport && value.startsWith("#share=") && win) { win.location.reload(); return; }
    if (value.startsWith("#article=")) { try { navigate("article", decodeURIComponent(value.slice(9)), false); } catch { navigate("feed", undefined, false); } }
    // 取り除いた「入力の特徴」の URL は、編集中ならその編集画面、そうでなければフィードへ履歴を増やさずに転送する。
    else if (value === "#attributes") {
      const target: View = workspace?.isEditing() ? "documents" : "feed";
      win?.history.replaceState(null, "", `#${target}`);
      navigate(target, undefined, false);
    }
    // 共有はダイアログになったので、残っている #sharing の URL は「記事を書く」へ履歴を増やさずに転送する。
    else if (value === "#sharing") {
      win?.history.replaceState(null, "", "#documents");
      navigate("documents", undefined, false);
    }
    else if (["#documents", "#recovery", "#account"].includes(value)) navigate(value.slice(1) as View, undefined, false);
    else navigate("feed", undefined, false);
  };
  for (const button of navButtons) {
    if (button === accountButton) continue;
    button.addEventListener("click", () => { void (async () => {
      if (button.dataset.viewButton === "documents" && options.focusMode !== false && workspace) {
        // 別の画面から戻るときは、開いていた編集画面（未保存の変更を含む）にそのまま戻る。
        // 「記事を書く」の画面で編集中に押したときだけ、「← 記事一覧へ戻る」と同じ動作（未保存なら破棄の確認）にする。
        if ((currentView === "documents" || !workspace.isEditing()) && !await workspace.showList()) return;
      }
      navigate(button.dataset.viewButton as View);
    })(); });
  }
  searchForm.addEventListener("submit", event => {
    event.preventDefault();
    navigate("feed"); feed.search(searchInput.value);
    if (header.hasAttribute("data-search-open")) setSearchOpen(false, true);
  });
  win?.addEventListener("popstate", route);
  route();
  routed = true;
  const confirmDiscard = (): Promise<boolean> => confirmDialog(dom, {
    title: "変更を破棄しますか？", message: "保存されていない変更があります。破棄すると元に戻せません。", confirmLabel: "破棄する", danger: true,
  });
  const createButton = (): HTMLButtonElement | null => workspaceRoot.querySelector<HTMLButtonElement>("[data-create]");

  /** 編集画面と保存操作を結ぶ。保存は編集画面自身のボタンではなく、文書管理のものを使う。 */
  const mountWorkspaceEditor = (
    editorRoot: HTMLElement, state: EditorState,
    onChange: (document: TenoteDocument) => void, tools: WorkspaceEditorTools,
  ): WorkspaceEditor => {
    const toolbarButton = (iconName: IconName, text: string): { button: HTMLButtonElement; label: HTMLElement } => {
      const button = dom.createElement("button"); button.type = "button"; button.className = "toolbar-button";
      const label = dom.createElement("span"); label.className = "toolbar-button__label"; label.textContent = text;
      button.append(createIcon(dom, iconName), label);
      return { button, label };
    };
    // プレビューは本文の下に出し、ツールバーのボタンで開閉する。
    const { button: previewButton } = toolbarButton("eye", "プレビュー"); previewButton.setAttribute("aria-expanded", "false");
    const preview = dom.createElement("section"); preview.className = "markdown-preview"; preview.hidden = true; preview.setAttribute("aria-label", "Markdown プレビュー");
    // プレビューも公開記事と同じ部品で描き、右上の切り替えで入力の色を付ける（初期値は単色）。
    // 本文欄の切り替えと同じ画面に並ぶので、読み上げの名前で区別する。
    const previewBody = createReaderBody(dom, { label: "プレビューの入力の色" }); preview.append(previewBody.element);
    let editorState = state;
    const renderPreview = (): void => { const current = editorState.document; previewBody.render({ text: current?.text ?? "", spans: current?.spans ?? [] }); };
    previewButton.addEventListener("click", () => {
      preview.hidden = !preview.hidden; previewButton.setAttribute("aria-expanded", String(!preview.hidden));
      if (!preview.hidden) { renderPreview(); preview.scrollIntoView?.({ block: "nearest" }); }
    });
    const below = dom.createElement("div"); below.dataset.editorBelow = ""; below.append(preview);
    const editor = mountEditorSessionPrototype(editorRoot, state, onChange, () => {}, {
      now: options.now, controls: below,
      onRecovery: tools.saveabilityChanged,
    });
    // 公開中・下書きのバッジ（タイトルの横）と、公開中の記事を保存したときの案内（ツールバーのすぐ下）。
    const badgeSlot = editorRoot.querySelector<HTMLElement>("[data-title-badge]");
    const publishNote = dom.createElement("p"); publishNote.className = "editor-publish-note"; publishNote.dataset.publishNote = "";
    publishNote.textContent = "保存すると、公開中の記事も更新されます。"; publishNote.hidden = true;
    tools.controls.after(publishNote);
    const showPublished = (published: boolean): void => {
      if (badgeSlot) {
        const badge = dom.createElement("span"); badge.className = `badge badge--${published ? "published" : "draft"}`; badge.dataset.publicationBadge = published ? "published" : "draft";
        badge.textContent = published ? "公開中" : "下書き";
        badgeSlot.replaceChildren(badge);
      }
      publishNote.hidden = !published;
    };
    const publicationControls = publications ? mountPublicationControls(publications, state, () => feed.reload(), () => !tools.isBusy() && !editor.inRecovery(), { onPublishedChange: showPublished }, dom) : null;
    // 「…」のメニュー。書き出しと、その説明を置く。
    const moreWrap = dom.createElement("div"); moreWrap.className = "toolbar-menu";
    const more = dom.createElement("button"); more.type = "button"; more.className = "icon-button"; more.dataset.moreButton = "";
    // ARIA の menu ロールではなく、開閉ボタンと項目のリストにする（アカウントのメニューと同じ）。aria-haspopup は付けない。
    more.setAttribute("aria-label", "その他"); more.dataset.tip = "その他"; more.append(createIcon(dom, "ellipsis"));
    const menu = dom.createElement("ul"); menu.className = "toolbar-menu__list"; menu.id = `editor-more-menu-${++moreCount}`;
    const exportItem = dom.createElement("li");
    const exportButton = editorRoot.querySelector<HTMLButtonElement>("[data-text-export]");
    const exportNote = dom.createElement("span"); exportNote.className = "toolbar-menu__note"; exportNote.id = `${menu.id}-export-note`; exportNote.textContent = "本文のみ。色や入力属性は含まれません";
    if (exportButton) { exportButton.setAttribute("aria-describedby", exportNote.id); exportItem.append(exportButton, exportNote); }
    menu.append(exportItem); moreWrap.append(more, menu);
    const morePopup = createToolbarPopup(more, menu, { focusOnOpen: () => menu.querySelector<HTMLElement>("button:not(:disabled)") });
    // 項目を選んだらメニューを閉じ、押した項目が隠れる代わりにフォーカスをボタンへ戻す。
    menu.addEventListener("click", event => { if ((event.target as Element).closest("button")) morePopup.close(true); });
    // ツールバーは「状態・プレビュー・公開設定・保存・…」の順に並べる。
    tools.saveButton.before(previewButton);
    if (publicationControls) { tools.saveButton.before(publicationControls.toggle); tools.controls.append(publicationControls.panel); }
    tools.saveButton.after(moreWrap);
    // 編集画面自身の保存ボタンは隠し、文書管理の保存ボタンだけを出す。最初のボタンは入力の色の切り替えなので名指しで探す。
    const own = editorRoot.querySelector<HTMLButtonElement>("[data-editor-save]");
    if (own) own.hidden = true;
    // 開いたらすぐ本文を入力できるよう、フォーカスを本文へ移す。
    editorRoot.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    return {
      update(next): void { editorState = next; editor.update(next); publicationControls?.update(next); if (!preview.hidden) renderPreview(); },
      destroy(): void { publicationControls?.destroy(); morePopup.destroy(); publishNote.remove(); previewBody.destroy(); editor.destroy(); },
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
      focusMode: options.focusMode !== false,
      ...(publications ? { loadPublishedIds: () => publications.publishedIds() } : {}),
      recoveryAvailable: Boolean(options.httpTransport),
      // 共有はダイアログで開く。閉じたら押した共有アイコンへフォーカスを戻す（一覧が描き直されていれば同じ記事のアイコンへ）。
      ...(options.httpTransport ? { onShare: (document: TenoteDocument, opener: HTMLElement) => {
        shareDialog?.close();
        shareDialog = openShareDialog(root, new HttpSharing(options.httpTransport!), document, () =>
          Array.from(workspaceRoot.querySelectorAll<HTMLElement>("[data-share-id]")).find(button => button.dataset.shareId === document.id) ?? (opener.isConnected ? opener : null));
      } } : {}),
      onEditingChange: title => { editingTitle = title; updateTitle(); },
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
  const closeWorkspace = (): void => { profileView?.destroy(); profileView = null; shareDialog?.close(); shareDialog = null; recoveryView?.destroy(); recoveryView = null; workspace?.destroy(); workspace = null; };
  const canSignOut = async (): Promise<boolean> => !workspace || workspace.canClose() ||
    confirmDialog(dom, { title: "ログアウトしますか？", message: "保存していない変更や保存中の内容は失われることがあります。", confirmLabel: "ログアウト", danger: true });
  if (options.httpTransport) {
    const auth = mountUsernameAuthPrototype(area, options.httpTransport, {
      canSignOut,
      hasUnsavedChanges: () => workspace !== null && !workspace.canClose(),
      slots: { logout: logoutSlot, danger: dangerSlot },
      onAuthenticatedChange(authenticated, { fromForm }) {
        signedIn = authenticated;
        if (authenticated) {
          // ログインのフォームから来たら、行き先の主な操作（記事を書くなら「新規作成」）へフォーカスを移す。
          // 通信中はフォームが無効になってフォーカスが失われるため、activeElement ではなく fromForm で判断する。
          const toDocuments = pendingWrite && pendingTarget === "documents";
          openWorkspace((fromForm || area.contains(dom.activeElement)) && toDocuments);
          if (publications) profileView = mountProfile(profileRoot, publications);
          if (pendingWrite) { pendingWrite = false; navigate(pendingTarget); } else showView(currentView);
          if (fromForm && currentView !== "account") announce("ログインしました。");
          if (fromForm && !toDocuments && focusLost()) viewHeading(currentView)?.focus();
        }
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
    // ログインのない版なので、ログインやログアウトに触れない説明にする。
    storageText.textContent = options.storageExplanation ?? LOCAL_STORAGE_EXPLANATION;
    area.textContent = "ログインせず、この端末のブラウザー内に保存して利用しています。ブラウザーデータを消すと記事も失われます。同じブラウザーを使える人は保存した記事を閲覧できます。";
    signedIn = true;
    if (pendingWrite) { pendingWrite = false; showView("documents"); } else showView(currentView);
    openWorkspace(false);
    return;
  }
  try { const auth = mountAuthView(area, options.auth ?? createNeonAuthService(authUrl), {
    canSignOut, logoutSlot,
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
