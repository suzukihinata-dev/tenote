import type { InputKind, SpeedBand, TenoteDocument } from "../../contracts/document.ts";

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

const kindLabels: Record<InputKind, string> = { typed: "直接入力", pasted: "貼り付け", unknown: "入力元不明" };
const speedLabels: Record<SpeedBand, string> = { slow: "遅い", medium: "普通", fast: "速い", unknown: "不明" };
// 暫定の配色。判定の境界値とは独立して変更できる。
const speedColors: Record<SpeedBand, string> = {
  slow: "#92400e", medium: "#166534", fast: "#1d4ed8", unknown: "#4b5563",
};

/** 色と文字の両方で区分を確認できる。 */
export function createAttributeView(documentData: TenoteDocument): HTMLElement {
  const segments = getAttributeSegments(documentData);
  const section = document.createElement("section");
  const title = document.createElement("h2");
  title.textContent = "入力の特徴";
  section.append(title);
  const explanation = document.createElement("p");
  explanation.textContent = "表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。";
  section.append(explanation);
  const legend = document.createElement("p");
  legend.append("入力速度の色（暫定）： ");
  for (const speed of ["slow", "medium", "fast", "unknown"] as const) {
    const entry = document.createElement("span");
    entry.textContent = `${speedLabels[speed]}　`;
    entry.style.color = speedColors[speed];
    legend.append(entry);
  }
  section.append(legend);
  const list = document.createElement("ol");
  for (const segment of segments) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${kindLabels[segment.kind]}・速度：${speedLabels[segment.speed]}：`;
    const text = document.createElement("span");
    text.style.whiteSpace = "pre-wrap";
    text.style.color = speedColors[segment.kind === "typed" ? segment.speed : "unknown"];
    text.textContent = segment.text;
    item.append(label, text);
    list.append(item);
  }
  section.append(list);
  return section;
}
