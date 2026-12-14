import { HttpSharing } from "../../infrastructure/http-sharing.ts";
import { createArticleTitle, createReaderBody } from "../publications/article-view.ts";

/** 共有ページの冒頭に示す説明。閲覧専用であることと、色が証明ではないことを最初に伝える。 */
export const SHARED_NOTE = "共有された執筆の記録です。閲覧専用です。色は証明ではありません。";

/**
 * 共有された記事を読み取り専用で表示する。公開記事ページと同じ外枠（ロゴ・枠）、Markdown の描画、
 * 本文の右上の入力の色の切り替えを使う。読み込み中・見つからない・失敗の表示も同じ枠の中に出す。
 * 文字列を HTML として扱わない。
 */
export function mountSharedView(root: HTMLElement, service: HttpSharing, token: string): void {
  // 共有ページは本体と別の組み立てなので、戻る・進むや hash の変更で共有リンクを離れたら開き直して本体を出す。
  const view = root.ownerDocument.defaultView;
  view?.addEventListener("hashchange", () => { if (!view.location.hash.startsWith("#share=")) view.location.reload(); });
  const dom = root.ownerDocument;
  // ヘッダーは main の外に置き、banner のランドマークにする（本体と同じ構造）。
  const shell = dom.createElement("div");
  shell.className = "shell";
  const main = dom.createElement("main");
  const header = dom.createElement("header");
  header.className = "app-header";
  const top = dom.createElement("div");
  top.className = "header-bar";
  const logo = dom.createElement("h1");
  const home = dom.createElement("a");
  // ハッシュを除いた同じページ（本番では / のフィード）へ戻る。共有リンクの値は残さない。
  const location = dom.defaultView?.location;
  home.href = location ? `${location.pathname}${location.search}` : "/";
  home.textContent = "tenote";
  logo.append(home);
  top.append(logo);
  header.append(top);
  const panel = dom.createElement("section");
  panel.className = "documents-panel shared-panel";
  panel.setAttribute("aria-label", "共有された記事");
  const status = dom.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "共有された記事を読み込んでいます…";
  panel.append(status);
  main.append(panel);
  shell.append(header, main);
  root.replaceChildren(shell);
  void (async () => {
    try {
      const shared = await service.resolve(token);
      if (!shared) { status.textContent = "共有リンクが見つからないか、共有が停止されています。"; return; }
      const note = dom.createElement("p");
      note.className = "shared-note";
      note.textContent = SHARED_NOTE;
      const heading = createArticleTitle(dom, shared.title);
      dom.title = `${heading.textContent} – tenote`;
      const reader = createReaderBody(dom);
      reader.render({ text: shared.text, spans: shared.spans });
      panel.replaceChildren(note, heading, reader.element);
    } catch { status.textContent = "共有された記事を読み込めませんでした。"; }
  })();
}
