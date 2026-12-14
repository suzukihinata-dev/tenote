import type { DeletedDocument, DocumentRecovery } from "../../contracts/recovery.ts";

/**
 * 削除した記事の画面。上部に「アカウント › 削除した記事」の現在地を置き、一覧は画面を開くたびに読み込む
 * （reload）。復元操作の後は通常の一覧も更新する。読み込みに失敗したときだけ再試行のボタンを出す。
 */
export function mountRecoveryView(root: HTMLElement, repository: DocumentRecovery, onRestored: () => void): { destroy(): void; reload(): void } {
  const dom = root.ownerDocument;
  const crumbs = dom.createElement("nav");
  crumbs.className = "breadcrumb";
  crumbs.setAttribute("aria-label", "現在地");
  const crumbList = dom.createElement("ol");
  const parent = dom.createElement("li");
  const parentLink = dom.createElement("a");
  parentLink.href = "#account";
  parentLink.textContent = "アカウント";
  parent.append(parentLink);
  const here = dom.createElement("li");
  here.setAttribute("aria-current", "page");
  here.textContent = "削除した記事";
  crumbList.append(parent, here);
  crumbs.append(crumbList);
  const heading = dom.createElement("h2");
  heading.textContent = "削除した記事";
  const retry = dom.createElement("button");
  retry.type = "button";
  retry.textContent = "再試行";
  retry.hidden = true;
  const status = dom.createElement("p");
  status.setAttribute("role", "status");
  const list = dom.createElement("ul");
  root.replaceChildren(crumbs, heading, status, retry, list);
  let disposed = false;
  let pending = false;
  let generation = 0;
  async function refresh(): Promise<boolean> {
    if (pending || disposed) return false;
    pending = true;
    retry.hidden = true;
    status.textContent = "読み込み中…";
    const revision = ++generation;
    let result;
    try { result = await repository.listDeleted(); }
    catch { result = { ok: false as const, error: "unavailable" as const }; }
    if (disposed || revision !== generation) return false;
    pending = false;
    if (!result.ok) { status.textContent = "削除した記事を読み込めませんでした。"; retry.hidden = false; return false; }
    list.replaceChildren();
    status.textContent = result.value.length ? "削除から30日以内の記事を復元できます。" : "復元できる記事はありません。";
    for (const document of result.value) {
      const item = dom.createElement("li");
      const name = document.title.trim() || "無題の記事";
      const label = dom.createElement("span");
      label.textContent = `${name}（復元期限 ${new Date(document.expiresAt).toLocaleString()}）`;
      const restore = dom.createElement("button");
      restore.type = "button";
      restore.textContent = "復元";
      restore.setAttribute("aria-label", `「${name}」を復元`);
      restore.addEventListener("click", () => { void restoreOne(document); });
      item.append(label, restore);
      list.append(item);
    }
    return true;
  }
  async function restoreOne(document: DeletedDocument): Promise<void> {
    if (pending || disposed) return;
    pending = true;
    for (const button of list.querySelectorAll("button")) button.disabled = true;
    status.textContent = "復元中…";
    let result;
    try { result = await repository.restore(document); }
    catch { result = { ok: false as const, error: "unavailable" as const }; }
    if (disposed) return;
    pending = false;
    if (!result.ok) {
      status.textContent = result.error === "conflict" ? "期限切れか別の操作で記事が変更されました。一覧を更新してください。" : "復元できませんでした。再試行してください。";
      for (const button of list.querySelectorAll("button")) button.disabled = false;
      retry.hidden = result.error !== "conflict";
      return;
    }
    onRestored();
    if (await refresh() && !disposed) status.textContent = "記事を復元しました。";
  }
  retry.addEventListener("click", () => { void refresh(); });
  return { destroy() { disposed = true; generation++; root.replaceChildren(); }, reload() { void refresh(); } };
}
