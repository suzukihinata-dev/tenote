import type { TenoteDocument } from "../../contracts/document.ts";

/** 現在の本文を UTF-8 のプレーンテキストとして保存するボタン。 */
export function createTextExportButton(initial: TenoteDocument | null): {
  element: HTMLButtonElement;
  update(documentData: TenoteDocument | null): void;
  destroy(): void;
} {
  let current = initial;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "テキストを書き出す";
  // 「…」のメニューへ移すときの目印。
  button.dataset.textExport = "";

  function update(documentData: TenoteDocument | null): void {
    current = documentData;
    button.disabled = documentData === null;
  }

  function onClick(): void {
    if (!current) return;
    const title = current.title.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, "_").trim().replace(/[. ]+$/g, "");
    const filename = title ? (/\.txt$/i.test(title) ? title : `${title}.txt`) : "無題.txt";
    const url = URL.createObjectURL(new Blob([current.text], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    try { anchor.click(); }
    finally {
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  button.addEventListener("click", onClick);
  update(initial);
  return { element: button, update, destroy(): void { button.removeEventListener("click", onClick); button.remove(); } };
}
