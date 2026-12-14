import type { InputKind, SpeedBand, TenoteDocument } from "../../contracts/document.ts";
import { attributeToneClass, findAttributeCategory, type AttributeCategoryDefinition } from "./attribute-style.ts";
import { createAttributeLegend, createAttributeLimits } from "./attribute-legend.ts";

export interface AttributeSegment {
  text: string;
  kind: InputKind;
  speed: SpeedBand;
}

/** 入力属性の表示に必要な部分。公開記事や共有された記事は ID や更新日時を持たないことがある。 */
export type AttributedText = Pick<TenoteDocument, "text" | "spans">;

/** 属性のない範囲は推測せず不明として扱う。範囲は UTF-16 単位。 */
export function getAttributeSegments(documentData: AttributedText): AttributeSegment[] {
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
 * 本文の各位置（UTF-16 単位）の区分。Markdown の描画で、表示する文字の区分を引くのに使う。
 * 属性の範囲が壊れている文書でも例外を出さず、すべての位置を入力元不明にする（推測して色を付けない）。
 */
export function categoriesByPosition(documentData: AttributedText): AttributeCategoryDefinition[] {
  const unknown = findAttributeCategory("unknown", "unknown");
  let segments: AttributeSegment[];
  try { segments = getAttributeSegments(documentData); }
  catch { return new Array<AttributeCategoryDefinition>(documentData.text.length).fill(unknown); }
  const categories: AttributeCategoryDefinition[] = [];
  for (const segment of segments) {
    const definition = findAttributeCategory(segment.kind, segment.speed);
    for (let index = 0; index < segment.text.length; index++) categories.push(definition);
  }
  return categories;
}

/** 属性の範囲が壊れている文書は、推測せず本文全体を不明として示す。 */
function displaySegments(documentData: AttributedText): AttributeSegment[] {
  try { return getAttributeSegments(documentData); }
  catch { return documentData.text ? [{ text: documentData.text, kind: "unknown", speed: "unknown" }] : []; }
}

function createRangeItem(dom: Document, segment: AttributeSegment): HTMLLIElement {
  const definition = findAttributeCategory(segment.kind, segment.speed);
  const item = dom.createElement("li");
  const label = dom.createElement("span");
  label.textContent = `${definition.label}：`;
  const text = dom.createElement("span");
  text.className = attributeToneClass(definition.tone);
  text.style.whiteSpace = "pre-wrap";
  text.textContent = segment.text;
  item.append(label, text);
  return item;
}

export interface AttributeRangeListView {
  element: HTMLOListElement;
  /**
   * 一覧を本文に合わせる。前後で変わらない範囲の項目はそのまま残し、変わった範囲の項目だけを差し替える。
   * 一覧の要素を作り直さないので、編集中もスクロール位置が先頭に戻らない（末尾を見ていたときは末尾を保つ）。
   */
  update(documentData: AttributedText): void;
}

/**
 * 範囲ごとの表示。各範囲の前に区分の文字を付け、本文は見た目の区分のクラスで描く。
 * 色を見分けにくい人も、前の文字で区分を確かめられる。属性の範囲が壊れている文書は、推測せず本文全体を不明として示す。
 */
export function createAttributeRangeListView(dom: Document, documentData?: AttributedText): AttributeRangeListView {
  const list = dom.createElement("ol");
  list.className = "attribute-ranges";
  list.dataset.attributeRanges = "";
  list.dataset.attributeColors = "on";
  // 一覧が長いときは枠の中でスクロールする。キーボードでもスクロールできるよう、フォーカスを受け取れるようにする。
  list.tabIndex = 0;
  list.setAttribute("aria-label", "範囲ごとの表示");
  /** 表示中の各項目の内容（区分と本文）。変わらない項目を見分けるのに使う。 */
  let keys: string[] = [];
  const update = (data: AttributedText): void => {
    const segments = displaySegments(data);
    const nextKeys = segments.map(segment => `${segment.kind}\u0000${segment.speed}\u0000${segment.text}`);
    // 編集は1か所で起きることが多いので、前と後ろの同じ項目を残し、間だけを差し替える。
    let prefix = 0;
    while (prefix < keys.length && prefix < nextKeys.length && keys[prefix] === nextKeys[prefix]) prefix++;
    let suffix = 0;
    while (suffix < keys.length - prefix && suffix < nextKeys.length - prefix &&
      keys[keys.length - 1 - suffix] === nextKeys[nextKeys.length - 1 - suffix]) suffix++;
    const removed = keys.length - prefix - suffix;
    const added = nextKeys.length - prefix - suffix;
    keys = nextKeys;
    if (removed === 0 && added === 0) return;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight <= 2;
    for (let count = 0; count < removed; count++) list.children[prefix]?.remove();
    const items = dom.createDocumentFragment();
    for (let index = prefix; index < prefix + added; index++) items.append(createRangeItem(dom, segments[index]));
    list.insertBefore(items, list.children[prefix] ?? null);
    // 末尾に書き足しているときは、新しい範囲が見えるよう末尾を保つ。
    if (atEnd && list.scrollTop > 0) list.scrollTop = list.scrollHeight;
  };
  if (documentData) update(documentData);
  return { element: list, update };
}

export function createAttributeRangeList(dom: Document, documentData: AttributedText): HTMLOListElement {
  return createAttributeRangeListView(dom, documentData).element;
}

export interface AttributeDetailsView {
  element: HTMLElement;
  /** 範囲ごとの表示だけを本文に合わせる。表示の限界と凡例は作り直さない。 */
  update(documentData: AttributedText | null): void;
}

/**
 * 「詳しく」の中身。表示の限界、見た目の区分ごとの詳しい凡例、範囲ごとの表示の順に並べる。
 * 範囲の一覧は長くなるため最後に置き、限界と凡例を先に読めるようにする。範囲の見出しは本文があるときだけ出す。
 */
export function createAttributeDetailsView(dom: Document, options: { rangesLabel?: string } = {}): AttributeDetailsView {
  const content = dom.createElement("div");
  content.className = "attribute-details";
  const listTitle = dom.createElement("h3");
  listTitle.textContent = "範囲ごとの表示";
  const ranges = createAttributeRangeListView(dom);
  // 同じ画面に一覧が2つ並ぶ場面（本文欄とプレビュー）では、読み上げの名前で区別する。
  if (options.rangesLabel) ranges.element.setAttribute("aria-label", options.rangesLabel);
  content.append(createAttributeLimits(dom), createAttributeLegend(dom), ranges.element);
  return {
    element: content,
    update(documentData): void {
      const data = documentData ?? { text: "", spans: [] };
      if (data.text.length > 0 && listTitle.parentNode !== content) ranges.element.before(listTitle);
      if (data.text.length === 0) listTitle.remove();
      ranges.update(data);
    },
  };
}

export function createAttributeDetails(dom: Document, documentData: AttributedText | null): HTMLElement {
  const view = createAttributeDetailsView(dom);
  view.update(documentData);
  return view.element;
}
