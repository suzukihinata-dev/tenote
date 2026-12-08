-- 初期版スキーマは 2026-12-08 に本番適用済み。新規環境では依存順に適用し、変更はマイグレーションとしてレビューする。
-- アプリ側の server/auth/credentials.ts と照合し、変更時は互換性を検証する。
CREATE TABLE tenote_credentials (
  id uuid PRIMARY KEY,
  id_text text GENERATED ALWAYS AS (id::text) STORED UNIQUE,
  username text COLLATE "C" NOT NULL UNIQUE,
  password_hash text NOT NULL,
  CHECK (char_length(username) BETWEEN 1 AND 128)
);
