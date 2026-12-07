import type { TenoteDocument } from "../../src/contracts/document.ts";
import { cloneDocument } from "../../src/core/clone-document.ts";

/** 削除時刻はサーバーが決定した Unix 時刻（ミリ秒）。null は削除されていない状態。 */
export interface RecoverableDocument {
  ownerId: string;
  document: TenoteDocument;
  deletedAt: number | null;
}

export const RECOVERY_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * 認証済み主体・所有権の検証と状態変更の原子性は、呼び出し元が保証する。
 * 時刻はサーバー側から注入する。物理削除や共有リンクの状態は扱わない。
 */
export function markDeleted(state: RecoverableDocument, authenticatedUserId: string, serverNow: number): RecoverableDocument | null {
  if (!authenticatedUserId || !state.ownerId || authenticatedUserId !== state.ownerId ||
      state.deletedAt !== null || !Number.isSafeInteger(serverNow) || serverNow < 0) return null;
  return { ownerId: state.ownerId, document: cloneDocument(state.document), deletedAt: serverNow };
}

/** 削除から 30 日ちょうど経過した時点では復旧できない。 */
export function restoreDocument(state: RecoverableDocument, authenticatedUserId: string, serverNow: number): RecoverableDocument | null {
  const deletedAt = state.deletedAt;
  if (!authenticatedUserId || !state.ownerId || authenticatedUserId !== state.ownerId ||
      deletedAt === null || !Number.isSafeInteger(deletedAt) || deletedAt < 0 ||
      !Number.isSafeInteger(serverNow) || serverNow < deletedAt || serverNow - deletedAt >= RECOVERY_PERIOD_MS) return null;
  return { ownerId: state.ownerId, document: cloneDocument(state.document), deletedAt: null };
}
