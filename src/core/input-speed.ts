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

/** 確定時刻と文字キー数を用いる。5秒以上の操作間隔があれば今回を不明にする。 */
export function createCompositionSpeedTracker(): {
  start(firstTime?: number): void;
  record(time: number): void;
  unavailable(): void;
  removeLast(): void;
  commit(time: number): SpeedBand;
  cancel(): void;
  reset(): void;
} {
  let previousCommit: number | null = null;
  let lastActivity: number | null = null;
  let count = 0;
  let interrupted = false;
  let activityTimes: number[] = [];
  const record = (time: number): void => {
    if (!Number.isFinite(time) || (lastActivity !== null && (time < lastActivity || time - lastActivity >= SPEED_INTERVAL_MS.pause))) interrupted = true;
    lastActivity = time;
    activityTimes.push(time);
    count++;
  };
  return {
    start(firstTime): void {
      count = 0; interrupted = false; lastActivity = previousCommit; activityTimes = [];
      if (firstTime !== undefined) record(previousCommit !== null && firstTime < previousCommit && previousCommit - firstTime < 50 ? previousCommit : firstTime);
    },
    record,
    unavailable(): void { interrupted = true; },
    removeLast(): void {
      if (count === 0) return;
      activityTimes.pop(); count--;
      lastActivity = activityTimes.at(-1) ?? previousCommit;
    },
    commit(time): SpeedBand {
      const elapsed = previousCommit === null ? NaN : time - previousCommit;
      const valid = Number.isFinite(time) && lastActivity !== null && time >= lastActivity && time - lastActivity < SPEED_INTERVAL_MS.pause && !interrupted && count > 0 && elapsed > 0;
      const result = valid ? classifyInputInterval(0, elapsed / count) : "unknown";
      previousCommit = Number.isFinite(time) ? time : null;
      lastActivity = null; count = 0; interrupted = false;
      return result;
    },
    cancel(): void { previousCommit = null; lastActivity = null; count = 0; interrupted = false; },
    reset(): void { previousCommit = null; lastActivity = null; count = 0; interrupted = false; },
  };
}
