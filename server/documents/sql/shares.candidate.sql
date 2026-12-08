-- 初期版スキーマは 2026-12-08 に本番適用済み。新規環境では documents.candidate.sql の後に適用する。
CREATE TABLE tenote_shares (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES tenote_credentials(id_text) ON DELETE CASCADE,
  document_id text NOT NULL REFERENCES tenote_documents(id) ON DELETE CASCADE,
  token_hash text COLLATE "C" NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  mode text NOT NULL CHECK (mode IN ('snapshot', 'latest')),
  snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz,
  CHECK ((mode = 'snapshot' AND snapshot IS NOT NULL AND jsonb_typeof(snapshot) = 'object') OR (mode = 'latest' AND snapshot IS NULL))
);
CREATE INDEX tenote_shares_owner_document_idx ON tenote_shares (owner_id, document_id);
