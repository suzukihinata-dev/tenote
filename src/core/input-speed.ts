import type { SpeedBand } from "../contracts/document.ts";

/** 暫定値。単位はミリ秒、境界値は遅い方の区分に含める。 */
export const SPEED_INTERVAL_MS = { fastUpper: 200, mediumUpper: 500, pause: 5000 } as const;

/** 前回と今回の適格な入力の間隔を分類する。時刻には同一の単調増加時計を使う。 */
export function classifyInputInterval(previous: number | null, current: number): SpeedBand {
  if (previous === null || !Number.isFinite(previous) || !Number.isFinite(current)) return "unknown";
  const elapsed = current - previous;
  if (elapsed <= 0 || elapsed >= SPEED_INTERVAL_MS.pause) return "unknown";
  if (elapsed < SPEED_INTERVAL_MS.fastUpper) return "fast";
  if (elapsed < SPEED_INTERVAL_MS.mediumUpper) return "medium";
  return "slow";
}

/** 文字入力として使われる1字キーを受け入れ、空白と候補番号キーは除く。 */
export function isCompositionCharacterKey(key: string): boolean {
  return Array.from(key).length === 1 && !/\s/u.test(key) && !/^\p{Number}$/u.test(key);
}

/**
 * 確実に直接入力と分かる単一文字の確定イベントのみ測定する。
 * その他の編集や入力元不明のイベントは reset し、その操作を不明とする。
 * IME・貼り付けを直接入力と判定する責任は持たない。
 */
export function createInputSpeedTracker(): {
  recordDirectInput(time: number): SpeedBand;
  reset(): void;
} {
  let previous: number | null = null;
  return {
    recordDirectInput(time): SpeedBand {
      const result = classifyInputInterval(previous, time);
      previous = Number.isFinite(time) ? time : null;
      return result;
    },
    reset(): void { previous = null; },
  };
}

/** 日本語変換の一まとまりを、変換中に観測した文字キー間隔の中央値で分類する。 */
export function classifyCompositionKeyIntervals(times: readonly number[]): SpeedBand {
  if (times.length < 2 || times.some(time => !Number.isFinite(time))) return "unknown";
  const intervals: number[] = [];
  for (let index = 1; index < times.length; index++) {
    const elapsed = times[index] - times[index - 1];
    if (elapsed <= 0 || elapsed >= SPEED_INTERVAL_MS.pause) return "unknown";
    intervals.push(elapsed);
  }
  intervals.sort((a, b) => a - b);
  const middle = Math.floor(intervals.length / 2);
  const median = intervals.length % 2 ? intervals[middle] : (intervals[middle - 1] + intervals[middle]) / 2;
  return classifyInputInterval(0, median);
}

/** 変換中に届く文字キーの時刻を保持し、長い休止を越えて以前の速度を使わない。 */
export function createCompositionSpeedTracker(): {
  start(firstTime?: number): void;
  record(time: number): SpeedBand;
  current(): SpeedBand;
  reset(): void;
} {
  let times: number[] = [];
  return {
    start(firstTime): void { times = firstTime !== undefined && Number.isFinite(firstTime) ? [firstTime] : []; },
    record(time): SpeedBand {
      const previous = times.at(-1);
      if (!Number.isFinite(time)) { times = []; return "unknown"; }
      if (previous !== undefined) {
        const elapsed = time - previous;
        if (elapsed <= 0 || elapsed >= SPEED_INTERVAL_MS.pause) times = [];
      }
      times.push(time);
      return classifyCompositionKeyIntervals(times);
    },
    current(): SpeedBand { return classifyCompositionKeyIntervals(times); },
    reset(): void { times = []; },
  };
}
