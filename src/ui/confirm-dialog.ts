/** アプリ内の確認ダイアログの設定。 */
export interface ConfirmDialogOptions {
  /** ダイアログの見出し（読み上げの名前になる）。 */
  title: string;
  /** 補足の説明。 */
  message?: string;
  /** 確認のボタンの文字。 */
  confirmLabel: string;
  cancelLabel?: string;
  /** 元に戻せない操作のとき true。確認のボタンを危険の見た目にし、最初のフォーカスをキャンセルに置く。 */
  danger?: boolean;
  /** 閉じたときにフォーカスを戻す先。指定がなければ開く前にフォーカスのあった要素。 */
  returnFocus?: () => HTMLElement | null;
}

let dialogCount = 0;

/** 開いている確認ダイアログをすべてキャンセル扱いで閉じる（画面が切り替わったとき用）。 */
export function dismissConfirmDialogs(dom: Document): void {
  for (const dialog of dom.querySelectorAll<HTMLDialogElement>("dialog[data-confirm-dialog]")) dialog.close();
}

/**
 * ブラウザー標準の confirm() の代わりに出す確認ダイアログ（ネイティブの dialog・showModal）。
 * 確認なら true、キャンセル・Esc なら false を返し、閉じたら元のボタンへフォーカスを戻す。
 */
export function confirmDialog(dom: Document, options: ConfirmDialogOptions): Promise<boolean> {
  const opener = dom.activeElement instanceof HTMLElement ? dom.activeElement : null;
  const dialog = dom.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.dataset.confirmDialog = "";
  const id = `confirm-dialog-${++dialogCount}`;
  const heading = dom.createElement("h2"); heading.id = `${id}-title`; heading.textContent = options.title;
  dialog.setAttribute("aria-labelledby", heading.id);
  dialog.append(heading);
  if (options.message) {
    const message = dom.createElement("p"); message.id = `${id}-message`; message.textContent = options.message;
    dialog.setAttribute("aria-describedby", message.id);
    dialog.append(message);
  }
  const cancel = dom.createElement("button"); cancel.type = "button"; cancel.className = "button--secondary"; cancel.dataset.confirmCancel = ""; cancel.textContent = options.cancelLabel ?? "キャンセル";
  const confirm = dom.createElement("button"); confirm.type = "button"; confirm.className = options.danger ? "button--danger" : "button--primary"; confirm.dataset.confirmOk = ""; confirm.textContent = options.confirmLabel;
  const footer = dom.createElement("div"); footer.className = "confirm-footer"; footer.append(cancel, confirm);
  dialog.append(footer);
  return new Promise<boolean>(resolve => {
    let result = false;
    cancel.addEventListener("click", () => { dialog.close(); });
    confirm.addEventListener("click", () => { result = true; dialog.close(); });
    // Esc も close を発生させる（result は false のまま）。後始末とフォーカスの戻しはここに集める。
    dialog.addEventListener("close", () => {
      dialog.remove();
      const target = options.returnFocus?.() ?? opener;
      if (target?.isConnected) target.focus();
      resolve(result);
    });
    dom.body.append(dialog);
    dialog.showModal();
    // 元に戻せない操作では、うっかり Enter で進まないようキャンセルから始める。
    (options.danger ? cancel : confirm).focus();
  });
}
