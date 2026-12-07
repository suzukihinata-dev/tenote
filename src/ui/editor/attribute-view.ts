import type { InputKind, SpeedBand, TenoteDocument } from "../../contracts/document.ts";
import { findAttributeCategory } from "./attribute-style.ts";
import { createAttributeLegend, createAttributeLimits } from "./attribute-legend.ts";

export interface AttributeSegment {
  text: string;
  kind: InputKind;
  speed: SpeedBand;
}

/** 属性のない範囲は推測せず不明として扱う。範囲は UTF-16 単位。 */
export function getAttributeSegments(documentData: TenoteDocument): AttributeSegment[] {
  const spans = [...documentData.spans].sort((a, b) => a.start - b.start);
  const segments: AttributeSegment[] = [];
  let position = 0;
  for (const span of spans) {
    if (!Number.isInteger(span.start) || !Number.isInteger(span.end) ||
        span.start < position || span.end <= span.start || span.end > documentData.text.length) {
      throw new Error("文書の入力属性の範囲が不正です");
    }
    if (span.start > position) {
      segments.push({ text: documentData.text.slice(position, span.start), kind: "unknown", speed: "unknown" });
    }
    segments.push({ text: documentData.text.slice(span.start, span.end), kind: span.kind, speed: span.speed });
    position = span.end;
  }
  if (position < documentData.text.length) {
    segments.push({ text: documentData.text.slice(position), kind: "unknown", speed: "unknown" });
  }
  // 結合文字や ZWJ を含む絵文字も、表示上は一つの文字として扱う。
  // 属性の境界がその途中にあれば、表示上の文字全体を不明とする。
  if (segments.length < 2) return segments;
  const boundaries: number[] = [];
  let length = 0;
  for (const segment of segments.slice(0, -1)) {
    length += segment.text.length;
    boundaries.push(length);
  }
  const unsafe: Array<{ start: number; end: number }> = [];
  let boundaryIndex = 0;
  const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(documentData.text);
  for (const grapheme of graphemes) {
    const start = grapheme.index;
    const end = start + grapheme.segment.length;
    while (boundaryIndex < boundaries.length && boundaries[boundaryIndex] <= start) boundaryIndex++;
    if (boundaryIndex === boundaries.length) break;
    if (boundaries[boundaryIndex] < end) {
      unsafe.push({ start, end });
      while (boundaryIndex < boundaries.length && boundaries[boundaryIndex] < end) boundaryIndex++;
    }
  }
  if (unsafe.length === 0) return segments;

  const safeSegments: AttributeSegment[] = [];
  let positionInText = 0;
  let unsafeIndex = 0;
  let lastUnsafeIndex = -1;
  for (const segment of segments) {
    const segmentEnd = positionInText + segment.text.length;
    while (positionInText < segmentEnd) {
      while (unsafeIndex < unsafe.length && unsafe[unsafeIndex].end <= positionInText) unsafeIndex++;
      const range = unsafe[unsafeIndex];
      if (!range || range.start >= segmentEnd) {
        safeSegments.push({ ...segment, text: documentData.text.slice(positionInText, segmentEnd) });
        positionInText = segmentEnd;
      } else if (positionInText < range.start) {
        safeSegments.push({ ...segment, text: documentData.text.slice(positionInText, range.start) });
        positionInText = range.start;
      } else {
        const end = Math.min(segmentEnd, range.end);
        const text = documentData.text.slice(positionInText, end);
        if (lastUnsafeIndex === unsafeIndex) safeSegments[safeSegments.length - 1].text += text;
        else safeSegments.push({ text, kind: "unknown", speed: "unknown" });
        lastUnsafeIndex = unsafeIndex;
        positionInText = end;
      }
    }
  }
  return safeSegments;
}

/**
 * 色と文字の両方で区分を確認できる。
 * 限界の説明を最初に置き、本文が長くても凡例の前に範囲の一覧を読めるようにする。
 */
export function createAttributeView(documentData: TenoteDocument): HTMLElement {
  const segments = getAttributeSegments(documentData);
  const section = document.createElement("section");
  const title = document.createElement("h2");
  title.textContent = "入力の特徴";
  section.append(title, createAttributeLimits());
  const list = document.createElement("ol");
  if (segments.length > 0) {
    const listTitle = document.createElement("h3");
    listTitle.textContent = "範囲ごとの表示";
    section.append(listTitle);
  }
  for (const segment of segments) {
    const definition = findAttributeCategory(segment.kind, segment.speed);
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${definition.label}：`;
    const text = document.createElement("span");
    text.style.whiteSpace = "pre-wrap";
    text.style.color = definition.color;
    text.textContent = segment.text;
    item.append(label, text);
    list.append(item);
  }
  section.append(list, createAttributeLegend());
  return section;
}
