/**
 * ツールバーのボタンから開閉するパネルやメニュー。
 * ボタンに aria-expanded と aria-controls を付け、Esc・外側の操作・Tab で外へ出たときに閉じる。
 * Esc で閉じたときは、開いたボタンへフォーカスを戻す。
 */
export function createToolbarPopup(button: HTMLElement, popup: HTMLElement, options: { focusOnOpen?: () => HTMLElement | null } = {}): {
  isOpen(): boolean;
  open(): void;
  close(focusButton?: boolean): void;
  destroy(): void;
} {
  const doc = button.ownerDocument;
  let open = false;
  popup.hidden = true;
  button.setAttribute("aria-expanded", "false");
  if (popup.id) button.setAttribute("aria-controls", popup.id);
  const set = (next: boolean, focusButton = false): void => {
    open = next;
    popup.hidden = !next;
    button.setAttribute("aria-expanded", String(next));
    if (next) options.focusOnOpen?.()?.focus();
    else if (focusButton) button.focus();
    // Esc で閉じて戻したフォーカスでは、ツールチップを出さない（次にフォーカスが外れるまで）。
    if (!next && focusButton) { button.setAttribute("data-tip-dismissed", ""); button.addEventListener("blur", () => button.removeAttribute("data-tip-dismissed"), { once: true }); }
  };
  // パネルの操作から開いた確認ダイアログへの移動・ダイアログの中の操作では閉じない（確認を終えたらパネルに戻れるように）。
  const inConfirm = (node: Node | null): boolean => node instanceof Element && node.closest("[data-confirm-dialog]") !== null;
  const contains = (node: Node | null): boolean => node !== null && (button.contains(node) || popup.contains(node));
  const onToggle = (): void => set(!open);
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); set(false, true); }
  };
  const onFocusOut = (event: FocusEvent): void => {
    // Tab で外へ出たら閉じる（relatedTarget が null のときはウィンドウや確認ダイアログの切り替えなので閉じない）。
    const next = event.relatedTarget as Node | null;
    if (open && next && !contains(next) && !inConfirm(next)) set(false);
  };
  const onDocumentClick = (event: MouseEvent): void => {
    if (!open || contains(event.target as Node) || inConfirm(event.target as Node)) return;
    // 外側を押したら閉じる。ほかの入力欄を押して移ったフォーカスは奪わない。
    const active = doc.activeElement;
    set(false, !active || active === doc.body || contains(active));
  };
  button.addEventListener("click", onToggle);
  button.addEventListener("keydown", onKeydown);
  popup.addEventListener("keydown", onKeydown);
  button.addEventListener("focusout", onFocusOut);
  popup.addEventListener("focusout", onFocusOut);
  doc.addEventListener("click", onDocumentClick);
  return {
    isOpen: () => open,
    open: () => set(true),
    close: (focusButton = false) => set(false, focusButton),
    destroy(): void { doc.removeEventListener("click", onDocumentClick); },
  };
}
