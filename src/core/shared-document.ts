import type { TenoteDocument, TextSpan } from "../contracts/document.ts";

export type ShareMode = "snapshot" | "latest";
export interface SharedDocument { title: string; text: string; spans: TextSpan[] }
/** 保存済み文書の最新状態。削除中や存在確認ができない文書は公開しない。 */
export interface SharedDocumentState {
  ownerId: string;
  document: TenoteDocument;
  deletedAt: number | null;
}

/** 永続化する場合はトークン自体ではなくハッシュのみを保存する。 */
export interface ShareRecord {
  ownerId: string;
  documentId: string;
  tokenHash: string;
  mode: ShareMode;
  revoked: boolean;
  snapshot: SharedDocument | null;
}

function publicContent(document: TenoteDocument): SharedDocument {
  return { title: document.title, text: document.text, spans: document.spans.map((span) => ({ ...span })) };
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));
}

/**
 * サーバー側で本人確認と対象文書の所有確認を済ませた呼び出し専用。
 * 保存、アクセス制御、同時実行の制御はこの部品の範囲外。
 */
export async function createShare(ownerId: string, document: TenoteDocument, mode: ShareMode): Promise<{ token: string; record: ShareRecord }> {
  if (!ownerId || !document.id || (mode !== "snapshot" && mode !== "latest")) throw new Error("共有の指定が不正です");
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  return { token, record: {
    ownerId, documentId: document.id, tokenHash: await hashToken(token), mode, revoked: false,
    snapshot: mode === "snapshot" ? publicContent(document) : null,
  } };
}

/** 認証済みの主体を受け取り、所有者以外は共有状態を変更できない。 */
export function revokeShare(record: ShareRecord, authenticatedOwnerId: string): ShareRecord | null {
  if (!authenticatedOwnerId || authenticatedOwnerId !== record.ownerId) return null;
  return { ...record, revoked: true, snapshot: record.snapshot ? {
    ...record.snapshot, spans: record.snapshot.spans.map((span) => ({ ...span })),
  } : null };
}

/**
 * 無効・不一致・存在しない場合は同じ null を返す。
 * 固定版も元文書が存在し削除されていないことを確認する。
 * 状態取得エラーは公開内容を返さず呼び出し側へ伝播する。
 * 公開 API では共有設定と文書状態を一貫した状態で読み、停止・削除との競合を制御する必要がある。
 */
export async function resolveShare(record: ShareRecord, token: string, getDocumentState: (id: string) => Promise<SharedDocumentState | null>): Promise<SharedDocument | null> {
  if (record.revoked !== false || !/^[0-9a-f]{64}$/.test(token) || await hashToken(token) !== record.tokenHash) return null;
  const state = await getDocumentState(record.documentId);
  if (!state || state.deletedAt !== null || state.ownerId !== record.ownerId || state.document?.id !== record.documentId) return null;
  if (record.mode === "snapshot") return record.snapshot ? {
    ...record.snapshot, spans: record.snapshot.spans.map((span) => ({ ...span })),
  } : null;
  if (record.mode !== "latest") return null;
  return publicContent(state.document);
}
