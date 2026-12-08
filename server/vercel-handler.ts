import { neon } from "@neondatabase/serverless";
import { ipAddress } from "@vercel/functions";
import { isIP } from "node:net";
import { createApiRouter } from "./api-router.ts";

let handler: Promise<(request: Request) => Promise<Response>> | undefined;
async function initialize(): Promise<(request: Request) => Promise<Response>> {
  if (process.env.VERCEL !== "1" || process.env.TENOTE_SERVER_ENABLED !== "true") throw new Error("サービス未設定");
  const address = process.env.DATABASE_URL;
  const origin = process.env.TENOTE_ORIGIN;
  const secret = process.env.TENOTE_RATE_SECRET;
  if (!address || !origin || !secret || !/^[a-f0-9]{64,}$/.test(secret) || secret.length % 2 !== 0) throw new Error("サービス未設定");
  const url = new URL(address);
  if (url.protocol !== "postgresql:" || !url.hostname.endsWith(".neon.tech") || url.searchParams.get("sslmode") !== "verify-full") throw new Error("サービス未設定");
  const sql = neon(address);
  return createApiRouter({
    query: async (text, parameters) => sql.query(text, parameters), origin, secret: Buffer.from(secret, "hex"),
    clientIdentity: async request => { const address = ipAddress(request); return address && isIP(address) ? address : null; },
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  });
}
/** 本番接続は明示設定されるまで閉じた状態にする。 */
export default {
  async fetch(request: Request): Promise<Response> {
    try {
      handler ??= initialize().catch(error => { handler = undefined; throw error; });
      return await (await handler)(request);
    } catch { return new Response(JSON.stringify({ error: "現在利用できません" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
  },
};
