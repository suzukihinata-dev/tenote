import { execFileSync, spawnSync } from "node:child_process";

// 専用ブランチの確認に失敗した場合は接続文字列を取得しない。
const [projectId, branchId] = process.argv.slice(2);
if (!/^br-[a-z0-9-]+$/.test(branchId ?? "") || !/^[a-z0-9-]+$/.test(projectId ?? "")) throw new Error("使い方: node scripts/test-neon-branch.mjs PROJECT_ID BRANCH_ID");
const cli = (args) => execFileSync("neon", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
try {
  const branch = JSON.parse(cli(["branches", "get", branchId, "--project-id", projectId, "--output", "json"]));
  if (branch.id !== branchId || branch.project_id !== projectId || branch.default || branch.primary || branch.protected ||
      branch.init_source !== "parent-schema" || !branch.name.startsWith("codex-integration-") ||
      !branch.expires_at || Date.parse(branch.expires_at) <= Date.now()) throw new Error("検証用ブランチの条件を満たしません");
  const endpoints = JSON.parse(cli(["postgres", "computes", "list", "--branch", branchId, "--project-id", projectId, "--output", "json"]));
  const eligible = endpoints.filter(item => item.branch_id === branchId && item.type === "read_write" && !item.disabled);
  if (eligible.length !== 1 || typeof eligible[0].host !== "string") throw new Error("検証用接続先を特定できません");
  const host = eligible[0].host;
  const connection = cli(["connection-string", branchId, "--project-id", projectId, "--ssl", "verify-full"]);
  if (new URL(connection).hostname !== host) throw new Error("接続先が検証用ブランチと一致しません");
  const result = spawnSync("npm", ["run", "test:postgres"], { stdio: "inherit", env: { ...process.env, TENOTE_TEST_DATABASE_URL: connection, TENOTE_TEST_ISOLATED_NEON_HOST: host } });
  if (result.error || result.status !== 0) process.exitCode = result.status || 1;
} catch {
  // CLI エラーの本文に接続情報が含まれる可能性があるため表示しない。
  console.error("検証用 Neon ブランチを確認または接続できませんでした。");
  process.exitCode = 1;
}
