import { createAuthClient } from "@neon/neon-js/auth";
import type { AuthService } from "../ui/auth/auth-view.ts";

/** 認証先は公開 URL。秘密のデータベース接続文字列はブラウザへ渡さない。 */
export function createNeonAuthService(authUrl: string): AuthService {
  const url = new URL(authUrl);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("認証先 URL が不正です");
  }
  const client = createAuthClient(url.toString());
  return {
    async currentUser() {
      const { data } = await client.getSession();
      return data?.session && data.user?.email ? { email: data.user.email } : null;
    },
    async signIn(email, password) { await client.signIn.email({ email, password }); },
    async signUp(name, email, password) { await client.signUp.email({ name, email, password }); },
    async signOut() { await client.signOut(); },
  };
}
