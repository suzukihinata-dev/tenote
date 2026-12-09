import { test } from "node:test";
import { strictEqual } from "node:assert";
import { Window } from "happy-dom";
import { renderMarkdown } from "../src/ui/publications/markdown-view.ts";

test("見出し、リンク、リストを作り、生 HTML と危険な URL を実行しない", async () => {
  const win = new Window({ url: "https://tenote.test/" });
  const node = renderMarkdown(win.document as unknown as Document, '# 見出し\n\n[安全](https://example.com) [危険](javascript:alert(1))\n\n- 一つ\n- 二つ\n\n<script>alert(1)</script>');
  strictEqual(node.querySelector("h2")?.textContent, "見出し");
  strictEqual(node.querySelector("a")?.getAttribute("href"), "https://example.com/");
  strictEqual(node.querySelectorAll("a").length, 1);
  strictEqual(node.querySelectorAll("li").length, 2);
  strictEqual(node.querySelector("script"), null);
  strictEqual(node.textContent?.includes("<script>"), true);
  await win.happyDOM.close();
});
