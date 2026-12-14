import type { TextSpan } from "../../src/contracts/document.ts";
import { composeDocument, emptyFakeApiState, type FakeApiState } from "./fake-http-api.ts";

type Part = readonly [string, TextSpan["kind"] | null, TextSpan["speed"]?];

/** 共有リンクの見本。本番と同じ 43 文字の形式。 */
export const SAMPLE_SHARE_TOKEN = `sampleshare${"A".repeat(32)}`;
export const SAMPLE_PASSWORD = "password";

const walk: Part[] = [
  ["# ", "typed", "fast"], ["朝の散歩", "ime", "fast"], ["\n\n", "typed", "unknown"],
  ["今朝は", "ime", "medium"], ["**", "typed", "fast"], ["少し早く", "ime", "slow"], ["**", "typed", "fast"], ["起きて、川沿いを歩いた。", "ime", "fast"], ["\n", "typed", "unknown"],
  ["空気が冷たくて、", "ime", "medium"], ["指先がかじかむ。", "ime", "slow"], ["\n\n", "typed", "unknown"],
  ["- ", "typed", "fast"], ["川沿いの道", "ime", "fast"], ["\n- ", "typed", "medium"], ["パン屋の角", "ime", "medium"], ["\n- ", "typed", "medium"], ["小さな公園", "ime", "slow"], ["\n\n", "typed", "unknown"],
  ["> 「急がば回れ」という言葉を思い出した。", "pasted", "unknown"], ["\n\n", "typed", "unknown"],
  ["帰ってから", null], ["温かいお茶を飲んだ。", "ime", "fast"], ["🍵", "typed", "unknown"],
];

const reading: Part[] = [
  ["## 海辺の町を読んで", "ime", "medium"], ["\n\n", "typed", "unknown"],
  ["読み終えたあと、しばらく", "ime", "fast"], ["*", "typed", "fast"], ["波の音", "ime", "slow"], ["*", "typed", "fast"], ["が頭に残っていた。", "ime", "medium"], ["\n\n", "typed", "unknown"],
  ["印象に残った一文：", "ime", "fast"], ["\n\n", "typed", "unknown"],
  ["> 町は海を忘れない。人が忘れても。", "pasted", "unknown"], ["\n\n", "typed", "unknown"],
  ["1. ", "typed", "fast"], ["登場人物が少ない", "ime", "medium"], ["\n2. ", "typed", "fast"], ["章が短い", "ime", "fast"], ["\n\n", "typed", "unknown"],
  ["感想は `notes.txt` にもまとめた。", "typed", "medium"],
];

const firstPost: Part[] = [
  ["はじめまして。", "ime", "fast"], ["今日から tenote で", "ime", "medium"], ["日記を書いてみます。", "ime", "slow"], ["\n\n", "typed", "unknown"],
  ["キーボードで書いた文字は速さで色が変わり、", "ime", "fast"], ["貼り付けた文字は目立つようになっています。", "pasted", "unknown"],
];

const longTitle: Part[] = [["長いタイトルの記事でも、カードと一覧の表示が崩れないことを確かめるための見本です。", "ime", "medium"]];
const draft: Part[] = [["タイトル未定の下書き。", "ime", "fast"], ["書きかけのメモを残しておく。", "ime", "medium"]];
const plan: Part[] = [["- 土曜：図書館\n- 日曜：買い物", "typed", "medium"]];
const old: Part[] = [["もう使わないメモ。", "ime", "fast"]];

/**
 * 画面確認とブラウザテストに使う見本データ。alice が公開記事・下書き・削除済み記事・共有リンクを持ち、
 * bob は表示名を設定しないまま記事を1件公開している。パスワードはどちらも SAMPLE_PASSWORD。
 */
export function sampleFakeApiState(user: string | null = null): FakeApiState {
  const state = emptyFakeApiState();
  state.user = user;
  state.users = { alice: SAMPLE_PASSWORD, bob: SAMPLE_PASSWORD };
  state.profiles = { alice: { displayName: "あさの みどり", bio: "朝の散歩と読書が好きです。" } };
  const add = (owner: string, id: string, title: string, parts: Part[], updatedAt: string, version: string, extra: { tags?: string[]; publishedAt?: string; deletedAt?: string } = {}) => {
    const { text, spans } = composeDocument(parts);
    state.documents[id] = { owner, document: { id, title, text, spans, updatedAt }, version, deleted: Boolean(extra.deletedAt), deletedAt: extra.deletedAt ?? null };
    if (extra.publishedAt) state.articles[id] = { owner, title, text, spans, tags: extra.tags ?? [], publishedAt: extra.publishedAt, isPublic: true, sourceVersion: version };
  };
  add("alice", "a1000000-0000-4000-8000-000000000001", "朝の散歩", walk, "2026-12-12T08:30:00.000Z", "4", { tags: ["日記", "散歩"], publishedAt: "2026-12-12T09:00:00.000Z" });
  add("alice", "a1000000-0000-4000-8000-000000000002", "読書メモ：海辺の町", reading, "2026-12-10T21:15:00.000Z", "2", { tags: ["読書"], publishedAt: "2026-12-10T21:20:00.000Z" });
  add("alice", "a1000000-0000-4000-8000-000000000003", "", draft, "2026-12-13T22:05:00.000Z", "1");
  add("alice", "a1000000-0000-4000-8000-000000000004", "週末の計画", plan, "2026-12-11T19:40:00.000Z", "1");
  add("alice", "a1000000-0000-4000-8000-000000000005", "古いメモ", old, "2026-11-30T10:00:00.000Z", "2", { deletedAt: "2026-12-09T12:00:00.000Z" });
  add("bob", "b2000000-0000-4000-8000-000000000001", "はじめての投稿", firstPost, "2026-12-08T07:00:00.000Z", "1", { tags: ["日記", "はじめまして"], publishedAt: "2026-12-08T07:05:00.000Z" });
  add("bob", "b2000000-0000-4000-8000-000000000002", Array.from(composeDocument(longTitle).text).join(""), longTitle, "2026-12-07T07:00:00.000Z", "1", { tags: ["テスト"], publishedAt: "2026-12-07T07:05:00.000Z" });
  const shared = state.documents["a1000000-0000-4000-8000-000000000001"].document;
  state.shares.push({ id: "c3000000-0000-4000-8000-000000000001", owner: "alice", documentId: shared.id, token: SAMPLE_SHARE_TOKEN, mode: "snapshot",
    createdAt: "2026-12-12T09:10:00.000Z", revoked: false, snapshot: { title: shared.title, text: shared.text, spans: shared.spans } });
  return state;
}
