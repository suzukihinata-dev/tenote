import { createNeonAuthService } from "../infrastructure/neon-auth.ts";
import { mountAuthView } from "./auth/auth-view.ts";

/** 認証画面。文書の編集とサーバー保存は未接続。 */
export function mountApp(root: HTMLElement): void {
  root.innerHTML = `
    <main class="shell">
      <h1>tenote</h1>
      <p>執筆過程を振り返るためのアプリ</p>
      <section aria-labelledby="status-title">
        <h2 id="status-title">アカウント</h2>
        <div data-auth></div>
      </section>
    </main>`;
  const area = root.querySelector<HTMLElement>("[data-auth]")!;
  const authUrl = import.meta.env.VITE_NEON_AUTH_URL;
  if (!authUrl) {
    area.textContent = "認証サービスが設定されていません。";
    return;
  }
  try { mountAuthView(area, createNeonAuthService(authUrl)); }
  catch { area.textContent = "認証サービスの設定が正しくありません。"; }
}
