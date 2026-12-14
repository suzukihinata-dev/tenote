import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { Window } from "happy-dom";
import type { HTMLButtonElement as HappyButton } from "happy-dom";
import { DocumentList, formatShortTimestamp } from "../src/ui/documents/document-list.ts";
import type { Result, TenoteDocument } from "../src/contracts/document.ts";

const docs: TenoteDocument[] = [
  { id: "1", title: "<img src=x>", text: "a", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" },
  { id: "2", title: "二つ目", text: "b", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" },
];

test("記事を識別して開き、削除の取り消し・失敗後の再試行を扱う", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let opened = "";
  let attempts = 0;
  const list = new DocumentList(root as unknown as HTMLElement, {
    onCreate() {}, onOpen(id) { opened = id; }, onRefresh() {},
    async onDelete(): Promise<Result<void>> {
      attempts++;
      return attempts === 1 ? { ok: false, error: "unavailable" } : { ok: true, value: undefined };
    },
  });
  list.setDocuments(docs);
  strictEqual(root.querySelector("img"), null);
  const button = (label: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === label)!;
  button("二つ目").click();
  strictEqual(opened, "2");
  root.querySelector<HappyButton>('[aria-label="「二つ目」を削除"]')!.click();
  strictEqual(root.textContent?.includes("二つ目」を削除しますか"), true);
  button("キャンセル").click();
  strictEqual(attempts, 0);
  root.querySelector<HappyButton>('[aria-label="「二つ目」を削除"]')!.click();
  button("削除する").click();
  await window.happyDOM.waitUntilComplete();
  strictEqual(root.querySelector('[role="alert"]')?.textContent?.includes("削除できませんでした"), true);
  strictEqual(root.textContent?.includes("二つ目"), true);
  button("削除する").click();
  await window.happyDOM.waitUntilComplete();
  strictEqual(root.textContent?.includes("二つ目"), false);
  strictEqual(root.textContent?.includes("<img src=x>"), true);
  await window.happyDOM.close();
});

const noop = { onCreate() {}, onOpen() {}, onRefresh() {}, async onDelete() { return { ok: true as const, value: undefined }; } };

test("本文の抜粋は行に出さず、無題の記事には本文の冒頭を薄い色で添えて読み上げの名前にする", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  const list = new DocumentList(root as unknown as HTMLElement, noop, { articleView: true });
  list.setDocuments([
    { ...docs[0], text: `<img src=x>\n${"あ".repeat(100)}` },
    { id: "3", title: "  ", text: `# 見出し\n\n${"い".repeat(60)}`, spans: [], updatedAt: "2026-01-01T00:00:00.000Z" },
    { id: "4", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" },
  ]);
  strictEqual(root.querySelector(".document-list__preview"), null);
  strictEqual(root.querySelector("img"), null);
  const opens = Array.from(root.querySelectorAll(".document-list__open"));
  // タイトルのある記事は、タイトルだけを出す。
  strictEqual(opens[0]!.textContent, "<img src=x>");
  // 無題の記事は、Markdown の記号を除いた冒頭30文字ほどを薄い色で出し、読み上げでは「無題の記事：」を前に付ける。
  strictEqual(opens[1]!.getAttribute("aria-label"), `無題の記事：見出し ${"い".repeat(26)}…`);
  strictEqual(opens[1]!.querySelector(".document-list__lead")!.textContent, `見出し ${"い".repeat(26)}…`);
  strictEqual(opens[2]!.textContent, "無題の記事");
  // 共有・削除のアイコンの名前は、無題でも表示名を使う。
  strictEqual(root.querySelector('[aria-label="「無題の記事：見出し ' + "い".repeat(26) + '…」を削除"]') !== null, true);
  strictEqual(root.querySelector('[aria-label="「無題の記事」を削除"]') !== null, true);
  await window.happyDOM.close();
});

test("一覧の最後の行に「新規作成」を置き、空のときは空の文言の下に置く", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  let created = 0;
  const list = new DocumentList(root as unknown as HTMLElement, { ...noop, onCreate() { created++; } }, { articleView: true });
  list.setDocuments([]);
  const empty = root.querySelector(".document-list__empty")!;
  strictEqual(empty.textContent, "記事はまだありません。");
  const items = root.querySelector(".document-list__items")!;
  strictEqual(items.children.length, 1);
  strictEqual(Boolean(empty.compareDocumentPosition(items) & 4), true);
  list.setDocuments(docs);
  const rows = Array.from(root.querySelector(".document-list__items")!.children);
  strictEqual(rows.length, docs.length + 1);
  const last = rows[rows.length - 1]!.querySelector<HappyButton>("[data-create]")!;
  strictEqual(last.textContent, "新規作成");
  last.click();
  strictEqual(created, 1);
  // 組み込み用（記事の状態を出さない）の一覧でも、同じ形で名前は「新規作成」。
  const embedded = window.document.createElement("main");
  new DocumentList(embedded as unknown as HTMLElement, noop).setDocuments(docs);
  strictEqual(embedded.querySelector("[data-create]")!.textContent, "新規作成");
  strictEqual(embedded.querySelector(".document-list__state"), null);
  await window.happyDOM.close();
});

test("公開状態のアイコンは読み上げ用の名前を持ち、日時は短い形式で完全な日時を title に持つ", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  const list = new DocumentList(root as unknown as HTMLElement, noop, { articleView: true });
  list.setDocuments(docs);
  const names = () => Array.from(root.querySelectorAll(".document-list__state")).map((item) => item.getAttribute("aria-label"));
  deepStrictEqual(names(), ["公開状態を確認中", "公開状態を確認中"]);
  list.setPublishedIds(["1"]);
  deepStrictEqual(names(), ["公開中", "下書き"]);
  list.setPublishedIds(null, true);
  deepStrictEqual(names(), ["公開状態を確認できません", "公開状態を確認できません"]);
  const time = root.querySelector("time")!;
  strictEqual(time.getAttribute("datetime"), docs[0]!.updatedAt);
  strictEqual(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2} 更新$/.test(time.getAttribute("title")!), true);
  await window.happyDOM.close();
});

test("短い日時は、今日なら時刻、今年なら月/日、それ以外は年/月/日", () => {
  const now = new Date(2026, 11, 14, 15, 0);
  strictEqual(formatShortTimestamp(new Date(2026, 11, 14, 14, 5).toISOString(), now), "14:05");
  strictEqual(formatShortTimestamp(new Date(2026, 11, 13, 9, 0).toISOString(), now), "12/13");
  strictEqual(formatShortTimestamp(new Date(2025, 11, 13, 9, 0).toISOString(), now), "2025/12/13");
  strictEqual(formatShortTimestamp("不正", now), "");
});
