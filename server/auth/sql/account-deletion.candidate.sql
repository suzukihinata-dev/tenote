-- 既存環境向けマイグレーション。初期スキーマ適用後に一度だけ実行する。
-- credentials の削除を外部キー連鎖にし、同じトランザクションで全文書・共有・セッションを削除する。
BEGIN;
ALTER TABLE tenote_credentials
  ADD COLUMN id_text text GENERATED ALWAYS AS (id::text) STORED;
ALTER TABLE tenote_credentials
  ADD CONSTRAINT tenote_credentials_id_text_unique UNIQUE (id_text);
ALTER TABLE tenote_sessions
  DROP CONSTRAINT tenote_sessions_user_id_fkey;
ALTER TABLE tenote_sessions
  ADD CONSTRAINT tenote_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES tenote_credentials(id) ON DELETE CASCADE;
ALTER TABLE tenote_documents
  ADD CONSTRAINT tenote_documents_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES tenote_credentials(id_text) ON DELETE CASCADE NOT VALID;
ALTER TABLE tenote_shares
  ADD CONSTRAINT tenote_shares_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES tenote_credentials(id_text) ON DELETE CASCADE NOT VALID;
ALTER TABLE tenote_documents VALIDATE CONSTRAINT tenote_documents_owner_id_fkey;
ALTER TABLE tenote_shares VALIDATE CONSTRAINT tenote_shares_owner_id_fkey;
COMMIT;
