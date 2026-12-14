import { confirmDialog } from "../confirm-dialog.ts";
import type { EditorState } from "../../contracts/editor.ts";
import { normalizeTags, validPublicProfile } from "../../core/publication-validation.ts";
import { HttpPublications } from "../../infrastructure/http-publications.ts";
import { createIcon } from "../icons.ts";
import { createToolbarPopup } from "../editor/toolbar-popup.ts";

export interface PublicationControlHooks {
  /** 公開状態が分かったとき、変わったときに呼ぶ（バッジと保存時の案内に使う）。 */
  onPublishedChange?(published: boolean): void;
}

let panelCount = 0;

/**
 * 保存済み版だけを明示操作で公開する。操作は、ツールバーの「公開設定」ボタンから開くパネルに置く。
 * 呼び出し側は toggle をツールバーへ、panel をツールバーの中（位置の基準）へ差し込む。
 */
export function mountPublicationControls(
  service: HttpPublications, initial: EditorState, onChanged: () => void, canOperate: () => boolean,
  hooks: PublicationControlHooks = {}, doc: Document = document,
) {
  const toggle = doc.createElement("button"); toggle.type = "button"; toggle.className = "toolbar-button"; toggle.dataset.publishToggle = "";
  const toggleLabel = doc.createElement("span"); toggleLabel.className = "toolbar-button__label"; toggleLabel.textContent = "公開設定";
  toggle.append(createIcon(doc, "globe"), toggleLabel);
  const panel = doc.createElement("section"); panel.className = "publication-controls toolbar-panel"; panel.id = `publication-panel-${++panelCount}`;
  panel.setAttribute("aria-label", "公開設定");
  const head = doc.createElement("div"); head.className = "toolbar-panel__head";
  const heading = doc.createElement("h3"); heading.textContent = "公開設定";
  const close = doc.createElement("button"); close.type = "button"; close.className = "icon-button"; close.setAttribute("aria-label", "パネルを閉じる"); close.dataset.tip = "閉じる";
  close.append(createIcon(doc, "x"));
  head.append(heading, close);
  const guide = doc.createElement("p"); guide.textContent = "公開すると誰でも記事を読めます。公開中は記事を保存すると公開内容も更新されます。";
  const label = doc.createElement("label"); label.textContent = "タグ（カンマ区切り・最大10個）";
  const tags = doc.createElement("input"); tags.type = "text"; tags.placeholder = "例：日記, 読書"; label.append(tags);
  const nameNotice = doc.createElement("div"); nameNotice.className = "publication-name-notice"; nameNotice.dataset.displayNameNotice = ""; nameNotice.hidden = true;
  const nameText = doc.createElement("p"); nameText.textContent = "表示名が未設定です。記事には『tenote ユーザー』と表示されます。";
  const profileLink = doc.createElement("a"); profileLink.href = "#account"; profileLink.textContent = "プロフィール設定を開く";
  const proceed = doc.createElement("button"); proceed.type = "button"; proceed.className = "button--secondary"; proceed.textContent = "このまま公開する";
  nameNotice.append(nameText, profileLink, proceed);
  const publish = doc.createElement("button"); publish.type = "button"; publish.textContent = "記事を公開"; publish.className = "button--primary";
  const unpublish = doc.createElement("button"); unpublish.type = "button"; unpublish.className = "button--danger"; unpublish.textContent = "公開を取り消す"; unpublish.hidden = true;
  const status = doc.createElement("p"); status.setAttribute("role", "status");
  const actions = doc.createElement("div"); actions.className = "toolbar-panel__actions"; actions.append(publish, unpublish);
  panel.append(head, guide, label, nameNotice, actions, status);
  const popup = createToolbarPopup(toggle, panel, { focusOnOpen: () => tags });
  close.addEventListener("click", () => popup.close(true));
  // リンクで画面を移るとき、開いたままのパネルを残さない。
  profileLink.addEventListener("click", () => { nameNotice.hidden = true; popup.close(); });
  // 表示名を設定して戻ってきたときに古い案内が残らないよう、開くたびに隠す（公開を押せば再確認される）。
  toggle.addEventListener("click", () => { nameNotice.hidden = true; });
  let state = initial, busy = false, alive = true, loaded = false, published = false, wasUnsaved = false;
  const update = (next: EditorState) => {
    state = next;
    const saved = Boolean(state.document?.storageVersion) && !state.isDirty && state.saveStatus !== "saving" && canOperate();
    publish.disabled = busy || !saved || !loaded;
    proceed.disabled = publish.disabled;
    unpublish.disabled = busy || !loaded || !canOperate();
    if (!busy && loaded && !saved) { status.textContent = "公開するには、編集内容を保存してください。"; wasUnsaved = true; }
    else if (!busy && loaded && saved && wasUnsaved) { status.textContent = published ? "公開中です。" : "下書きです（公開していません）。"; wasUnsaved = false; }
  };
  const id = initial.document?.id ?? "";
  const load = async () => {
    if (!state.document?.storageVersion) { loaded = true; update(state); hooks.onPublishedChange?.(false); return; }
    try {
      const value = await service.status(id); if (!alive) return;
      published = value.published; tags.value = value.tags.join(", "); unpublish.hidden = !published;
      publish.textContent = published ? "タグを更新" : "記事を公開";
      loaded = true; status.textContent = published ? "公開中です。" : "下書きです（公開していません）。"; update(state); hooks.onPublishedChange?.(published);
    } catch { if (alive) { const retry = doc.createElement("button"); retry.type = "button"; retry.textContent = "再試行"; retry.addEventListener("click", () => { void load(); }); status.replaceChildren(doc.createTextNode("公開状態を読み込めませんでした。 "), retry); } }
  };
  /** 表示名が未設定のまま初めて公開するときだけ、公開の前に案内する。取得に失敗したときは案内せず、今の流れで続ける。 */
  const displayNameUnset = async (): Promise<boolean> => {
    try { const profile = await service.profile(); return validPublicProfile(profile) && profile.displayName.trim() === ""; }
    catch { return false; }
  };
  const run = async (skipNameCheck: boolean) => {
    if (busy || state.isDirty || state.saveStatus === "saving" || !canOperate() || !state.document?.storageVersion) return;
    const values = tags.value.trim() ? tags.value.split(/[,、]/u) : [];
    const normalized = normalizeTags(values);
    if (!normalized) { status.textContent = "タグは10個以内、各30文字以内で入力してください。"; return; }
    if (!published && !skipNameCheck) {
      busy = true; update(state);
      const unset = await displayNameUnset();
      busy = false; if (!alive) return; update(state);
      if (unset) { nameNotice.hidden = false; proceed.focus(); return; }
    }
    nameNotice.hidden = true;
    const confirmed = await confirmDialog(doc, published
      ? { title: "公開記事のタグを更新しますか？", confirmLabel: "タグを更新" }
      : { title: "記事を公開しますか？", message: "保存済みの記事を公開します。誰でも閲覧できるようになります。", confirmLabel: "公開する" });
    if (!confirmed || !alive) return;
    busy = true; update(state);
    try { await service.publish(id, state.document.storageVersion, normalized); if (!alive) return; published = true; unpublish.hidden = false; publish.textContent = "タグを更新"; tags.value = normalized.join(", "); status.textContent = "公開しました。"; hooks.onPublishedChange?.(true); onChanged(); }
    catch (error) { if (alive) status.textContent = error instanceof Error ? error.message : "公開できませんでした。"; }
    finally { busy = false; if (alive) update(state); }
  };
  // 新規記事は保存後、まだ公開されていないので状態を取得し直す必要はない。
  publish.addEventListener("click", () => { void run(false); });
  proceed.addEventListener("click", () => { void run(true); });
  unpublish.addEventListener("click", () => { void (async () => {
    if (busy || !published || !canOperate()) return;
    if (!await confirmDialog(doc, { title: "この記事の公開を取り消しますか？", message: "フィードから記事が見えなくなります。", confirmLabel: "公開を取り消す", danger: true }) || !alive) return;
    busy = true; update(state);
    try { await service.unpublish(id); if (!alive) return; published = false; unpublish.hidden = true; publish.textContent = "記事を公開"; status.textContent = "公開を取り消しました。"; hooks.onPublishedChange?.(false); onChanged(); }
    catch { if (alive) status.textContent = "公開を取り消せませんでした。"; }
    finally { busy = false; if (alive) update(state); }
  })(); });
  update(state); void load();
  return { toggle, panel, update, close: popup.close, destroy() { alive = false; popup.destroy(); toggle.remove(); panel.remove(); } };
}
