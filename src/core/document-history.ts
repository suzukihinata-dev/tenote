import type { InputKind, SpeedBand, TenoteDocument, TextSpan } from "../contracts/document.ts";
import { cloneDocument } from "./clone-document.ts";

const kinds: InputKind[] = ["typed", "ime", "pasted", "unknown"];
const speeds: SpeedBand[] = ["slow", "medium", "fast", "unknown"];

interface HistorySnapshot {
  id: string;
  title: string;
  text: string;
  updatedAt: string;
  starts: Uint32Array;
  ends: Uint32Array;
  attributes: Uint8Array;
}

function validateSpan(span: TextSpan, textLength: number): void {
  if (!kinds.includes(span.kind) || !speeds.includes(span.speed) || !Number.isInteger(span.start) ||
      !Number.isInteger(span.end) || span.start < 0 || span.start >= span.end || span.end > textLength ||
      (span.kind !== "typed" && span.kind !== "ime" && span.speed !== "unknown")) {
    throw new Error("履歴に保存する入力属性が不正です");
  }
}

function validateSpans(document: TenoteDocument): void {
  document.spans.forEach((span) => validateSpan(span, document.text.length));
  // 並び順は契約上任意なので、必要な場合だけ複製して並べ替える。
  const spans = document.spans;
  const ordered = spans.every((span, index) => index === 0 || spans[index - 1].start <= span.start)
    ? spans : [...spans].sort((a, b) => a.start - b.start);
  if (ordered.some((span, index) => index > 0 && ordered[index - 1].end > span.start)) {
    throw new Error("履歴に保存する入力属性が不正です");
  }
}

/** 範囲を数値の配列で保持し、多数の履歴によるオブジェクトの増加を抑える。 */
function pack(document: TenoteDocument): HistorySnapshot {
  const starts = new Uint32Array(document.spans.length);
  const ends = new Uint32Array(document.spans.length);
  const attributes = new Uint8Array(document.spans.length);
  document.spans.forEach((span, index) => {
    validateSpan(span, document.text.length);
    const kind = kinds.indexOf(span.kind);
    const speed = speeds.indexOf(span.speed);
    starts[index] = span.start;
    ends[index] = span.end;
    attributes[index] = kind * speeds.length + speed;
  });
  return { id: document.id, title: document.title, text: document.text, updatedAt: document.updatedAt, starts, ends, attributes };
}

function unpack(snapshot: HistorySnapshot): TenoteDocument {
  const spans: TenoteDocument["spans"] = Array.from(snapshot.starts, (start, index) => ({
    start,
    end: snapshot.ends[index],
    kind: kinds[Math.floor(snapshot.attributes[index] / speeds.length)],
    speed: speeds[snapshot.attributes[index] % speeds.length],
  }));
  return { id: snapshot.id, title: snapshot.title, text: snapshot.text, updatedAt: snapshot.updatedAt, spans };
}

/** 編集中だけの履歴。本文と属性をまとめて保持し、永続化しない。 */
export class DocumentHistory {
  private static readonly limit = 100;
  private current: TenoteDocument;
  private past: HistorySnapshot[] = [];
  private future: HistorySnapshot[] = [];

  constructor(initial: TenoteDocument) {
    validateSpans(initial);
    this.current = cloneDocument(initial);
  }

  snapshot(): TenoteDocument {
    return cloneDocument(this.current);
  }

  apply(next: TenoteDocument): void {
    if (next.id !== this.current.id) throw new Error("別の文書を同じ編集履歴に追加できません");
    // 不正な次状態を受け入れると、その後の undo で現在状態を保存できなくなる。
    // 先に検証・複製し、失敗時は現在状態と履歴を変えない。
    validateSpans(next);
    const current = cloneDocument(next);
    const previous = pack(this.current);
    this.past.push(previous);
    if (this.past.length > DocumentHistory.limit) this.past.shift();
    this.current = current;
    this.future = [];
  }

  /**
   * タイトルは本文と属性の編集履歴に含めない。
   * どの状態にも同じタイトルを持たせ、元に戻す・やり直しでタイトルが戻らないようにする。
   */
  rename(title: string): void {
    this.current.title = title;
    for (const snapshot of this.past) snapshot.title = title;
    for (const snapshot of this.future) snapshot.title = title;
  }

  undo(): TenoteDocument | null {
    if (this.past.length === 0) return null;
    const current = pack(this.current);
    const previous = this.past.pop()!;
    this.future.push(current);
    this.current = unpack(previous);
    return this.snapshot();
  }

  redo(): TenoteDocument | null {
    if (this.future.length === 0) return null;
    const current = pack(this.current);
    const next = this.future.pop()!;
    this.past.push(current);
    this.current = unpack(next);
    return this.snapshot();
  }
}
