-- 未適用。共有ストアの試作。期限切れ行の定期削除と信頼できる送信元取得は運用側の責務。
CREATE TABLE tenote_auth_limits (
  bucket_key text COLLATE "C" PRIMARY KEY CHECK (bucket_key ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL CHECK (attempts > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX tenote_auth_limits_expires_idx ON tenote_auth_limits (expires_at);
