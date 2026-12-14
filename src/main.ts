import { mountApp } from "./ui/app.ts";
import "./styles/global.css";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("アプリの表示先が見つかりません。");
if (import.meta.env.VITE_TENOTE_API_ENABLED === "true") {
  mountApp(root, {
    httpTransport: (path, init) => fetch(path.startsWith("/auth/") ? `/api/auth-${path.slice(6)}` : path, { ...init, credentials: "same-origin", cache: "no-store", referrerPolicy: "no-referrer" }),
  });
} else mountApp(root);
