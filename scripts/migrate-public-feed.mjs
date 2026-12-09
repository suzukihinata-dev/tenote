import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

// 接続情報はプロセス内だけで扱い、コマンド出力・ログ・ファイルに書かない。
const [projectId, branchId, mode] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(projectId ?? "") || !/^br-[a-z0-9-]+$/.test(branchId ?? "") || !["--dry-run", "--production"].includes(mode)) {
  throw new Error("使い方: node scripts/migrate-public-feed.mjs PROJECT_ID BRANCH_ID --dry-run|--production");
}
const cli = args => execFileSync("neon", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let client;
try {
  const branch = JSON.parse(cli(["branches", "get", branchId, "--project-id", projectId, "--output", "json"]));
  if (branch.id !== branchId || branch.project_id !== projectId) throw new Error("検証したブランチと一致しません");
  if (mode === "--production") {
    if (!branch.default || !branch.primary || branch.name !== "production") throw new Error("既定の本番ブランチではありません");
  } else if (branch.default || branch.primary || branch.protected || branch.init_source !== "parent-schema" ||
      !branch.name.startsWith("codex-integration-") || !branch.expires_at || Date.parse(branch.expires_at) <= Date.now()) {
    throw new Error("期限付きのスキーマ限定検証ブランチではありません");
  }
  const endpoints = JSON.parse(cli(["postgres", "computes", "list", "--branch", branchId, "--project-id", projectId, "--output", "json"]));
  const eligible = endpoints.filter(item => item.branch_id === branchId && item.type === "read_write" && !item.disabled);
  if (eligible.length !== 1 || typeof eligible[0].host !== "string") throw new Error("接続先を特定できません");
  const connection = cli(["connection-string", branchId, "--project-id", projectId, "--ssl", "verify-full"]);
  const url = new URL(connection);
  if (url.protocol !== "postgresql:" || url.hostname !== eligible[0].host || !url.hostname.endsWith(".neon.tech") || url.hostname.includes("-pooler.") || url.searchParams.get("sslmode") !== "verify-full") throw new Error("直接接続先が一致しません");
  client = new pg.Client({ connectionString: connection }); await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query("SET LOCAL statement_timeout = '30s'");
  const prior = await client.query(`SELECT to_regclass('public.tenote_documents') AS documents,
    to_regclass('public.tenote_credentials') AS credentials,
    to_regclass('public.tenote_public_articles') AS articles,
    to_regclass('public.tenote_public_profiles') AS profiles,
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('tenote_sync_saved_public_article_trigger', 'tenote_hide_deleted_public_article_trigger') AND NOT tgisinternal) AS triggers`);
  const check = prior.rows[0];
  if (!check.documents || !check.credentials || check.articles || check.profiles || check.triggers) throw new Error("既存スキーマが想定と異なります");
  await client.query(await readFile(new URL("../server/publications/sql/public-feed.candidate.sql", import.meta.url), "utf8"));
  if (mode === "--dry-run") {
    const owner = randomUUID(), docId = `feed-check-${randomUUID()}`;
    await client.query("INSERT INTO tenote_credentials (id, username, password_hash) VALUES ($1, $2, 'unused')", [owner, `feed-check-${randomUUID()}`]);
    await client.query("INSERT INTO tenote_documents (id, owner_id, title, text_body, spans, updated_at) VALUES ($1, $2, '公開前', '本文', '[]', clock_timestamp())", [docId, owner]);
    await client.query("INSERT INTO tenote_public_articles (document_id, owner_id, title, text_body, spans, source_version) SELECT id, owner_id, title, text_body, spans, version FROM tenote_documents WHERE id = $1", [docId]);
    await client.query("UPDATE tenote_documents SET title = '更新後', version = version + 1 WHERE id = $1", [docId]);
    const updated = await client.query("SELECT title, is_public FROM tenote_public_articles WHERE document_id = $1", [docId]);
    if (updated.rows[0]?.title !== "更新後" || updated.rows[0]?.is_public !== true) throw new Error("公開更新の検証に失敗しました");
    await client.query("UPDATE tenote_documents SET deleted_at = clock_timestamp(), version = version + 1 WHERE id = $1", [docId]);
    const deleted = await client.query("SELECT is_public FROM tenote_public_articles WHERE document_id = $1", [docId]);
    if (deleted.rows[0]?.is_public !== false) throw new Error("削除時の非公開化に失敗しました");
    await client.query("ROLLBACK");
    console.log("検証ブランチで移行と公開・更新・削除の確認に成功し、変更を取り消しました。");
  } else {
    await client.query("COMMIT");
    console.log("本番ブランチに公開記事・プロフィールのスキーマを適用しました。");
  }
} catch (error) {
  if (client) { try { await client.query("ROLLBACK"); } catch {} }
  // 接続エラーには認証情報が含まれ得るため、生の例外を表示しない。
  console.error("移行または検証に失敗しました。接続・対象ブランチ・既存スキーマを確認してください。");
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
