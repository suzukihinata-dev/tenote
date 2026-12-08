import type { InputKind, SpeedBand, TenoteDocument, TextSpan } from "../contracts/document.ts";

/** 本文と属性を同時に置き換える。位置は UTF-16、終了位置は含まない。 */
export function replaceText(
  document: TenoteDocument,
  start: number,
  end: number,
  text: string,
  attribute: { kind: InputKind; speed: SpeedBand },
): TenoteDocument {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || end > document.text.length) {
    throw new RangeError("置換範囲が本文の範囲外です");
  }
  if (attribute.kind !== "typed" && attribute.kind !== "ime" && attribute.speed !== "unknown") {
    throw new RangeError("直接入力以外の速度は不明である必要があります");
  }
  const delta = text.length - (end - start);
  const spans: TextSpan[] = [];
  for (const span of document.spans) {
    if (span.start < start) {
      const leftEnd = Math.min(span.end, start);
      if (span.start < leftEnd) spans.push({ ...span, end: leftEnd });
    }
    if (span.end > end) {
      const rightStart = Math.max(span.start, end);
      if (rightStart < span.end) spans.push({ ...span, start: rightStart + delta, end: span.end + delta });
    }
  }
  if (text.length > 0) spans.push({ start, end: start + text.length, ...attribute });
  spans.sort((a, b) => a.start - b.start);
  const merged: TextSpan[] = [];
  for (const span of spans) {
    const previous = merged[merged.length - 1];
    if (previous && previous.end === span.start && previous.kind === span.kind && previous.speed === span.speed) {
      previous.end = span.end;
    } else {
      merged.push(span);
    }
  }
  return { ...document, text: document.text.slice(0, start) + text + document.text.slice(end), spans: merged };
}
