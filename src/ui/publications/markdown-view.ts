import type { Token } from "marked";
import type { TextSpan } from "../../contracts/document.ts";
import { categoriesByPosition } from "../editor/attribute-view.ts";
import { attributeToneClass, findAttributeCategory, type AttributeCategoryDefinition } from "../editor/attribute-style.ts";
import { leafText, lexMarkdown, mapMarkdownSource } from "./markdown-source-map.ts";

export interface MarkdownRenderOptions {
  /**
   * 本文の入力属性。渡すと、表示する文字をすべて区分の span（class="attr attr--見た目" と data-attr-label="区分名"）で包む。
   * 色は祖先の data-attribute-colors で切り替えるため、色付きと単色で DOM は変わらない。
   */
  spans?: readonly TextSpan[];
}

interface AttributeLookup {
  positions: Map<Token, number[]>;
  categories: readonly AttributeCategoryDefinition[];
}

const unknownCategory = findAttributeCategory("unknown", "unknown");
const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });

/** 対応付けや属性に問題があっても例外にせず、その文字を不明として描く。 */
function prepareAttributes(source: string, tokens: readonly Token[], spans: readonly TextSpan[]): AttributeLookup {
  let positions: Map<Token, number[]>;
  try { positions = mapMarkdownSource(source, tokens); }
  catch { positions = new Map(); }
  return { positions, categories: categoriesByPosition({ text: source, spans: [...spans] }) };
}

/**
 * 書記素（結合文字や ZWJ を含む絵文字も1文字）の区分。含まれる全単位が本文の連続した位置に対応し、
 * 同じ区分のときだけその区分にする。途中で区分が変わる文字や対応付けられない文字は推測せず不明にする。
 */
function graphemeCategory(index: number, length: number, positions: readonly number[] | undefined,
  categories: readonly AttributeCategoryDefinition[]): AttributeCategoryDefinition {
  const first = positions?.[index] ?? -1;
  const category = first >= 0 ? categories[first] : undefined;
  if (!category) return unknownCategory;
  for (let offset = 1; offset < length; offset++) {
    const position = positions?.[index + offset] ?? -1;
    if (position !== first + offset || categories[position] !== category) return unknownCategory;
  }
  return category;
}

/** 表示する文字を区分の span で包む。隣り合う同じ区分の文字は1つの span にまとめる。 */
function appendAttributedText(doc: Document, parent: HTMLElement, text: string, positions: readonly number[] | undefined,
  categories: readonly AttributeCategoryDefinition[]): void {
  let run = "";
  let runCategory: AttributeCategoryDefinition | null = null;
  const flush = (): void => {
    if (!run || !runCategory) return;
    const span = doc.createElement("span");
    span.className = attributeToneClass(runCategory.tone);
    span.dataset.attrLabel = runCategory.label;
    span.textContent = run;
    parent.append(span);
    run = "";
  };
  for (const { segment, index } of graphemes.segment(text)) {
    const category = graphemeCategory(index, segment.length, positions, categories);
    if (category !== runCategory) { flush(); runCategory = category; }
    run += segment;
  }
  flush();
}

/**
 * Markdown を許可した DOM 要素だけで描画する。生 HTML は文字列として扱う。
 * 段落の中の改行は br にする（日本語の改行を空白にしない）。
 */
export function renderMarkdown(doc: Document, source: string, options: MarkdownRenderOptions = {}): HTMLElement {
  const root = doc.createElement("div"); root.className = "markdown-body";
  const tokens = lexMarkdown(source);
  const attributes = options.spans ? prepareAttributes(source, tokens, options.spans) : null;
  function safeLink(value: unknown): string | null {
    if (typeof value !== "string" || /[\u0000-\u0020\u007f]/u.test(value)) return null;
    try { const url = new URL(value, doc.baseURI); return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null; }
    catch { return null; }
  }
  /** 表示する文字を入れる。文字は常に textContent で入れ、HTML として解釈しない。 */
  function setText(element: HTMLElement, token: Token, text: string): void {
    if (attributes) appendAttributedText(doc, element, text, attributes.positions.get(token), attributes.categories);
    else element.textContent = text;
  }
  function render(tokens: Token[], parent: HTMLElement): void {
    for (const token of tokens) {
      let element: HTMLElement | null = null;
      switch (token.type) {
        case "space": case "def": continue;
        // 記事のタイトルが h2 なので、本文の見出しは h3 から始める（# は h3、## は h4 …、h6 まで）。
        case "heading": element = doc.createElement(`h${Math.min(6, token.depth + 2)}`); render(token.tokens ?? [], element); break;
        case "paragraph": element = doc.createElement("p"); render(token.tokens ?? [], element); break;
        case "blockquote": element = doc.createElement("blockquote"); render(token.tokens ?? [], element); break;
        case "list": {
          element = doc.createElement(token.ordered ? "ol" : "ul");
          if (token.ordered && typeof token.start === "number") (element as HTMLOListElement).start = token.start;
          for (const item of token.items) { const li = doc.createElement("li"); render(item.tokens, li); element.append(li); }
          break;
        }
        case "table": {
          element = doc.createElement("table");
          const head = doc.createElement("thead"), header = doc.createElement("tr");
          for (const cell of token.header) { const th = doc.createElement("th"); render(cell.tokens ?? [], th); header.append(th); }
          head.append(header); element.append(head);
          const body = doc.createElement("tbody");
          for (const row of token.rows) { const tr = doc.createElement("tr"); for (const cell of row) { const td = doc.createElement("td"); render(cell.tokens ?? [], td); tr.append(td); } body.append(tr); }
          element.append(body); break;
        }
        case "code": { const pre = doc.createElement("pre"); const code = doc.createElement("code"); setText(code, token, token.text); pre.append(code); element = pre; break; }
        case "hr": element = doc.createElement("hr"); break;
        case "strong": element = doc.createElement("strong"); render(token.tokens ?? [], element); break;
        case "em": element = doc.createElement("em"); render(token.tokens ?? [], element); break;
        case "del": element = doc.createElement("del"); render(token.tokens ?? [], element); break;
        case "link": {
          const href = safeLink(token.href);
          element = doc.createElement(href ? "a" : "span");
          if (href) { const anchor = element as HTMLAnchorElement; anchor.href = href; anchor.rel = "noopener noreferrer nofollow"; }
          render(token.tokens ?? [], element); break;
        }
        case "image": element = doc.createElement("span"); setText(element, token, token.text); break;
        case "codespan": element = doc.createElement("code"); setText(element, token, token.text); break;
        case "br": element = doc.createElement("br"); break;
        // 表示する文字は位置の対応付けと同じ関数で決める（数値文字参照だけを文字に直し、ほかの「&」は本文のまま表示する）。
        case "text": element = doc.createElement("span"); if (token.tokens) render(token.tokens, element); else setText(element, token, leafText(token) ?? ""); break;
        case "escape": case "html": element = doc.createElement("span"); setText(element, token, token.text); break;
        default: element = doc.createElement("span"); setText(element, token, token.raw); break;
      }
      parent.append(element);
    }
  }
  render(tokens, root);
  return root;
}
