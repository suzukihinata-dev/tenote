import { validPublicProfile } from "../../core/publication-validation.ts";
import { HttpPublications } from "../../infrastructure/http-publications.ts";

export function mountProfile(root: HTMLElement, service: HttpPublications) {
  const doc = root.ownerDocument;
  const section = doc.createElement("section"); section.className = "profile-settings";
  const heading = doc.createElement("h3"); heading.textContent = "プロフィール設定";
  const notice = doc.createElement("p"); notice.textContent = "表示名と自己紹介は公開プロフィールとして扱います。";
  const form = doc.createElement("form");
  const nameLabel = doc.createElement("label"); nameLabel.textContent = "表示名";
  const name = doc.createElement("input"); // 検証の上限（50文字）と同じにする。
  name.maxLength = 50; name.setAttribute("autocomplete", "nickname"); nameLabel.append(name);
  const bioLabel = doc.createElement("label"); bioLabel.textContent = "自己紹介";
  const bio = doc.createElement("textarea"); bio.rows = 4; bioLabel.append(bio);
  const submit = doc.createElement("button"); submit.type = "submit"; submit.className = "button--primary"; submit.textContent = "プロフィールを保存";
  const status = doc.createElement("p"); status.setAttribute("role", "status");
  form.append(nameLabel, bioLabel, submit); section.append(heading, notice, form, status); root.replaceChildren(section);
  let alive = true; let busy = true;
  function pending(value: boolean) { busy = value; name.disabled = value; bio.disabled = value; submit.disabled = value; }
  const load = () => {
    pending(true); status.textContent = "プロフィールを読み込んでいます…";
    void service.profile().then(profile => { if (!alive) return; if (!validPublicProfile(profile)) throw new Error("invalid"); name.value = profile.displayName; bio.value = profile.bio; status.textContent = ""; pending(false); })
      .catch(() => { if (!alive) return; const retry = doc.createElement("button"); retry.type = "button"; retry.className = "button--secondary"; retry.textContent = "再試行"; retry.addEventListener("click", load); status.replaceChildren(doc.createTextNode("プロフィールを読み込めませんでした。 "), retry); });
  };
  load();
  form.addEventListener("submit", event => {
    event.preventDefault(); if (busy) return;
    const profile = { displayName: name.value, bio: bio.value };
    if (!validPublicProfile(profile)) { status.textContent = "表示名は50文字以内、自己紹介は500文字以内で入力してください。"; return; }
    const fromForm = form.contains(doc.activeElement);
    pending(true); status.textContent = "保存しています…";
    void service.setProfile(profile).then(() => { if (alive) status.textContent = "保存しました。"; })
      .catch(() => { if (alive) status.textContent = "保存できませんでした。再試行してください。"; })
      .finally(() => {
        if (!alive) return;
        pending(false);
        // 通信中に入力欄とボタンを無効にするとフォーカスが失われるので、保存のボタンへ戻す。
        if (fromForm && (!doc.activeElement || doc.activeElement === doc.body)) submit.focus();
      });
  });
  // 保存の結果の文は、入力を変えたときやプロフィール設定の外へ移ったときに消す（ほかの操作の後に古い「保存しました。」を残さない）。
  const clearResult = (): void => { if (status.textContent === "保存しました。") status.textContent = ""; };
  form.addEventListener("input", clearResult);
  section.addEventListener("focusout", event => {
    const next = event.relatedTarget as Node | null;
    if (next && !section.contains(next)) clearResult();
  });
  return { destroy() { alive = false; root.replaceChildren(); } };
}
