import type { EditorState } from "../../contracts/editor.ts";
import { normalizeTags } from "../../core/publication-validation.ts";
import { HttpPublications } from "../../infrastructure/http-publications.ts";

/** 保存済み版だけを明示操作で公開する。 */
export function mountPublicationControls(root: HTMLElement, service: HttpPublications, initial: EditorState, onChanged: () => void, canOperate: () => boolean) {
  const doc = root.ownerDocument;
  const panel = doc.createElement("section"); panel.className = "publication-controls";
  const heading = doc.createElement("h3"); heading.textContent = "記事の公開";
  const guide = doc.createElement("p"); guide.textContent = "公開すると誰でも記事を読めます。公開中は文書を保存すると公開内容も更新されます。";
  const label = doc.createElement("label"); label.textContent = "タグ（カンマ区切り・最大10個）";
  const tags = doc.createElement("input"); tags.type = "text"; tags.placeholder = "例：日記, 読書"; label.append(tags);
  const publish = doc.createElement("button"); publish.type = "button"; publish.textContent = "記事を公開";
  const unpublish = doc.createElement("button"); unpublish.type = "button"; unpublish.textContent = "公開を取り消す"; unpublish.hidden = true;
  const status = doc.createElement("p"); status.setAttribute("role", "status");
  panel.append(heading, guide, label, publish, unpublish, status); root.append(panel);
  let state = initial, busy = false, alive = true, loaded = false, published = false, wasUnsaved = false;
  const update = (next: EditorState) => {
    state = next;
    const saved = Boolean(state.document?.storageVersion) && !state.isDirty && state.saveStatus !== "saving" && canOperate();
    publish.disabled = busy || !saved || !loaded;
    unpublish.disabled = busy || !loaded || !canOperate();
    if (!busy && loaded && !saved) { status.textContent = "公開するには、編集内容を保存してください。"; wasUnsaved = true; }
    else if (!busy && loaded && saved && wasUnsaved) { status.textContent = published ? "公開中です。" : "非公開です。"; wasUnsaved = false; }
  };
  const id = initial.document?.id ?? "";
  const load = async () => {
    if (!state.document?.storageVersion) { loaded = true; update(state); return; }
    try {
      const value = await service.status(id); if (!alive) return;
      published = value.published; tags.value = value.tags.join(", "); unpublish.hidden = !published;
      publish.textContent = published ? "タグを更新" : "記事を公開";
      loaded = true; status.textContent = published ? "公開中です。" : "非公開です。"; update(state);
    } catch { if (alive) { const retry = doc.createElement("button"); retry.type = "button"; retry.textContent = "再試行"; retry.addEventListener("click", () => { void load(); }); status.replaceChildren(doc.createTextNode("公開状態を読み込めませんでした。 "), retry); } }
  };
  // 新規文書は保存後、まだ公開されていないので状態を取得し直す必要はない。
  publish.addEventListener("click", () => { void (async () => {
    if (busy || state.isDirty || state.saveStatus === "saving" || !canOperate() || !state.document?.storageVersion) return;
    const values = tags.value.trim() ? tags.value.split(/[,、]/u) : [];
    const normalized = normalizeTags(values);
    if (!normalized) { status.textContent = "タグは10個以内、各30文字以内で入力してください。"; return; }
    if (!doc.defaultView?.confirm(published ? "公開記事のタグを更新しますか？" : "保存済みの記事を公開します。誰でも閲覧できるようになります。公開しますか？")) return;
    busy = true; update(state);
    try { await service.publish(id, state.document.storageVersion, normalized); if (!alive) return; published = true; unpublish.hidden = false; publish.textContent = "タグを更新"; tags.value = normalized.join(", "); status.textContent = "公開しました。"; onChanged(); }
    catch (error) { if (alive) status.textContent = error instanceof Error ? error.message : "公開できませんでした。"; }
    finally { busy = false; if (alive) update(state); }
  })(); });
  unpublish.addEventListener("click", () => { void (async () => {
    if (busy || !published || !canOperate() || !doc.defaultView?.confirm("この記事の公開を取り消しますか？")) return;
    busy = true; update(state);
    try { await service.unpublish(id); if (!alive) return; published = false; unpublish.hidden = true; publish.textContent = "記事を公開"; status.textContent = "公開を取り消しました。"; onChanged(); }
    catch { if (alive) status.textContent = "公開を取り消せませんでした。"; }
    finally { busy = false; if (alive) update(state); }
  })(); });
  update(state); void load();
  return { update, destroy() { alive = false; panel.remove(); } };
}
