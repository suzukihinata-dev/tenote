import { Marked, type Token } from "marked";

// サーバー（公開フィードの API）とブラウザー（模擬 API）で同じ抜粋を作るための純粋な関数。
// 描画用の設定とは独立した marked を使い、UI 層に依存しない。
const markdown = new Marked({ gfm: true, breaks: true });
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const DEFAULT_LIMIT = 140;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
  hellip: "…", mdash: "—", ndash: "–", copy: "©", reg: "®", trade: "™", yen: "¥", euro: "€", pound: "£", cent: "¢",
  laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", times: "×", divide: "÷",
  deg: "°", plusmn: "±", larr: "←", rarr: "→", uarr: "↑", darr: "↓", sect: "§", para: "¶", dagger: "†", prime: "′"
};

/** 文字参照を文字に直す。未知の参照はそのまま残す。 */
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#[Xx]([A-Fa-f0-9]{1,6})|([A-Za-z]+));/g, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name !== undefined) return NAMED_ENTITIES[name] ?? whole;
    const code = decimal !== undefined ? Number.parseInt(decimal, 10) : Number.parseInt(hex ?? "", 16);
    if (!Number.isFinite(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
    return String.fromCodePoint(code);
  });
}

const BLOCK_TAGS = "address|article|aside|blockquote|br|caption|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul";
const BLOCK_TAG = new RegExp(`<\\/?(?:${BLOCK_TAGS})(?![\\w-])[^>"']*(?:"[^"]*"|'[^']*')*[^>"']*>`, "gi");
const ANY_TAG = /<\/?[A-Za-z][^>"']*(?:"[^"]*"|'[^']*')*[^>"']*>|<!--[\s\S]*?-->/g;

/** 生の HTML のタグを除く。script・style は中身ごと捨て、ブロック系のタグは空白にして隣の文字がくっつかないようにする。 */
function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(BLOCK_TAG, " ")
    .replace(ANY_TAG, "");
}

/** トークンの中の平文を集める。ブロックの区切りは空白にする。 */
function plain(tokens: readonly Token[]): string {
  let out = "";
  for (const token of tokens) {
    const item = token as Token & { text?: unknown; tokens?: Token[]; items?: Token[]; header?: Array<{ tokens: Token[] }>; rows?: Array<Array<{ tokens: Token[] }>> };
    switch (item.type) {
      case "space": case "def": case "hr": case "br": out += " "; break;
      case "escape": case "codespan": out += String(item.text ?? ""); break;
      case "code": out += String(item.text ?? "") + " "; break;
      case "image": out += String(item.text ?? ""); break;
      case "html": out += stripHtml(String(item.text ?? "")); break;
      case "list": out += plain(item.items ?? []) + " "; break;
      case "table": {
        const cells = [...(item.header ?? []), ...(item.rows ?? []).flat()];
        out += cells.map(cell => plain(cell.tokens) + " ").join("");
        break;
      }
      // 入れ子のリストなど、ブロックとして使われた text は続くトークンとの間に空白を置く
      case "text": out += item.tokens ? plain(item.tokens) + " " : decodeEntities(String(item.text ?? "")); break;
      default:
        if (item.tokens) out += plain(item.tokens);
        else out += decodeEntities(String(item.text ?? ""));
        // 見出し・段落・引用などのブロックは次の文字との間に空白を置く
        if (item.type !== "strong" && item.type !== "em" && item.type !== "del" && item.type !== "link") out += " ";
    }
  }
  return out;
}

/**
 * Markdown の記号を除いた平文から抜粋を作る。limit 書記素を超えたら切って「…」を付ける。
 * truncatedSource は、呼び出し側が元の本文を途中で切って渡したとき。その場合は limit 以下でも「…」を付ける。
 */
export function createExcerpt(markdownText: string, options: { limit?: number; truncatedSource?: boolean } = {}): string {
  const limit = options.limit ?? DEFAULT_LIMIT;
  let text: string;
  try {
    text = plain(markdown.lexer(markdownText)).replace(/\s+/gu, " ").trim();
  } catch {
    // 深く入れ子にした引用などで字句解析が失敗しても、公開記事の取得は止めない。記号を除いた単純な切り出しに戻す。
    text = markdownText.replace(/[<>#*_`~\[\]()|]/g, " ").replace(/\s+/gu, " ").trim();
  }
  const graphemes = Array.from(segmenter.segment(text), part => part.segment);
  if (graphemes.length > limit) return graphemes.slice(0, limit).join("") + "…";
  return options.truncatedSource && text ? text + "…" : text;
}
