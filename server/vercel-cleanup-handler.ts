import { timingSafeEqual } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { createPostgresCleanup } from "./documents/postgres-cleanup.ts";

function sameSecret(received: string | null, expected: string | undefined): boolean {
  if (!received || !expected || expected.length < 32 || received.length !== `Bearer ${expected}`.length) return false;
  return timingSafeEqual(Buffer.from(received), Buffer.from(`Bearer ${expected}`));
}

/** 文書の30日保持期限、期限切れセッション、試行制限バケットを一括削除する。 */
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET", "Cache-Control": "no-store" } });
    if (process.env.VERCEL !== "1" || process.env.TENOTE_SERVER_ENABLED !== "true" ||
        !sameSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
      return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    try {
      const address = process.env.DATABASE_URL;
      if (!address) throw new Error("未設定");
      const url = new URL(address);
      if (url.protocol !== "postgresql:" || !url.hostname.endsWith(".neon.tech") || url.searchParams.get("sslmode") !== "verify-full") throw new Error("未設定");
      const sql = neon(address);
      const deleted = await createPostgresCleanup((text, parameters) => sql.query(text, parameters)).run();
      return new Response(JSON.stringify({ deleted }), { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    } catch {
      return new Response(JSON.stringify({ error: "現在利用できません" }), { status: 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
  },
};
