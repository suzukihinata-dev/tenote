import { test } from "node:test";
import { strictEqual } from "node:assert";
import { Window } from "happy-dom";
import type { HTMLButtonElement as HappyButton } from "happy-dom";
import { DocumentList } from "../src/ui/documents/document-list.ts";
import type { Result, TenoteDocument } from "../src/contracts/document.ts";

const docs: TenoteDocument[] = [
  { id: "1", title: "<img src=x>", text: "a", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" },
  { id: "2", title: "二つ目", text: "b", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" },
];

test("文書を識別して開き、削除の取り消し・失敗後の再試行を扱う", async () => {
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

test("文書の抜粋を文字として表示し、長い本文を省略する", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  const list = new DocumentList(root as unknown as HTMLElement, {
    onCreate() {}, onOpen() {}, onRefresh() {}, async onDelete() { return { ok: true, value: undefined }; },
  });
  list.setDocuments([{ ...docs[0], text: `<img src=x>\n${"あ".repeat(100)}` }]);
  const preview = root.querySelector(".document-list__preview");
  strictEqual(preview?.textContent, `<img src=x> ${"あ".repeat(78)}…`);
  strictEqual(root.querySelector("img"), null);
  await window.happyDOM.close();
});
