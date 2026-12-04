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
