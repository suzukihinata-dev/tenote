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
  // UTF-16 の境界がサロゲートペアの途中にある場合、別々の DOM 要素に
  // 分けると文字が壊れる。両方をまとめ、属性を推測せず不明にする。
  const safeSegments: AttributeSegment[] = [];
  for (const segment of segments) {
    const previous = safeSegments.at(-1);
    let text = segment.text;
    if (previous && previous.text.length > 0 && text.length > 0) {
      const high = previous.text.charCodeAt(previous.text.length - 1);
      const low = text.charCodeAt(0);
      if (high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff) {
        const pair = previous.text.slice(-1) + text.slice(0, 1);
        previous.text = previous.text.slice(0, -1);
        if (!previous.text) safeSegments.pop();
        safeSegments.push({ text: pair, kind: "unknown", speed: "unknown" });
        text = text.slice(1);
      }
    }
    if (text) safeSegments.push({ ...segment, text });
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
