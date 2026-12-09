import type { ArticleCard } from "../../contracts/publication.ts";
import { HttpPublications } from "../../infrastructure/http-publications.ts";

/** 公開記事だけを表示する。応答が前後しても古い条件を上書きしない。 */
export function mountFeed(root: HTMLElement, service: HttpPublications | null, openArticle: (id: string) => void) {
  const doc = root.ownerDocument;
  root.innerHTML = `<div class="feed-layout"><aside class="feed-sidebar" aria-label="トピック"><h2>トピック</h2><p>タグから記事を探す</p><div data-feed-tags></div></aside>
    <section class="feed-content" aria-labelledby="feed-title"><div class="feed-heading"><div><p class="eyebrow">DISCOVER STORIES</p><h2 id="feed-title">みんなの記事</h2></div></div><p data-feed-status role="status"></p><div class="article-grid" data-feed-cards></div><button type="button" data-feed-more hidden>もっと見る</button></section></div>`;
  const tagsRoot = root.querySelector<HTMLElement>("[data-feed-tags]")!;
  const status = root.querySelector<HTMLElement>("[data-feed-status]")!;
  const cards = root.querySelector<HTMLElement>("[data-feed-cards]")!;
  const more = root.querySelector<HTMLButtonElement>("[data-feed-more]")!;
  const title = root.querySelector<HTMLElement>("#feed-title")!;
  let q = "", tag = "", cursor: string | null = null, revision = 0, tagRevision = 0;
  const button = (name: string, callback: () => void): HTMLButtonElement => {
    const item = doc.createElement("button"); item.type = "button"; item.textContent = name; item.addEventListener("click", callback); return item;
  };
  function addCard(article: ArticleCard): void {
    const card = doc.createElement("article"); card.className = "article-card";
    const heading = doc.createElement("h3"); const link = button(article.title.trim() || "無題の記事", () => openArticle(article.id)); link.className = "article-card__title"; heading.append(link);
    const excerpt = doc.createElement("p"); excerpt.className = "article-card__excerpt"; excerpt.textContent = article.excerpt || "本文はありません。";
    const meta = doc.createElement("p"); meta.className = "article-card__meta";
    const when = new Date(article.publishedAt); meta.textContent = `${article.author} · ${Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("ja-JP")}`;
    const labels = doc.createElement("div"); labels.className = "article-card__tags";
    for (const name of article.tags) { const item = button(`#${name}`, () => { tag = name; q = ""; void refresh(); }); labels.append(item); }
    card.append(meta, heading, excerpt, labels); cards.append(card);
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
      status.textContent = cards.childElementCount ? "" : "該当する公開記事はありません。";
    } catch {
      if (current !== revision) return;
      status.replaceChildren(doc.createTextNode("記事を読み込めませんでした。 "), button("再試行", () => { void load(append); }));
    }
  }
  async function loadTags(): Promise<void> {
    const current = ++tagRevision;
    tagsRoot.replaceChildren(button("すべての記事", () => { tag = ""; q = ""; void refresh(); }));
    if (!service) return;
    const loadPage = async (cursor = "", oldButton?: HTMLButtonElement) => {
      if (oldButton) oldButton.disabled = true;
      try {
        const values = await service.tags(cursor); if (current !== tagRevision) return;
        oldButton?.remove();
        for (const name of values.tags) tagsRoot.append(button(`#${name}`, () => { tag = name; q = ""; void refresh(); }));
        if (values.nextCursor !== null) { const next = button("トピックをもっと見る", () => { void loadPage(values.nextCursor!, next); }); tagsRoot.append(next); }
      } catch {
        if (current !== tagRevision) return;
        if (oldButton) { oldButton.disabled = false; oldButton.textContent = "トピックの読み込みを再試行"; }
        else { const note = doc.createElement("p"); note.textContent = "トピックを読み込めませんでした。"; tagsRoot.append(note, button("再試行", () => { void loadTags(); })); }
      }
    };
    await loadPage();
  }
  async function refresh(): Promise<void> { title.textContent = q ? `「${q}」の検索結果` : tag ? `#${tag} の記事` : "みんなの記事"; await load(false); }
  more.addEventListener("click", () => { void load(true); });
  void loadTags(); void refresh();
  return { search(value: string) { q = value.trim(); tag = ""; void refresh(); }, reload() { void loadTags(); void refresh(); } };
}
