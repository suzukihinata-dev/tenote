import { mountApp } from "../../src/ui/app.ts";
import "../../src/styles/global.css";
import { API_STORAGE_EXPLANATION } from "../../src/ui/storage-explanation.ts";
import { createFakeTransport, emptyFakeApiState, FAKE_API_KEY } from "./fake-http-api.ts";
import { sampleFakeApiState } from "./sample-data.ts";

// 本番（HTTP API 版、focusMode 有効）と同じ設定でアプリを起動する。通信だけを模擬 API に置き換える。
// ?seed=sample で見本データ、?seed=empty で空の状態から始める（まだ状態がない場合だけ）。
// ?user=alice でログイン済みの状態から始める。?focusMode=false で一覧と編集画面を同時に表示する。
const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("アプリの表示先が見つかりません。");
const params = new URLSearchParams(location.search);
const seed = params.get("seed");
if (seed && sessionStorage.getItem(FAKE_API_KEY) === null) {
  const user = params.get("user");
  const state = seed === "sample" ? sampleFakeApiState(user) : { ...emptyFakeApiState(), user };
  sessionStorage.setItem(FAKE_API_KEY, JSON.stringify(state));
}
const focusMode = params.get("focusMode") !== "false";
mountApp(root, { httpTransport: createFakeTransport(), storageExplanation: API_STORAGE_EXPLANATION, ...(focusMode ? {} : { focusMode: false }) });
