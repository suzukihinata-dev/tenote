import { strictEqual } from "node:assert/strict";

/** アプリ内の確認ダイアログ（ブラウザー標準の confirm ではなく、ネイティブの dialog）。 */
export const confirmDialogOf = (page) => page.locator("dialog[data-confirm-dialog]");

/**
 * 確認ダイアログが開くのを待ち、見出し・説明を確かめてから、確認（"ok"）かキャンセル（"cancel"）のボタンを押す。
 * 閉じるまで待つので、押した後の状態を続けて確かめられる。
 */
export async function answerConfirm(page, answer, expected = {}) {
  const dialog = confirmDialogOf(page);
  await dialog.waitFor();
  // 続けて次の確認が開くことがあるので、閉じるのを待つ対象はこのダイアログの要素そのものにする。
  const element = await dialog.elementHandle();
  if (expected.title !== undefined) strictEqual(await dialog.getByRole("heading").textContent(), expected.title);
  if (expected.message !== undefined) strictEqual(await dialog.locator("p").textContent(), expected.message);
  if (expected.confirmLabel !== undefined) strictEqual(await dialog.locator("[data-confirm-ok]").textContent(), expected.confirmLabel);
  if (expected.danger !== undefined) strictEqual(await dialog.locator("[data-confirm-ok]").evaluate(button => button.classList.contains("button--danger")), expected.danger);
  await dialog.locator(answer === "ok" ? "[data-confirm-ok]" : "[data-confirm-cancel]").click();
  await page.waitForFunction(node => !node.isConnected, element);
}

/** 画面ごとの確認ダイアログの文言。 */
export const DISCARD = { title: "変更を破棄しますか？", message: "保存されていない変更があります。破棄すると元に戻せません。", confirmLabel: "破棄する", danger: true };
export const SIGN_OUT = { title: "ログアウトしますか？", message: "保存していない変更や保存中の内容は失われることがあります。", confirmLabel: "ログアウト", danger: true };
export const DELETE_ACCOUNT = { title: "アカウントを削除しますか？", confirmLabel: "アカウントと保存データを削除", danger: true };
export const PUBLISH = { title: "記事を公開しますか？", message: "保存済みの記事を公開します。誰でも閲覧できるようになります。", confirmLabel: "公開する", danger: false };
export const UNPUBLISH = { title: "この記事の公開を取り消しますか？", confirmLabel: "公開を取り消す", danger: true };
export const UPDATE_TAGS = { title: "公開記事のタグを更新しますか？", confirmLabel: "タグを更新", danger: false };
