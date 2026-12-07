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
      const { data, error } = await client.getSession();
      if (error) throw new Error("認証状態の取得に失敗しました");
      return data?.session && data.user?.email ? { email: data.user.email } : null;
    },
    async signIn(email, password) {
      const { error } = await client.signIn.email({ email, password });
      if (error) throw new Error("ログインに失敗しました");
    },
    async signUp(name, email, password) {
      const { error } = await client.signUp.email({ name, email, password });
      if (error) throw new Error("アカウントの作成に失敗しました");
    },
    async signOut() {
      const { error } = await client.signOut();
      if (error) throw new Error("ログアウトに失敗しました");
    },
  };
}
