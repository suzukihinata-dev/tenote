-- 未適用の候補スキーマ。期限切れ行は api/cleanup の日次処理が削除し、送信元は実行基盤から取得する。
CREATE TABLE tenote_auth_limits (
  bucket_key text COLLATE "C" PRIMARY KEY CHECK (bucket_key ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL CHECK (attempts > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX tenote_auth_limits_expires_idx ON tenote_auth_limits (expires_at);
