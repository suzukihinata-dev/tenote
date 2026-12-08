import { mountApp } from "./ui/app.ts";
import "./styles/global.css";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("アプリの表示先が見つかりません。");
if (import.meta.env.VITE_TENOTE_API_ENABLED === "true") {
  mountApp(root, {
    experimentalHttpTransport: (path, init) => fetch(path.startsWith("/auth/") ? `/api/auth-${path.slice(6)}` : path, { ...init, credentials: "same-origin", cache: "no-store", referrerPolicy: "no-referrer" }),
    storageExplanation: "保存した文書はサーバーに送信され、アカウントに紐づいて保存されます。テキスト書き出しでは本文のみを保存し、入力の色や属性は復元できません。",
  });
} else mountApp(root);
