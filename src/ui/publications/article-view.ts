import type { TextSpan } from "../../contracts/document.ts";
import { createAttributeToggle, type AttributeToggle } from "../editor/attribute-toggle.ts";
import type { AttributeColorStorage } from "../editor/attribute-preference.ts";
import { renderMarkdown } from "./markdown-view.ts";

export interface ReaderText {
  text: string;
  spans: readonly TextSpan[];
}

export interface ReaderBody {
  /** 右上の切り替え（と色付きのときの凡例・「詳しく」）と、本文をまとめた要素。 */
  element: HTMLElement;
  /** 本文を描き直す。プレビューのように内容が変わる画面では、変わるたびに呼ぶ。 */
  render(data: ReaderText): void;
  toggle: AttributeToggle;
  destroy(): void;
}

export interface ReaderBodyOptions {
  storage?: AttributeColorStorage | null;
  /** 切り替えの読み上げの名前。同じ画面に別の切り替えがある場面（エディターのプレビュー）で区別する。 */
  label?: string;
}

/** 読む画面の記事のタイトル（公開記事と共有ページで同じ見た目にする）。 */
export function createArticleTitle(dom: Document, title: string): HTMLHeadingElement {
  const heading = dom.createElement("h2");
  heading.className = "article-title";
  heading.tabIndex = -1;
  heading.textContent = title.trim() || "無題の記事";
  return heading;
}

/**
 * 読む画面（公開記事・共有ページ・Markdown プレビュー）の本文。Markdown を描画したまま文字に入力の色を付け、
 * 本文の右上の切り替えで「色付き」と「単色」を切り替える。本文の下に色付きの別の表示は置かない。
 */
export function createReaderBody(dom: Document, options: ReaderBodyOptions = {}): ReaderBody {
  const element = dom.createElement("div");
  element.className = "reader-body";
  const content = dom.createElement("div");
  content.className = "reader-body__content";
  let current: ReaderText | null = null;
  const toggle = createAttributeToggle({
    context: "reader", target: content,
    source: () => current ? { text: current.text, spans: [...current.spans] } : null,
    ...(options.storage !== undefined ? { storage: options.storage } : {}),
    ...(options.label !== undefined ? { label: options.label } : {}),
  });
  element.append(toggle.element, content);
  return {
    element,
    toggle,
    render(data): void {
      current = data;
      content.replaceChildren(renderMarkdown(dom, data.text, { spans: data.spans }));
      toggle.refresh();
    },
    destroy(): void { toggle.destroy(); element.remove(); },
  };
}
