import type { Result } from "./document.ts";
export interface DeletedDocument { id: string; title: string; deletedAt: string; expiresAt: string; version: string }
export interface DocumentRecovery {
  listDeleted(): Promise<Result<DeletedDocument[]>>;
  restore(document: DeletedDocument): Promise<Result<void> | { ok: false; error: "conflict" }>;
}
