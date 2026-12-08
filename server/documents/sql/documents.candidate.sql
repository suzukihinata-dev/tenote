-- レビュー用候補。未適用。認証との所有者紐付け、権限、共有、運用を確認するまで実 DB に適用しない。
CREATE TABLE tenote_documents (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  title text NOT NULL,
  text_body text NOT NULL,
  spans jsonb NOT NULL CHECK (jsonb_typeof(spans) = 'array'),
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  CHECK (length(id) > 0 AND length(owner_id) > 0)
);
CREATE INDEX tenote_documents_deleted_at_idx ON tenote_documents (deleted_at) WHERE deleted_at IS NOT NULL;
