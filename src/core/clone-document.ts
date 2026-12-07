import type { TenoteDocument } from "../contracts/document.ts";

/** 契約に定義された文字列・数値と属性の配列を、参照を共有せず複製する。 */
export function cloneDocument(document: TenoteDocument): TenoteDocument {
  return {
    id: document.id,
    title: document.title,
    text: document.text,
    updatedAt: document.updatedAt,
    spans: document.spans.map(({ start, end, kind, speed }) => ({ start, end, kind, speed })),
    ...(document.storageVersion !== undefined ? { storageVersion: document.storageVersion } : {}),
  };
}
