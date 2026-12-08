import test from "node:test";
import assert from "node:assert/strict";
import { classifyCompositionKeyIntervals, classifyInputInterval, createCompositionSpeedTracker, createInputSpeedTracker, isCompositionCharacterKey } from "../src/core/input-speed.ts";

test("速度の区分は境界とその前後を定義どおりに扱う", () => {
  for (const [elapsed, expected] of [[1, "fast"], [199, "fast"], [200, "medium"], [499, "medium"], [500, "slow"], [4999, "slow"], [5000, "unknown"], [5001, "unknown"]] as const) {
    assert.equal(classifyInputInterval(100, 100 + elapsed), expected);
  }
});

test("最初の入力、逆行・同時刻、非有限値は不明にする", () => {
  assert.equal(classifyInputInterval(null, 10), "unknown");
  assert.equal(classifyInputInterval(10, 10), "unknown");
  assert.equal(classifyInputInterval(10, 9), "unknown");
  assert.equal(classifyInputInterval(NaN, 10), "unknown");
  assert.equal(classifyInputInterval(10, Infinity), "unknown");
});

test("中断、非対象操作と不正時刻の後は再測定する", () => {
  const tracker = createInputSpeedTracker();
  assert.equal(tracker.recordDirectInput(100), "unknown");
  assert.equal(tracker.recordDirectInput(250), "fast");
  assert.equal(tracker.recordDirectInput(5250), "unknown");
  assert.equal(tracker.recordDirectInput(5500), "medium");
  tracker.reset();
  assert.equal(tracker.recordDirectInput(5700), "unknown");
  assert.equal(tracker.recordDirectInput(NaN), "unknown");
  assert.equal(tracker.recordDirectInput(6000), "unknown");
});

test("日本語変換のキー間隔中央値を速度区分にする", () => {
  assert.equal(classifyCompositionKeyIntervals([100, 250]), "fast");
  assert.equal(classifyCompositionKeyIntervals([100, 300, 800]), "medium");
  assert.equal(classifyCompositionKeyIntervals([100, 700, 1500]), "slow");
  assert.equal(classifyCompositionKeyIntervals([100]), "unknown");
  assert.equal(classifyCompositionKeyIntervals([100, 5100]), "unknown");
  assert.equal(classifyCompositionKeyIntervals([100, 100]), "unknown");
});

test("日本語変換では英字とかなの1字キーを測り、空白や候補番号は除く", () => {
  assert.equal(isCompositionCharacterKey("a"), true);
  assert.equal(isCompositionCharacterKey("あ"), true);
  assert.equal(isCompositionCharacterKey("の"), true);
  assert.equal(isCompositionCharacterKey(" "), false);
  assert.equal(isCompositionCharacterKey("3"), false);
  assert.equal(isCompositionCharacterKey("３"), false);
  assert.equal(isCompositionCharacterKey("ArrowDown"), false);
});

test("変換中に5秒以上あけば、それ以前のキー間隔を使わない", () => {
  const tracker = createCompositionSpeedTracker();
  tracker.start(100);
  assert.equal(tracker.record(250), "fast");
  assert.equal(tracker.record(5250), "unknown");
  assert.equal(tracker.record(5400), "fast");
});
