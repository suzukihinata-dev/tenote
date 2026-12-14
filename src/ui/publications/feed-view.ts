import type { ArticleCard } from "../../contracts/publication.ts";
import { HttpPublications } from "../../infrastructure/http-publications.ts";
import { articleEmoji } from "./article-emoji.ts";

/** 公開記事だけを表示する。応答が前後しても古い条件を上書きしない。 */
export function mountFeed(root: HTMLElement, service: HttpPublications | null, openArticle: (id: string) => void, clearSearch: () => void = () => {}, onFilterChange: () => void = () => {}) {
  const doc = root.ownerDocument;
  root.innerHTML = `<div class="feed-layout"><aside class="feed-sidebar" aria-label="タグ"><h2>タグ</h2><p>タグから記事を探す</p><div data-feed-tags></div></aside>
    <section class="feed-content" aria-labelledby="feed-title"><div class="feed-heading"><h2 id="feed-title">みんなの記事</h2></div><p data-feed-status role="status"></p><div class="article-grid" data-feed-cards></div><button type="button" data-feed-more hidden>もっと見る</button></section></div>`;
  const tagsRoot = root.querySelector<HTMLElement>("[data-feed-tags]")!;
  const status = root.querySelector<HTMLElement>("[data-feed-status]")!;
  const cards = root.querySelector<HTMLElement>("[data-feed-cards]")!;
  const more = root.querySelector<HTMLButtonElement>("[data-feed-more]")!;
  const title = root.querySelector<HTMLElement>("#feed-title")!;
  let q = "", tag = "", cursor: string | null = null, revision = 0, tagRevision = 0;
  const button = (name: string, callback: () => void): HTMLButtonElement => {
    const item = doc.createElement("button"); item.type = "button"; item.textContent = name; item.addEventListener("click", callback); return item;
  };
  /** タグ名（空は「すべての記事」）を押せる印つきのボタンにする。選択中かどうかは syncPressed で反映する。 */
  const tagButton = (label: string, name: string): HTMLButtonElement => {
    const item = button(label, () => { tag = name; q = ""; clearSearch(); void refresh(); });
    item.dataset.tagValue = name; item.setAttribute("aria-pressed", String(tag === name && q === "")); return item;
  };
  function syncPressed(): void {
    for (const item of root.querySelectorAll<HTMLButtonElement>("button[data-tag-value]")) item.setAttribute("aria-pressed", String(item.dataset.tagValue === tag && q === ""));
  }
  function addCard(article: ArticleCard): void {
    const card = doc.createElement("article"); card.className = "article-card";
    // サムネイル（装飾）。絵文字は記事 ID から決まるので、読み込むたびに変わらない。
    const { emoji, background } = articleEmoji(article.id);
    const thumb = doc.createElement("div"); thumb.className = "article-card__thumb"; thumb.setAttribute("aria-hidden", "true"); thumb.style.background = background; thumb.textContent = emoji;
    // タイトルのリンクを ::after でカード全体に広げる（stretched link）。
    const heading = doc.createElement("h3"); const link = doc.createElement("a"); link.className = "article-card__link";
    link.href = `#article=${encodeURIComponent(article.id)}`; link.textContent = article.title.trim() || "無題の記事";
    // 修飾キーなし・左ボタンだけ画面遷移にする。Ctrl・Cmd・Shift・Alt 付きは既定の動作に任せ、新しいタブなどで開けるようにする。
    link.addEventListener("click", event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault(); openArticle(article.id);
    });
    heading.append(link);
    const excerpt = doc.createElement("p"); excerpt.className = "article-card__excerpt"; excerpt.textContent = article.excerpt || "本文はありません。";
    const meta = doc.createElement("p"); meta.className = "article-card__meta";
    const when = new Date(article.publishedAt); meta.textContent = `${article.author} · ${Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("ja-JP")}`;
    const labels = doc.createElement("div"); labels.className = "article-card__tags";
    for (const name of article.tags) labels.append(tagButton(`#${name}`, name));
    const body = doc.createElement("div"); body.className = "article-card__body"; body.append(heading, excerpt, meta, labels);
    card.append(thumb, body); cards.append(card);
  }
  async function load(append: boolean): Promise<void> {
    const current = ++revision; const page = append ? cursor ?? "" : "";
    status.textContent = "記事を読み込んでいます…"; more.hidden = true;
    if (!service) { cards.replaceChildren(); status.textContent = "公開フィードはサーバー保存の環境で利用できます。"; return; }
    try {
      const result = await service.list(q, tag, page);
      if (current !== revision) return;
      if (!append) cards.replaceChildren();
      for (const item of result.articles) addCard(item);
      cursor = result.nextCursor; more.hidden = cursor === null;
      // 検索とタグの絞り込みでは、結果の件数も読み上げる（結果があっても画面の変化が伝わるように）。
      const count = cards.childElementCount;
      status.textContent = !count ? "該当する公開記事はありません。" : q || tag ? `${count}件の記事が見つかりました${cursor === null ? "" : "（続きがあります）"}。` : "";
    } catch {
      if (current !== revision) return;
      status.replaceChildren(doc.createTextNode("記事を読み込めませんでした。 "), button("再試行", () => { void load(append); }));
    }
  }
  async function loadTags(): Promise<void> {
    const current = ++tagRevision;
    tagsRoot.replaceChildren(tagButton("すべての記事", ""));
    if (!service) return;
    const loadPage = async (cursor = "", oldButton?: HTMLButtonElement) => {
      if (oldButton) oldButton.disabled = true;
      try {
        const values = await service.tags(cursor); if (current !== tagRevision) return;
        oldButton?.remove();
        for (const name of values.tags) tagsRoot.append(tagButton(`#${name}`, name));
        if (values.nextCursor !== null) { const next = button("タグをもっと見る", () => { void loadPage(values.nextCursor!, next); }); tagsRoot.append(next); }
      } catch {
        if (current !== tagRevision) return;
        if (oldButton) { oldButton.disabled = false; oldButton.textContent = "タグの読み込みを再試行"; }
        else { const note = doc.createElement("p"); note.textContent = "タグを読み込めませんでした。"; tagsRoot.append(note, button("再試行", () => { void loadTags(); })); }
      }
    };
    await loadPage();
  }
  async function refresh(): Promise<void> { syncPressed(); onFilterChange(); title.textContent = q ? `「${q}」の検索結果` : tag ? `#${tag} の記事` : "みんなの記事"; await load(false); }
  more.addEventListener("click", () => { void load(true); });
  void loadTags(); void refresh();
  return {
    search(value: string) { q = value.trim(); tag = ""; void refresh(); },
    reload() { void loadTags(); void refresh(); },
    /** 記事ページのタグから、そのタグで絞り込んだ状態にする。表示の更新は、続けて reload() を呼んで行う。 */
    setTag(name: string) { tag = name; q = ""; clearSearch(); },
    currentTag(): string { return q === "" ? tag : ""; },
    /** 検索中の語（検索していなければ空）。 */
    currentQuery(): string { return q; },
  };
}
