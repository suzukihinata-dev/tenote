import { Marked, type Token } from "marked";

// 公開記事・共有ページ・プレビューで同じ字句解析を使う。
// 段落の中の改行を br にし、日本語の改行が空白に変わらないようにする（GFM の breaks）。
// 既定の marked を書き換えないよう、専用の設定で作る。
const markdown = new Marked({ gfm: true, breaks: true });

/** 本文を marked のトークンに分ける。描画と位置の対応付けは、同じトークンを使う。 */
export function lexMarkdown(source: string): Token[] {
  return markdown.lexer(source);
}

/** marked が文字に直す数値文字参照（&#12354; や &#x3042;）。marked と同じ形だけを扱う。 */
const NUMERIC_REFERENCE = /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/g;
const NUMERIC_REFERENCE_AT = /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/y;

/** 数値文字参照が表す文字。marked と同じく、0・範囲外・サロゲートの参照は置換文字にする。 */
function referenceValue(decimal: string | undefined, hex: string | undefined): string {
  const code = decimal !== undefined ? Number.parseInt(decimal, 10) : Number.parseInt(hex ?? "", 16);
  if (!Number.isFinite(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
  return String.fromCodePoint(code);
}

/**
 * 文字列のトークンの表示文字。marked は数値文字参照を文字に直すとき、ほかの「&」を HTML 用の「&amp;」に置き換える。
 * この描画は文字を textContent で入れるので、そのままでは「&amp;」が見えてしまう。そこで marked が参照を直した
 * トークン（text が raw と異なるもの）だけ、raw から数値文字参照を文字に直し、ほかの文字は本文のまま表示する。
 * marked が直さないトークン（URL の文字など）は、今までどおり marked の text をそのまま表示する。
 */
function textDisplay(token: Token): string {
  const fields = token as { text?: unknown; raw?: unknown; escaped?: unknown };
  const text = String(fields.text ?? "");
  const raw = typeof fields.raw === "string" ? fields.raw : "";
  if (fields.escaped === true || text === raw || !raw.includes("&#")) return text;
  return raw.replace(NUMERIC_REFERENCE, (_whole, decimal: string | undefined, hex: string | undefined) => referenceValue(decimal, hex));
}

/**
 * トークンが画面に表示する文字。子を持つトークンや、文字を表示しないトークン（空行・定義・区切り線・改行）は null。
 * 描画（markdown-view.ts）もこの関数で表示する文字を決める。ここが食い違うと、色を付ける文字がずれる。
 */
export function leafText(token: Token): string | null {
  switch (token.type) {
    case "space": case "def": case "hr": case "br":
    case "heading": case "paragraph": case "blockquote": case "list": case "list_item": case "table":
    case "strong": case "em": case "del": case "link":
      return null;
    case "text": return token.tokens ? null : textDisplay(token);
    case "code": case "codespan": case "escape": case "html": case "image":
      return String(token.text ?? "");
    default: return typeof token.raw === "string" ? token.raw : "";
  }
}

function childTokens(token: Token): readonly Token[] {
  switch (token.type) {
    case "list": return Array.isArray(token.items) ? token.items as Token[] : [];
    case "table": {
      // 表のセルは raw を持たないため、セルの中のトークンを順にたどる。
      const cells = [...(token.header ?? []), ...(token.rows ?? []).flat()] as Array<{ tokens?: Token[] }>;
      return cells.flatMap(cell => cell.tokens ?? []);
    }
    default: {
      const tokens = (token as { tokens?: unknown }).tokens;
      return Array.isArray(tokens) ? tokens as Token[] : [];
    }
  }
}

/** marked は字句解析の前に CRLF と CR を LF にそろえる。同じ変換をし、変換後の位置から本文の位置を引けるようにする。 */
function normalizeLineBreaks(source: string): { text: string; original: number[] | null } {
  if (!source.includes("\r")) return { text: source, original: null };
  const parts: string[] = [];
  const original: number[] = [];
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    original.push(index);
    if (char === "\r") {
      parts.push("\n");
      if (source[index + 1] === "\n") index++;
    } else parts.push(char);
  }
  return { text: parts.join(""), original };
}

/** 行頭で marked が取り除く文字（引用の記号と字下げ）。 */
const isPrefix = (char: string | undefined): boolean => char === " " || char === "\t" || char === ">";
/** 空白だけの行の文字。marked はリスト項目の中の全角空白だけの行も空の行にそろえるため、空白をすべて含める。 */
const isBlank = (char: string | undefined): boolean => char !== undefined && char !== "\n" && (/\s/u.test(char) || char === ">");
/**
 * 親のトークンの記法の文字（リストの記号と番号、見出しの #、強調の * _ ~、リンクの [ <、表の | : -、引用の >、エスケープの \）と空白。
 * 前のトークンの終わりから次のトークンの始まりまでの間には、これらの文字しかない。かなや漢字などの文字は含めないので、
 * それを越えて後ろの同じ raw へは読み進めない（後ろにある同じ文字を取り違えないため）。
 */
const isSyntax = (char: string | undefined): boolean => char !== undefined && /[\s>#*+\-_~`|:.)[\]!<=\\\d]/u.test(char);
/** 表示する文字の間に挟まってよい、表示しない文字（字下げ・改行・引用の記号・エスケープの \）。 */
const isSkippable = (char: string | undefined): boolean => char === " " || char === "\t" || char === "\n" || char === ">" || char === "\\";

interface Located {
  start: number;
  end: number;
  /** raw の各文字の本文の位置。対応付けない文字（タブを展開した空白など）は -1。子を持つトークンでは作らない。 */
  positions: number[] | null;
}

/**
 * 表示する各文字が本文のどの位置にあるかを求める。結果は、文字を表示するトークンごとの位置の配列
 * （表示する文字列と同じ長さ、UTF-16 単位）。対応付けられない文字は -1 にする。
 *
 * トークンの raw を、本文の現在位置から順に照合する。marked は引用の「> 」やリストの字下げを取り除き、空白だけの行を
 * 空の行にそろえてから子を字句解析するので、行頭ではそれらの文字を飛ばして照合する。現在位置と raw の始まりの間に
 * 挟まってよいのは、空白と記法の文字だけにする（後ろにある同じ文字列へ飛ばない）。各トークンの照合はその長さに比例する
 * 時間で終わるので、長い本文でも全体の時間は本文の長さにおおむね比例する。
 * 照合できないトークンがあったときは、その後の兄弟だけ、親の範囲の中を探し直す（探し直しの走査量には上限を設ける）。
 * 想定外のトークンでも例外を出さず、見つからない文字を -1 にする（誤った位置の区分で色を付けないため）。
 */
export function mapMarkdownSource(source: string, tokens: readonly Token[] = lexMarkdown(source)): Map<Token, number[]> {
  const { text, original } = normalizeLineBreaks(source);
  const result = new Map<Token, number[]>();
  let cursor = 0;
  /** 直前のトークンを本文の中に見つけられず、現在位置がそのトークンの途中に残っている。 */
  let lost = false;
  /** 探し直しで走査してよい文字数の残り。照合できないトークンが続く本文でも、時間が本文の長さの2乗にならないようにする。 */
  let budget = text.length * 4 + 1024;

  /**
   * raw を本文の at から照合する。各行の頭では、本文の側の引用の記号と字下げを飛ばしてよく、raw の側の行頭の空白
   * （タブを展開したもの）は本文と一致しなくてよい。空白だけの行は、本文の側の空白（全角空白を含む）と引用の記号を
   * 改行までまとめて飛ばす。行の途中は1文字ずつ一致しなければならない。limit を超えては照合しない。
   */
  const matchAt = (raw: string, at: number, limit: number, record: boolean): Located | null => {
    const positions = record ? new Array<number>(raw.length).fill(-1) : null;
    let index = 0;
    let position = at;
    while (index < raw.length) {
      let lineEnd = raw.indexOf("\n", index);
      if (lineEnd < 0) lineEnd = raw.length;
      let lead = index;
      while (lead < lineEnd && (raw[lead] === " " || raw[lead] === "\t")) lead++;
      if (lead === lineEnd && lineEnd < raw.length) {
        // 空白だけの行（または空の行）。
        let skip = position;
        while (skip < limit && isBlank(text[skip])) skip++;
        if (skip >= limit || text[skip] !== "\n") return null;
        if (positions) positions[lineEnd] = skip;
        index = lineEnd + 1;
        position = skip + 1;
        continue;
      }
      const content = raw.slice(lead, lineEnd);
      let start = position;
      while (!(start + content.length <= limit && text.startsWith(content, start))) {
        if (start >= limit || !isPrefix(text[start])) return null;
        start++;
      }
      if (positions) {
        for (let offset = 0; offset < content.length; offset++) positions[lead + offset] = start + offset;
        // 行頭の空白は、本文の同じ空白に後ろからそろえて対応付ける（タブを展開した空白は対応付けない）。
        for (let rawIndex = lead - 1, textIndex = start - 1;
          rawIndex >= index && textIndex >= position && raw[rawIndex] === text[textIndex]; rawIndex--, textIndex--) {
          positions[rawIndex] = textIndex;
        }
      }
      position = start + content.length;
      index = lineEnd;
      if (index < raw.length) {
        if (position >= limit || text[position] !== "\n") return null;
        if (positions) positions[index] = position;
        index++;
        position++;
      }
    }
    return { start: at, end: position, positions };
  };

  /** 現在位置から、空白と記法の文字だけを挟んで raw が始まる位置を探す。 */
  const locate = (raw: string, from: number, limit: number, record: boolean): Located | null => {
    if (raw.length === 0) return null;
    for (let at = from; at <= limit; at++) {
      const found = matchAt(raw, at, limit, record);
      if (found) return found;
      if (at >= limit || !isSyntax(text[at])) return null;
    }
    return null;
  };

  /**
   * 前のトークンを照合できなかった後で、raw を親の範囲の中から探し直す。raw の最初の行の内容で候補を探し、そこから照合する。
   * 走査した文字数と照合の手間を budget から引き、使い切ったら探さない。
   */
  const resync = (raw: string, from: number, limit: number, record: boolean): Located | null => {
    const lineEnd = raw.indexOf("\n");
    const first = (lineEnd < 0 ? raw : raw.slice(0, lineEnd)).replace(/^[ \t]+/u, "");
    if (first.length === 0) return null;
    let searchFrom = from;
    while (budget > 0) {
      const hit = text.indexOf(first, searchFrom);
      budget -= Math.max(1, (hit < 0 ? text.length : hit + first.length) - searchFrom) + raw.length;
      if (hit < 0 || hit + first.length > limit) return null;
      const found = matchAt(raw, hit, limit, record);
      if (found) return found;
      searchFrom = hit + 1;
    }
    return null;
  };

  /** 数値文字参照が view の at から始まっていれば、その長さと表す文字を返す。 */
  const referenceAt = (view: string, at: number): { length: number; value: string } | null => {
    if (view[at] !== "&") return null;
    NUMERIC_REFERENCE_AT.lastIndex = at;
    const match = NUMERIC_REFERENCE_AT.exec(view);
    return match ? { length: match[0].length, value: referenceValue(match[1], match[2]) } : null;
  };

  /**
   * 表示する文字を view（raw か本文）の [from, to) に前から順に対応付け、表示する文字ごとの view の中の位置を返す。
   * 照合できた文字の間に挟んでよいのは、字下げ・改行・引用の記号・エスケープの \ だけにする。見つからない文字は -1 にし、
   * 照合の位置を進めない（後ろの同じ文字へ飛ばない）。インラインコードの中の改行は空白として表示されるので、空白を改行に
   * 対応付ける。decodeReferences なら、数値文字参照が表す文字を -1 にして参照を読み飛ばす。
   * whole は、raw を本文に照合できなかったトークンの表示文字を本文に直接当てるときに使う。最初の文字の前に記法の文字を
   * 挟んでよい代わりに、1文字でも見つからなければ何も対応付けない（たまたま近くにある同じ文字に当てないため）。
   */
  const align = (display: string, view: string, from: number, to: number,
    options: { whole?: boolean; decodeReferences?: boolean } = {}): { positions: number[]; next: number } => {
    const positions = new Array<number>(display.length).fill(-1);
    let next = from;
    let started = !options.whole;
    for (let index = 0; index < display.length; index++) {
      const char = display[index];
      let found = false;
      for (let at = next; at < to; at++) {
        const reference = options.decodeReferences ? referenceAt(view, at) : null;
        if (reference && display.startsWith(reference.value, index)) {
          // 数値文字参照が表す文字は、参照のどの文字にも対応付けない（本文の1文字に当たらないため不明にする）。
          index += reference.value.length - 1;
          next = at + reference.length;
          started = found = true;
          break;
        }
        const current = view[at];
        if (current === char || (char === " " && current === "\n")) {
          positions[index] = at;
          next = at + 1;
          started = found = true;
          break;
        }
        if (!(isSkippable(current) || (!started && isSyntax(current)))) break;
      }
      if (!found && options.whole) return { positions: positions.fill(-1), next: from };
    }
    return { positions, next };
  };

  /** raw の中で、表示する文字を照合する範囲と方法をトークンの種類ごとに決め、表示する文字ごとの raw の中の位置を返す。 */
  const alignInRaw = (token: Token, display: string, raw: string): number[] => {
    if (display === raw) return Array.from({ length: display.length }, (_, index) => index);
    const contiguous = (from: number, to: number): number[] | null => {
      const at = raw.slice(from, to).indexOf(display);
      return at < 0 || display.length === 0 ? null : Array.from({ length: display.length }, (_, index) => from + at + index);
    };
    switch (token.type) {
      case "codespan": {
        // 前後の ` を除いた中身。marked は改行を空白にし、両端に空白があれば1つずつ除く。
        const open = /^`+/u.exec(raw)?.[0].length ?? 0;
        const close = /`+$/u.exec(raw.slice(open))?.[0].length ?? 0;
        const inner = raw.length - open - close;
        if (display.length === inner) return Array.from({ length: inner }, (_, index) => open + index);
        if (display.length === inner - 2) return Array.from({ length: display.length }, (_, index) => open + 1 + index);
        return align(display, raw, open, raw.length - close).positions;
      }
      case "code": {
        if (token.codeBlockStyle === "indented" || !/^ {0,3}(`{3,}|~{3,})/u.test(raw)) return align(display, raw, 0, raw.length).positions;
        // 囲みのコードは、1行目（囲みの記号と言語名）と閉じる行を除いた中身だけで照合し、言語名と同じ文字に対応付けない。
        const firstLineEnd = raw.indexOf("\n");
        if (firstLineEnd < 0) return new Array<number>(display.length).fill(-1);
        const lastLineStart = raw.lastIndexOf("\n", raw.endsWith("\n") ? raw.length - 2 : raw.length) + 1;
        const end = lastLineStart > firstLineEnd && /^ {0,3}(`{3,}|~{3,})[ \t]*\n?$/u.test(raw.slice(lastLineStart)) ? lastLineStart : raw.length;
        return contiguous(firstLineEnd + 1, end) ?? align(display, raw, firstLineEnd + 1, end).positions;
      }
      case "image": {
        // 代替文字は ![ と ] の間にある。
        const open = raw.indexOf("[") + 1;
        return contiguous(open, raw.length) ?? align(display, raw, open, raw.length).positions;
      }
      case "text": return align(display, raw, 0, raw.length, { decodeReferences: true }).positions;
      default: return contiguous(0, raw.length) ?? align(display, raw, 0, raw.length).positions;
    }
  };

  const store = (token: Token, positions: readonly number[]): void => {
    result.set(token, original ? positions.map(position => position >= 0 ? original[position] : -1) : [...positions]);
  };

  const visitAll = (items: readonly Token[], end: number, loose: boolean): void => {
    for (const token of items) visit(token, end, loose);
  };

  /**
   * 表は、各行が本文の1行に当たる。marked は見出しの列より多いセルを捨てるので、行ごとに範囲を区切ってセルを照合し、
   * 捨てられたセルの文字を次の行のセルと取り違えないようにする。
   */
  const visitTable = (token: Token, located: Located): void => {
    const lines: Array<[number, number]> = [];
    for (let start = located.start; ;) {
      const newline = text.indexOf("\n", start);
      const end = newline < 0 || newline > located.end ? located.end : newline;
      lines.push([start, end]);
      if (end >= located.end) break;
      start = end + 1;
    }
    const cellTokens = (cells: unknown): Token[] =>
      Array.isArray(cells) ? (cells as Array<{ tokens?: Token[] }>).flatMap(cell => cell.tokens ?? []) : [];
    // 1行目は見出し、2行目は区切り、3行目からが本体の行。
    const { header, rows: body } = token as { header?: unknown; rows?: unknown };
    const rows = [cellTokens(header), [], ...(Array.isArray(body) ? body as unknown[] : []).map(cellTokens)];
    rows.forEach((tokens, index) => {
      const line = lines[index];
      if (tokens.length === 0) return;
      if (!line) { visitAll(tokens, located.end, true); return; }
      cursor = line[0];
      lost = false;
      visitAll(tokens, line[1], false);
    });
  };

  /**
   * トークンを本文に対応付ける。loose は、親の raw を本文の中に照合できず、範囲が親の親の終わりまで広がっていることを示す。
   * そのときは探し直しをしない（広がった範囲の中で、兄弟のトークンの文字を取り違えないため）。
   */
  const visit = (token: Token, parentEnd: number, loose: boolean): void => {
    const raw = typeof token.raw === "string" ? token.raw : "";
    const display = leafText(token);
    const children = display === null ? childTokens(token) : [];
    // 文字を表示せず子も持たないトークン（空行・定義・区切り線・改行）は探し直さない。後ろにある同じ空行や改行に一致して、
    // 現在位置が飛ぶのを防ぐ。
    const silent = display === null && children.length === 0;
    let located = locate(raw, cursor, parentEnd, display !== null);
    if (!located && lost && !loose && !silent) located = resync(raw, cursor, parentEnd, display !== null);
    if (located) {
      lost = false;
      if (display !== null) {
        const local = alignInRaw(token, display, raw);
        store(token, local.map(index => index >= 0 ? located.positions?.[index] ?? -1 : -1));
      } else if (token.type === "table") {
        visitTable(token, located);
      } else {
        cursor = located.start;
        visitAll(children, located.end, false);
      }
      // raw が照合できたトークンは、その終わりまで読み進めたことが確かなので、次はその後ろから探す。
      cursor = located.end;
      lost = false;
      return;
    }
    if (display !== null) {
      // raw の形が本文と食い違う場合（表のセルの \| やリンクの文字の \] など）は、表示する文字を本文に直接照合する。
      const { positions, next } = align(display, text, cursor, parentEnd, { whole: true, decodeReferences: token.type === "text" });
      store(token, positions);
      cursor = next;
    } else if (children.length > 0) {
      visitAll(children, parentEnd, true);
    }
    lost = true;
  };

  visitAll(tokens, text.length, false);
  return result;
}
