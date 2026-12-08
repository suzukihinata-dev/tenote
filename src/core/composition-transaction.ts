import type { SpeedBand } from "../contracts/document.ts";
import type { ConfirmedEdit } from "./edit-operation-session.ts";

/** 変換開始時の選択範囲を固定し、確定時にその範囲だけを置換する。 */
export class CompositionTransaction {
  readonly before: string;
  readonly start: number;
  readonly end: number;

  constructor(before: string, start: number, end: number) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > before.length) {
      throw new RangeError("変換開始時の選択範囲が不正です");
    }
    this.before = before;
    this.start = start;
    this.end = end;
  }

  finish(after: string, committedText = "", speed: SpeedBand = "unknown"): ConfirmedEdit | null {
    // 同じ文字列の再確定は、確定文字が明示された場合に限り入力元を更新する。
    if (after === this.before && !(this.end > this.start && committedText !== "" &&
        committedText === this.before.slice(this.start, this.end))) return null;
    const prefix = this.before.slice(0, this.start);
    const suffix = this.before.slice(this.end);
    if (after.length < prefix.length + suffix.length || !after.startsWith(prefix) || !after.endsWith(suffix)) {
      throw new Error("変換範囲を確定できません");
    }
    return { start: this.start, end: this.end, text: after.slice(prefix.length, after.length - suffix.length),
      kind: "ime", speed };
  }
}
