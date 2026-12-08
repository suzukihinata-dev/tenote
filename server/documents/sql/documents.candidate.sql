-- 初期版スキーマは 2026-12-08 に本番適用済み。新規環境では認証表の後に適用し、変更はマイグレーションとしてレビューする。
CREATE TABLE tenote_documents (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES tenote_credentials(id_text) ON DELETE CASCADE,
  title text NOT NULL,
  text_body text NOT NULL,
  spans jsonb NOT NULL CHECK (jsonb_typeof(spans) = 'array'),
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  CHECK (length(id) > 0 AND length(owner_id) > 0)
);
CREATE INDEX tenote_documents_deleted_at_idx ON tenote_documents (deleted_at) WHERE deleted_at IS NOT NULL;
