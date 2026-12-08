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
  /** 明示的に注入したときだけ使う、未公開の統合試験用接続。 */
  experimentalHttpTransport?: DocumentTransport;
  storageExplanation?: string;
}

/**
 * 認証後に文書を作成・編集し、暫定の保存先へ保存できる。
 * 保存先は Neon を予定しているが未実装で、画面は保存先の実装に依存しない。
 */
export function mountApp(root: HTMLElement, options: AppOptions = {}): void {
  const hash = root.ownerDocument.defaultView?.location.hash ?? "";
  if (options.experimentalHttpTransport && hash.startsWith("#share=")) {
    mountSharedView(root, new HttpSharing(options.experimentalHttpTransport), hash.slice("#share=".length));
    return;
  }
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
        <div data-workspace></div>
        <div data-recovery></div>
        <div data-sharing></div>
      </section>
    </main>`;
  const area = root.querySelector<HTMLElement>("[data-auth]")!;
  const documents = root.querySelector<HTMLElement>("[data-documents]")!;
  const workspaceRoot = root.querySelector<HTMLElement>("[data-workspace]")!;
  const recoveryRoot = root.querySelector<HTMLElement>("[data-recovery]")!;
  const sharingRoot = root.querySelector<HTMLElement>("[data-sharing]")!;
  const dom = root.ownerDocument;
  const win = dom.defaultView;
  let workspace: DocumentWorkspace | null = null;
  let recoveryView: { destroy(): void } | null = null;
  let shareView: { destroy(): void } | null = null;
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
    const repository = options.experimentalHttpTransport ? new HttpDocumentRepository(options.experimentalHttpTransport) :
      options.repository ?? new IndexedDbDocumentRepository();
    const instance = new DocumentWorkspace(workspaceRoot, repository, {
      createId: () => crypto.randomUUID(),
      now: () => new Date().toISOString(),
      confirmDiscard,
      headingLevel: "h3",
      ...(options.experimentalHttpTransport ? { storageExplanation: options.storageExplanation ?? "これは検証用の保存画面です。保存先や認証の運用は未確認です。テキスト書き出しでは本文のみを保存します。" } : {}),
      recoveryAvailable: Boolean(options.experimentalHttpTransport),
      ...(options.experimentalHttpTransport ? { onShare: (document: TenoteDocument) => {
        shareView?.destroy();
        shareView = mountShareView(sharingRoot, new HttpSharing(options.experimentalHttpTransport!), document.id, document.title);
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
  const closeWorkspace = (): void => { shareView?.destroy(); shareView = null; recoveryView?.destroy(); recoveryView = null; workspace?.destroy(); workspace = null; };
  const canSignOut = (): boolean => !workspace || workspace.canClose() ||
    Boolean(win?.confirm("保存していない変更や保存中の内容は失われることがあります。ログアウトしますか？"));
  if (options.experimentalHttpTransport) {
    mountUsernameAuthPrototype(area, options.experimentalHttpTransport, {
      canSignOut,
      onAuthenticatedChange(authenticated) {
        documents.hidden = !authenticated;
        if (authenticated) openWorkspace(area.contains(dom.activeElement));
        else closeWorkspace();
      },
    });
    return;
  }

  const authUrl = import.meta.env.VITE_NEON_AUTH_URL;
  if (!options.auth && !authUrl) {
    area.textContent = "認証サービスが設定されていません。";
    return;
  }
  try { mountAuthView(area, options.auth ?? createNeonAuthService(authUrl), {
    canSignOut,
    onUserChange(user) {
      documents.hidden = !user;
      if (user) {
        // ログイン欄で操作してログインした場合は、ログイン欄が隠れる前にフォーカスの移動先を決める。
        openWorkspace(area.contains(dom.activeElement));
      } else closeWorkspace();
    },
  }); }
  catch { area.textContent = "認証サービスの設定が正しくありません。"; }
}
