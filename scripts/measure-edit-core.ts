import { cpus, platform, arch } from "node:os";
import { performance } from "node:perf_hooks";
import type { TenoteDocument } from "../src/contracts/document.ts";
import { replaceText } from "../src/core/document-edit.ts";
import { DocumentHistory } from "../src/core/document-history.ts";
import { DocumentSession } from "../src/core/document-session.ts";
import { MemoryDocumentRepository } from "../src/infrastructure/memory-document-repository.ts";

// 内部処理のみの探索的な測定。ブラウザや画面描画は含まない。
const [length = 100_000, spanWidth = 10, iterations = 20] = process.argv.slice(2).map(Number);
if (![length, spanWidth, iterations].every(Number.isSafeInteger) || length < 1 || length > 200_000 ||
    spanWidth < 1 || iterations < 1 || iterations > 100) {
  throw new Error("使い方: npm run measure:core -- [文字数 1-200000] [属性範囲の幅] [操作回数 1-100]");
}
const count = Math.ceil(length / spanWidth);
const spans: TenoteDocument["spans"] = Array.from({ length: count }, (_, index) => ({
  start: index * spanWidth,
  end: Math.min(length, (index + 1) * spanWidth),
  kind: "typed",
  speed: index % 2 === 0 ? "fast" : "slow",
}));
const initial: TenoteDocument = {
  id: "performance-test", title: "", text: "a".repeat(length), spans, updatedAt: "2026-01-01T00:00:00.000Z",
};
const history = new DocumentHistory(initial);
const session = new DocumentSession(new MemoryDocumentRepository());
session.setDocument(initial);
const position = Math.floor(length / 2);
const times: number[] = [];
for (let index = 0; index < iterations; index++) {
  const start = performance.now();
  const document = replaceText(history.snapshot(), position, position + 1, index % 2 ? "a" : "b", { kind: "typed", speed: "fast" });
  history.apply(document);
  session.update(document);
  session.snapshot();
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
const middle = Math.floor(times.length / 2);
const median = times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2;
console.log(JSON.stringify({
  scope: "node_core_only_not_browser_or_acceptance_test",
  platform: platform(), architecture: arch(), cpu: cpus()[0]?.model ?? "unknown", node: process.version,
  text_utf16_units: length, initial_spans: spans.length, iterations,
  median_ms: median, max_ms: times[times.length - 1], final_rss_mib: process.memoryUsage().rss / 1024 / 1024,
}, null, 2));
