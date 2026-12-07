import type { DeletedDocument, DocumentRecovery } from "../../contracts/recovery.ts";

/** 削除済み一覧は手動で取得し、復元操作後は通常の一覧を更新する。 */
export function mountRecoveryView(root: HTMLElement, repository: DocumentRecovery, onRestored: () => void): { destroy(): void } {
  const dom = root.ownerDocument;
  const heading = dom.createElement("h3");
  heading.textContent = "削除した文書";
  const load = dom.createElement("button");
  load.type = "button";
  load.textContent = "削除した文書を表示";
  const status = dom.createElement("p");
  status.setAttribute("role", "status");
  const list = dom.createElement("ul");
  root.replaceChildren(heading, load, status, list);
  let disposed = false;
  let pending = false;
  let generation = 0;
  async function refresh(): Promise<boolean> {
    if (pending || disposed) return false;
    pending = true;
    load.disabled = true;
    status.textContent = "読み込み中…";
    const revision = ++generation;
    let result;
    try { result = await repository.listDeleted(); }
    catch { result = { ok: false as const, error: "unavailable" as const }; }
    if (disposed || revision !== generation) return false;
    pending = false;
    load.disabled = false;
    if (!result.ok) { status.textContent = "削除した文書を読み込めませんでした。再試行してください。"; return false; }
    list.replaceChildren();
    status.textContent = result.value.length ? "削除から30日以内の文書を復元できます。" : "復元できる文書はありません。";
    for (const document of result.value) {
      const item = dom.createElement("li");
      const name = document.title.trim() || "無題の文書";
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
    load.disabled = true;
    for (const button of list.querySelectorAll("button")) button.disabled = true;
    status.textContent = "復元中…";
    let result;
    try { result = await repository.restore(document); }
    catch { result = { ok: false as const, error: "unavailable" as const }; }
    if (disposed) return;
    pending = false;
    load.disabled = false;
    if (!result.ok) {
      status.textContent = result.error === "conflict" ? "期限切れか別の操作で文書が変更されました。一覧を更新してください。" : "復元できませんでした。再試行してください。";
      for (const button of list.querySelectorAll("button")) button.disabled = false;
      return;
    }
    onRestored();
    if (await refresh() && !disposed) status.textContent = "文書を復元しました。復元した文書を編集する前に、未保存の変更を保存してから画面を再読み込みしてください。";
  }
  load.addEventListener("click", () => { void refresh(); });
  return { destroy() { disposed = true; generation++; root.replaceChildren(); } };
}
