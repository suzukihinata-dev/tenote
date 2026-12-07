import assert from "node:assert/strict";
import test from "node:test";
import { getAttributeSegments } from "../src/ui/editor/attribute-view.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const base: TenoteDocument = { id: "1", title: "", text: "", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };

test("貼り付けと直接入力を区別し、属性のない範囲を不明にする", () => {
  const segments = getAttributeSegments({
    ...base, text: "a😀\nZ!", spans: [
      { start: 4, end: 5, kind: "typed", speed: "fast" },
      { start: 1, end: 4, kind: "pasted", speed: "unknown" },
    ],
  });
  assert.deepEqual(segments, [
    { text: "a", kind: "unknown", speed: "unknown" },
    { text: "😀\n", kind: "pasted", speed: "unknown" },
    { text: "Z", kind: "typed", speed: "fast" },
    { text: "!", kind: "unknown", speed: "unknown" },
  ]);
  assert.equal(segments.map((item) => item.text).join(""), "a😀\nZ!");
});

test("空文書と属性のない文書を処理する", () => {
  assert.deepEqual(getAttributeSegments(base), []);
  assert.deepEqual(getAttributeSegments({ ...base, text: "本文" }), [
    { text: "本文", kind: "unknown", speed: "unknown" },
  ]);
});

test("属性境界がサロゲートペアを分割する場合は文字を保ち不明として表示する", () => {
  const data: TenoteDocument = {
    ...base, text: "A😀B", spans: [
      { start: 0, end: 2, kind: "typed", speed: "fast" },
      { start: 2, end: 4, kind: "pasted", speed: "unknown" },
    ],
  };
  const segments = getAttributeSegments(data);
  assert.deepEqual(segments, [
    { text: "A", kind: "typed", speed: "fast" },
    { text: "😀", kind: "unknown", speed: "unknown" },
    { text: "B", kind: "pasted", speed: "unknown" },
  ]);
  assert.equal(segments.map((item) => item.text).join(""), data.text);
  assert.deepEqual(getAttributeSegments({
    ...base, text: "😀", spans: [{ start: 0, end: 1, kind: "typed", speed: "slow" }],
  }), [{ text: "😀", kind: "unknown", speed: "unknown" }]);
});

test("結合文字や複数コードポイント絵文字を分割せず属性不明とする", () => {
  const value = "Aか\u3099👩‍💻🇯🇵B";
  const segments = getAttributeSegments({
    ...base, text: value,
    spans: [
      { start: 0, end: 2, kind: "typed", speed: "fast" },
      { start: 2, end: 4, kind: "pasted", speed: "unknown" },
      { start: 4, end: 9, kind: "typed", speed: "slow" },
      { start: 9, end: value.length, kind: "typed", speed: "medium" },
    ],
  });
  assert.deepEqual(segments, [
    { text: "A", kind: "typed", speed: "fast" },
    { text: "か\u3099", kind: "unknown", speed: "unknown" },
    { text: "👩‍💻", kind: "unknown", speed: "unknown" },
    { text: "🇯🇵", kind: "unknown", speed: "unknown" },
    { text: "B", kind: "typed", speed: "medium" },
  ]);
  assert.equal(segments.map((item) => item.text).join(""), value);
});

test("重複または範囲外の属性を表示しない", () => {
  const span = { start: 0, end: 2, kind: "typed" as const, speed: "unknown" as const };
  assert.throws(() => getAttributeSegments({ ...base, text: "abc", spans: [span, span] }));
  assert.throws(() => getAttributeSegments({ ...base, text: "a", spans: [span] }));
  assert.throws(() => getAttributeSegments({ ...base, text: "abc", spans: [{ ...span, start: 0.5 }] }));
});
