-- 設計候補。未適用。認証・運用・権限設計の確認前に本番へ適用しない。
-- 先に credentials.candidate.sql の tenote_credentials が必要。
CREATE TABLE tenote_sessions (
  token_hash text COLLATE "C" PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES tenote_credentials(id),
  expires_at_ms bigint NOT NULL CHECK (expires_at_ms >= 0)
);
CREATE INDEX tenote_sessions_expires_at_idx ON tenote_sessions (expires_at_ms);
