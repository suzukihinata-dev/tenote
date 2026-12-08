import { mountApp } from "./ui/app.ts";
import "./styles/global.css";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("アプリの表示先が見つかりません。");
if (import.meta.env.VITE_TENOTE_API_ENABLED === "true") {
  mountApp(root, {
    httpTransport: (path, init) => fetch(path.startsWith("/auth/") ? `/api/auth-${path.slice(6)}` : path, { ...init, credentials: "same-origin", cache: "no-store", referrerPolicy: "no-referrer" }),
    storageExplanation: "文書のタイトル・本文・入力属性は Vercel の API を経由して Neon に送られ、ログイン中のアカウントに保存されます。削除した文書は30日間復元できます。Neon の復元用変更履歴は最大6時間です。Neon の公開文書にはデータバックアップを30日保持するとあります。アカウント削除後にバックアップから消える時期は確認できておらず、運営側の復旧操作で削除前の状態が戻る可能性があります。共有リンクを知る人はログインせずに閲覧できます。テキスト書き出しには本文のみが含まれ、入力の色や属性は復元できません。",
  });
} else mountApp(root);
