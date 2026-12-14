import { confirmDialog } from "../confirm-dialog.ts";
import { createIcon } from "../icons.ts";
import { HttpSharing } from "../../infrastructure/http-sharing.ts";
import { formatTimestamp } from "../documents/document-list.ts";
import type { ShareMode } from "../../core/shared-document.ts";

/** 選択した保存済みの記事だけを共有する。URL の秘密は作成直後のみ表示する。 */
export function mountShareView(root: HTMLElement, service: HttpSharing, documentId: string, title: string, options: {
  /** 閉じるボタンを押したときに呼ぶ（ダイアログを閉じる）。 */
  onClose?: () => void;
} = {}): { destroy(): void; heading: HTMLElement } {
  const dom = root.ownerDocument;
  const win = dom.defaultView;
  const heading = dom.createElement("h2");
  heading.id = `share-title-${documentId}`;
  // 「の共有」は折り返さない部分として分ける（読み上げの名前と textContent は「「題名」の共有」のまま）。
  const suffix = dom.createElement("span");
  suffix.className = "share-dialog__suffix";
  suffix.textContent = "の共有";
  heading.append(`「${title.trim() || "無題の記事"}」`, suffix);
  heading.tabIndex = -1;
  const info = dom.createElement("p");
  info.textContent = "保存済みの内容を共有します。URL を知る人は誰でも閲覧でき、転送を防げません。停止後も相手が保存したコピーは回収できません。";
  const label = dom.createElement("label");
  label.className = "share-field";
  label.textContent = "共有する内容";
  const mode = dom.createElement("select");
  for (const [value, name] of [["snapshot", "固定版（共有時の内容）"], ["latest", "最新版（保存内容に追随）"]]) {
    const option = dom.createElement("option"); option.value = value; option.textContent = name; mode.append(option);
  }
  label.append(mode);
  const create = dom.createElement("button"); create.type = "button"; create.className = "button--primary"; create.textContent = "共有リンクを作成";
  const refresh = dom.createElement("button"); refresh.type = "button"; refresh.className = "button--secondary"; refresh.textContent = "共有一覧を更新";
  const result = dom.createElement("div");
  result.className = "share-result";
  const status = dom.createElement("p"); status.setAttribute("role", "status");
  const listHeading = dom.createElement("h3"); listHeading.textContent = "この記事の共有リンク";
  const list = dom.createElement("ul"); list.className = "share-list";
  const actions = dom.createElement("div"); actions.className = "share-actions"; actions.append(create, refresh);
  // 見出しの行。閉じるボタンは右上に置き、ダイアログの中をスクロールしても上に残す（Esc のないスマートフォンでもすぐ閉じられる）。
  const head = dom.createElement("div"); head.className = "share-dialog__head"; head.append(heading);
  if (options.onClose) {
    const close = dom.createElement("button"); close.type = "button"; close.className = "icon-button"; close.dataset.shareClose = "";
    close.setAttribute("aria-label", "閉じる"); close.dataset.tip = "閉じる";
    close.append(createIcon(dom, "x"));
    close.addEventListener("click", () => { options.onClose?.(); });
    head.append(close);
  }
  root.replaceChildren(head, info, label, actions, result, status, listHeading, list);
  let disposed = false;
  let pending = false;
  function setPending(value: boolean): void {
    pending = value; create.disabled = value; refresh.disabled = value; mode.disabled = value;
    for (const button of list.querySelectorAll("button")) button.disabled = value;
  }
  async function load(): Promise<boolean> {
    if (pending || disposed) return false;
    setPending(true); status.textContent = "共有一覧を読み込んでいます…";
    try {
      const shares = await service.list(documentId);
      if (disposed) return false;
      list.replaceChildren();
      for (const share of shares) {
        const item = dom.createElement("li");
        const text = dom.createElement("span");
        text.textContent = `${share.mode === "snapshot" ? "固定版" : "最新版"}・${formatTimestamp(share.createdAt)}・${share.revoked ? "停止済み" : "有効"}`;
        item.append(text);
        if (!share.revoked) {
          const button = dom.createElement("button"); button.type = "button"; button.className = "button--danger"; button.textContent = "共有を停止";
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
    if (pending || disposed) return;
    if (!await confirmDialog(dom, { title: "この共有リンクを停止しますか？", message: "停止すると、このリンクでは記事を開けなくなります。相手が保存したコピーは回収できません。", confirmLabel: "共有を停止", danger: true }) || disposed) return;
    setPending(true); status.textContent = "共有を停止しています…";
    try { await service.revoke(id); if (disposed) return; setPending(false); if (await load() && !disposed) status.textContent = "共有を停止しました。"; }
    catch { if (!disposed) { status.textContent = "共有を停止できませんでした。"; setPending(false); } }
  }
  /** 作成した URL を全文表示し、コピーのボタンを付ける。URL は後から再表示できない。 */
  function showCreated(url: string): void {
    const outputLabel = dom.createElement("label"); outputLabel.className = "share-field"; outputLabel.textContent = "共有 URL（この画面で控えてください）";
    // 長い URL を折り返して全文を見せるため、1行の入力欄ではなく読み取り専用の複数行の欄にする。
    const output = dom.createElement("textarea"); output.readOnly = true; output.rows = 3; output.value = url; output.dataset.shareUrl = "";
    output.addEventListener("focus", () => { output.select(); });
    outputLabel.append(output);
    const copy = dom.createElement("button"); copy.type = "button"; copy.className = "button--secondary"; copy.dataset.shareCopy = ""; copy.textContent = "コピー";
    const copyStatus = dom.createElement("p"); copyStatus.setAttribute("role", "status"); copyStatus.dataset.shareCopyStatus = "";
    copy.addEventListener("click", () => { void (async () => {
      try {
        const clipboard = win?.navigator.clipboard;
        if (!clipboard) throw new Error("clipboard unavailable");
        await clipboard.writeText(output.value);
        copyStatus.textContent = "共有 URL をコピーしました。";
      } catch {
        // クリップボードを使えない環境では、欄を選択して手動のコピーを案内する。
        output.focus(); output.select();
        copyStatus.textContent = "コピーできませんでした。選択した URL を手動でコピーしてください。";
      }
    })(); });
    result.replaceChildren(outputLabel, copy, copyStatus);
  }
  create.addEventListener("click", () => { void (async () => {
    if (pending || disposed || !win) return;
    const fromButton = dom.activeElement === create;
    setPending(true); status.textContent = "共有リンクを作成しています…"; result.replaceChildren();
    try {
      const created = await service.create(documentId, mode.value as ShareMode);
      if (disposed) return;
      const url = new URL(win.location.href); url.search = ""; url.hash = `share=${created.token}`;
      showCreated(url.toString());
      setPending(false); const loaded = await load();
      if (disposed) return;
      status.textContent = loaded ? "共有リンクを作成しました。URL は後から再表示できません。" : "共有リンクを作成しましたが、一覧を読み込めませんでした。URL は後から再表示できません。";
      // 作成のボタンは通信中に無効になりフォーカスが失われるので、作った URL の欄へ移す（欄は選択された状態になる）。
      const active = dom.activeElement;
      if (fromButton && (!active || active === dom.body || active === create)) result.querySelector<HTMLElement>("[data-share-url]")?.focus();
    } catch {
      if (disposed) return;
      status.textContent = "共有リンクを作成できませんでした。"; setPending(false);
      if (fromButton && dom.activeElement === dom.body) create.focus();
    }
  })(); });
  refresh.addEventListener("click", () => { void load(); });
  void load();
  return { heading, destroy() { disposed = true; root.replaceChildren(); } };
}

/**
 * 一覧の共有アイコンから開く共有のダイアログ（ネイティブの dialog）。Esc か閉じるボタンで閉じ、
 * 閉じたら開いたボタンへフォーカスを戻す（一覧が描き直されて元のボタンが消えていれば、同じ記事のボタンを探す）。
 */
export function openShareDialog(host: HTMLElement, service: HttpSharing, document: { id: string; title: string }, returnFocus: () => HTMLElement | null): { close(): void } {
  const dom = host.ownerDocument;
  const dialog = dom.createElement("dialog");
  dialog.className = "share-dialog";
  dialog.dataset.shareDialog = "";
  const body = dom.createElement("div");
  dialog.append(body);
  host.append(dialog);
  let finished = false;
  let view: { destroy(): void; heading: HTMLElement } | null = null;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    view?.destroy();
    dialog.remove();
    returnFocus()?.focus();
  };
  view = mountShareView(body, service, document.id, document.title, { onClose: () => { dialog.close(); } });
  dialog.setAttribute("aria-labelledby", view.heading.id);
  // Esc でも閉じるボタンでも close が発生する。後始末とフォーカスの戻しはここに集める。
  dialog.addEventListener("close", finish);
  dialog.showModal();
  return { close(): void { if (dialog.open) dialog.close(); else finish(); } };
}
