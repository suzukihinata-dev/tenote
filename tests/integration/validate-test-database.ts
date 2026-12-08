/** 意図したテスト用 DB 以外にスキーマを作らない。Neon 用の値は専用ブランチを確認した実行側が明示する。 */
export function validateTestDatabase(address: string): void {
  const target = new URL(address);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) && target.pathname === "/tenote_test";
  const expectedHost = process.env.TENOTE_TEST_ISOLATED_NEON_HOST;
  const isolatedNeon = typeof expectedHost === "string" && /^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(expectedHost) &&
    target.hostname === expectedHost && target.pathname.length > 1 && !target.hostname.includes("-pooler.");
  if (target.protocol !== "postgresql:" || (!local && !isolatedNeon)) throw new Error("ローカルのテスト DB または明示された隔離 Neon ブランチが必要です");
}
