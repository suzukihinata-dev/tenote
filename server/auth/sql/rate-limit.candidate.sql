-- 初期版スキーマは 2026-12-08 に本番適用済み。期限切れ行は api/cleanup の日次処理が削除するが、Cron 初回実行と本番送信元判定は未確認。
CREATE TABLE tenote_auth_limits (
  bucket_key text COLLATE "C" PRIMARY KEY CHECK (bucket_key ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL CHECK (attempts > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX tenote_auth_limits_expires_idx ON tenote_auth_limits (expires_at);
