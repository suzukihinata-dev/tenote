-- 設計候補。未適用。認証・運用・権限設計の確認前に本番へ適用しない。
-- アプリ側の server/auth/credentials.ts と照合し、変更時は互換性を検証する。
CREATE TABLE tenote_credentials (
  id uuid PRIMARY KEY,
  username text COLLATE "C" NOT NULL UNIQUE,
  password_hash text NOT NULL,
  CHECK (char_length(username) BETWEEN 1 AND 128)
);
