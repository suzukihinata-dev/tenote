import test from "node:test";
import assert from "node:assert/strict";
import { classifyInputInterval, createCompositionSpeedTracker, createInputSpeedTracker, isCompositionCharacterKey } from "../src/core/input-speed.ts";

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

test("日本語変換では英字とかなの1字キーを測り、空白や候補番号は除く", () => {
  assert.equal(isCompositionCharacterKey("a"), true);
  assert.equal(isCompositionCharacterKey("あ"), true);
  assert.equal(isCompositionCharacterKey("の"), true);
  assert.equal(isCompositionCharacterKey(" "), false);
  assert.equal(isCompositionCharacterKey("3"), false);
  assert.equal(isCompositionCharacterKey("３"), false);
  assert.equal(isCompositionCharacterKey("ArrowDown"), false);
});

test("各変換内の平均間隔を使い、1キー・中断・取消・欠測を不明にする", () => {
  const tracker = createCompositionSpeedTracker();
  tracker.start(100);
  tracker.record(200);
  assert.equal(tracker.commit(300), "fast");
  tracker.start(400); tracker.record(600); tracker.record(800); tracker.record(1000);
  assert.equal(tracker.commit(9000), "medium");
  tracker.start(1200); tracker.record(1300);
  assert.equal(tracker.commit(1400), "fast");
  tracker.start(1500); tracker.record(6500);
  assert.equal(tracker.commit(6600), "unknown");
  tracker.start();
  assert.equal(tracker.commit(6700), "unknown");
  tracker.start(6800); tracker.cancel();
  tracker.start(6900);
  assert.equal(tracker.commit(7000), "unknown");
  tracker.start(7100); tracker.record(7200); tracker.unavailable();
  assert.equal(tracker.commit(7300), "unknown");
  tracker.start(8000); tracker.record(8600);
  assert.equal(tracker.commit(9000), "slow");
});

test("次の変換を開始したキーを前の確定から移せる", () => {
  const tracker = createCompositionSpeedTracker();
  tracker.start(100); tracker.commit(200);
  tracker.start(300); tracker.record(400); tracker.record(999);
  tracker.removeLast();
  assert.equal(tracker.commit(1000), "fast");
  tracker.start(999); tracker.record(1200);
  assert.equal(tracker.commit(1400), "medium");
});
