import { marked, type Token } from "marked";

/** Markdown を許可した DOM 要素だけで描画する。生 HTML は文字列として扱う。 */
export function renderMarkdown(doc: Document, source: string): HTMLElement {
  const root = doc.createElement("div"); root.className = "markdown-body";
  function safeLink(value: unknown): string | null {
    if (typeof value !== "string" || /[\u0000-\u0020\u007f]/u.test(value)) return null;
    try { const url = new URL(value, doc.baseURI); return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null; }
    catch { return null; }
  }
  function render(tokens: Token[], parent: HTMLElement): void {
    for (const token of tokens) {
      let element: HTMLElement | null = null;
      switch (token.type) {
        case "space": case "def": continue;
        case "heading": element = doc.createElement(`h${Math.min(6, Math.max(2, token.depth + 1))}`); render(token.tokens ?? [], element); break;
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
        case "code": { const pre = doc.createElement("pre"); const code = doc.createElement("code"); code.textContent = token.text; pre.append(code); element = pre; break; }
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
        case "image": element = doc.createElement("span"); element.textContent = token.text; break;
        case "codespan": element = doc.createElement("code"); element.textContent = token.text; break;
        case "br": element = doc.createElement("br"); break;
        case "text": element = doc.createElement("span"); if (token.tokens) render(token.tokens, element); else element.textContent = token.text; break;
        case "escape": case "html": element = doc.createElement("span"); element.textContent = token.text; break;
        default: element = doc.createElement("span"); element.textContent = token.raw; break;
      }
      parent.append(element);
    }
  }
  render(marked.lexer(source), root);
  return root;
}
