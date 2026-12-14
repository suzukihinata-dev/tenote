import { HttpSharing } from "../../infrastructure/http-sharing.ts";
import type { ShareMode } from "../../core/shared-document.ts";

/** 選択した保存済み文書だけを共有する。URL の秘密は作成直後のみ表示する。 */
export function mountShareView(root: HTMLElement, service: HttpSharing, documentId: string, title: string): { destroy(): void } {
  const dom = root.ownerDocument;
  const win = dom.defaultView;
  const heading = dom.createElement("h3");
  heading.textContent = `「${title.trim() || "無題の文書"}」の共有`;
  // 共有の画面を開いたとき、フォーカスの移動先にする。
  heading.tabIndex = -1;
  const info = dom.createElement("p");
  info.textContent = "保存済みの内容を共有します。URL を知る人は誰でも閲覧でき、転送を防げません。停止後も相手が保存したコピーは回収できません。";
  const label = dom.createElement("label");
  label.textContent = "共有する内容";
  const mode = dom.createElement("select");
  for (const [value, name] of [["snapshot", "固定版（共有時の内容）"], ["latest", "最新版（保存内容に追随）"]]) {
    const option = dom.createElement("option"); option.value = value; option.textContent = name; mode.append(option);
  }
  label.append(mode);
  const create = dom.createElement("button"); create.type = "button"; create.textContent = "共有リンクを作成";
  const refresh = dom.createElement("button"); refresh.type = "button"; refresh.textContent = "共有一覧を更新";
  const result = dom.createElement("div");
  const status = dom.createElement("p"); status.setAttribute("role", "status");
  const list = dom.createElement("ul");
  root.replaceChildren(heading, info, label, create, refresh, result, status, list);
  let disposed = false;
  let pending = false;
  function setPending(value: boolean): void { pending = value; create.disabled = value; refresh.disabled = value; mode.disabled = value; for (const button of list.querySelectorAll("button")) button.disabled = value; }
  async function load(): Promise<boolean> {
    if (pending || disposed) return false;
    setPending(true); status.textContent = "共有一覧を読み込み中…";
    try {
      const shares = await service.list(documentId);
      if (disposed) return false;
      list.replaceChildren();
      for (const share of shares) {
        const item = dom.createElement("li");
        const text = dom.createElement("span");
        text.textContent = `${share.mode === "snapshot" ? "固定版" : "最新版"}・${new Date(share.createdAt).toLocaleString()}・${share.revoked ? "停止済み" : "有効"}`;
        item.append(text);
        if (!share.revoked) {
          const button = dom.createElement("button"); button.type = "button"; button.textContent = "共有を停止";
          button.setAttribute("aria-label", `${text.textContent}の共有を停止`);
          button.addEventListener("click", () => { void revoke(share.id); }); item.append(button);
        }
        list.append(item);
      }
      status.textContent = shares.length ? "共有 URL は作成時のみ表示されます。" : "共有リンクはありません。";
      return true;
    } catch { if (!disposed) status.textContent = "共有一覧を読み込めませんでした。"; return false; }
    finally { if (!disposed) setPending(false); }
  }
  async function revoke(id: string): Promise<void> {
    if (pending || disposed || !win?.confirm("この共有リンクを停止しますか？")) return;
    setPending(true); status.textContent = "共有を停止中…";
    try { await service.revoke(id); if (disposed) return; setPending(false); if (await load() && !disposed) status.textContent = "共有を停止しました。"; }
    catch { if (!disposed) { status.textContent = "共有を停止できませんでした。"; setPending(false); } }
  }
  create.addEventListener("click", () => { void (async () => {
    if (pending || disposed || !win) return;
    setPending(true); status.textContent = "共有リンクを作成中…"; result.replaceChildren();
    try {
      const created = await service.create(documentId, mode.value as ShareMode);
      if (disposed) return;
      const url = new URL(win.location.href); url.search = ""; url.hash = `share=${created.token}`;
      const outputLabel = dom.createElement("label"); outputLabel.textContent = "共有 URL（この画面で控えてください）";
      const output = dom.createElement("input"); output.readOnly = true; output.value = url.toString(); outputLabel.append(output);
      result.replaceChildren(outputLabel);
      setPending(false); const loaded = await load();
      if (!disposed) status.textContent = loaded ? "共有リンクを作成しました。URL は後から再表示できません。" : "共有リンクを作成しましたが、一覧を読み込めませんでした。URL は後から再表示できません。";
    } catch { if (!disposed) { status.textContent = "共有リンクを作成できませんでした。"; setPending(false); } }
  })(); });
  refresh.addEventListener("click", () => { void load(); });
  void load();
  return { destroy() { disposed = true; root.replaceChildren(); } };
}
