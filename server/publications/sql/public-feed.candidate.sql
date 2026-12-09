-- 新規テーブルのみ。適用前に分離 DB で検証し、本番には一度だけ適用する。
CREATE TABLE IF NOT EXISTS tenote_public_profiles (
  owner_id text PRIMARY KEY REFERENCES tenote_credentials(id_text) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  CHECK (char_length(display_name) <= 50 AND char_length(bio) <= 500)
);
CREATE TABLE IF NOT EXISTS tenote_public_articles (
  document_id text PRIMARY KEY REFERENCES tenote_documents(id) ON DELETE CASCADE,
  owner_id text NOT NULL REFERENCES tenote_credentials(id_text) ON DELETE CASCADE,
  title text NOT NULL,
  text_body text NOT NULL,
  spans jsonb NOT NULL CHECK (jsonb_typeof(spans) = 'array'),
  tags text[] NOT NULL DEFAULT '{}',
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  source_version bigint NOT NULL CHECK (source_version >= 0),
  is_public boolean NOT NULL DEFAULT true,
  CHECK (cardinality(tags) <= 10)
);
CREATE INDEX IF NOT EXISTS tenote_public_articles_feed_idx ON tenote_public_articles (published_at DESC, document_id DESC) WHERE is_public;
CREATE INDEX IF NOT EXISTS tenote_public_articles_tags_idx ON tenote_public_articles USING GIN (tags);
-- 公開中の記事は保存に成功した同じトランザクションで公開内容も更新する。
CREATE OR REPLACE FUNCTION tenote_sync_saved_public_article() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NULL AND OLD.deleted_at IS NULL THEN
    UPDATE tenote_public_articles SET title = NEW.title, text_body = NEW.text_body,
      spans = NEW.spans, source_version = NEW.version, published_at = clock_timestamp()
    WHERE document_id = NEW.id AND owner_id = NEW.owner_id AND is_public;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS tenote_sync_saved_public_article_trigger ON tenote_documents;
CREATE TRIGGER tenote_sync_saved_public_article_trigger AFTER UPDATE OF title, text_body, spans ON tenote_documents
FOR EACH ROW EXECUTE FUNCTION tenote_sync_saved_public_article();
-- 文書を削除した場合、復元後に本人の操作なく再公開されない。
CREATE OR REPLACE FUNCTION tenote_hide_deleted_public_article() RETURNS trigger AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    UPDATE tenote_public_articles SET is_public = false WHERE document_id = NEW.id AND owner_id = NEW.owner_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS tenote_hide_deleted_public_article_trigger ON tenote_documents;
CREATE TRIGGER tenote_hide_deleted_public_article_trigger AFTER UPDATE OF deleted_at ON tenote_documents
FOR EACH ROW EXECUTE FUNCTION tenote_hide_deleted_public_article();
