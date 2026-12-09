import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { normalizeTags, validPublicProfile } from "../src/core/publication-validation.ts";

test("自由タグの正規化と上限を検証する", () => {
  deepStrictEqual(normalizeTags(["  ＡＩ  ", "AI", "日本語"]), ["AI", "日本語"]);
  strictEqual(normalizeTags([""]), null);
  strictEqual(normalizeTags(["a\u0000b"]), null);
  strictEqual(normalizeTags(["あ".repeat(31)]), null);
  strictEqual(normalizeTags(Array(11).fill("a")), null);
});

test("プロフィールは公開対象の項目と文字数に限定する", () => {
  strictEqual(validPublicProfile({ displayName: "書き手", bio: "こんにちは\nよろしく" }), true);
  strictEqual(validPublicProfile({ displayName: "x", bio: "", password: "secret" }), false);
  strictEqual(validPublicProfile({ displayName: "x".repeat(51), bio: "" }), false);
  strictEqual(validPublicProfile({ displayName: "x", bio: "\u0000" }), false);
});
