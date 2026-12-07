import type { DocumentRepository, Result, TenoteDocument } from "../contracts/document.ts";

/** 保存時に確認した内容が既に変わっている場合は、上書きせず conflict を返す。 */
export type CheckedSaveResult = Result<TenoteDocument> | { ok: false; error: "conflict" };
export type CheckedDeleteResult = Result<void> | { ok: false; error: "conflict" };

/** 文書管理が必要とする追加機能。既存の DocumentRepository の save 契約は変えない。 */
export interface CheckedDocumentRepository extends DocumentRepository {
  saveIfUnchanged(document: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult>;
  deleteIfUnchanged(expected: TenoteDocument): Promise<CheckedDeleteResult>;
}

/** 文書契約の全項目を比較する。範囲の並びが異なる場合も安全側に倒して不一致とする。 */
export function sameDocument(left: TenoteDocument, right: TenoteDocument): boolean {
  return left.id === right.id && left.title === right.title && left.text === right.text &&
    left.updatedAt === right.updatedAt && left.spans.length === right.spans.length &&
    left.spans.every((span, index) => {
      const other = right.spans[index];
      return span.start === other.start && span.end === other.end && span.kind === other.kind && span.speed === other.speed;
    });
}
