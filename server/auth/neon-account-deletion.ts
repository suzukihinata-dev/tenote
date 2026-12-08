type Row = Record<string, unknown>;
export type AccountDeletionQuery = (sql: string, parameters: string[]) => PromiseLike<Row[]>;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** credentials の削除を入口に、DB の外部キーで全アカウントデータを同時に削除する。 */
export function createPostgresAccountDeletion(query: AccountDeletionQuery) {
  return {
    async delete(userId: string): Promise<boolean> {
      if (typeof userId !== "string" || !uuidPattern.test(userId)) return false;
      const rows = await query("DELETE FROM tenote_credentials WHERE id = $1::uuid RETURNING id::text AS id", [userId]);
      if (rows.length === 0) return false;
      if (rows.length !== 1 || rows[0].id !== userId) throw new Error("アカウント削除結果が不正です");
      return true;
    },
  };
}
