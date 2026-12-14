import assert from "node:assert/strict";
import test from "node:test";
import { leafText, lexMarkdown, mapMarkdownSource } from "../src/ui/publications/markdown-source-map.ts";

interface Leaf { type: string; text: string; positions: number[] }

/** 表示する文字を持つトークンを、描画と同じ順に並べる。 */
function leaves(source: string): Leaf[] {
  const tokens = lexMarkdown(source);
  return [...mapMarkdownSource(source, tokens)].map(([token, positions]) => ({ type: token.type, text: leafText(token) ?? "", positions }));
}

/**
 * 対応付けの共通の性質：位置の数は表示する文字数と同じ、対応付けた位置には同じ文字がある（CRLF の LF は CR の位置。
 * インラインコードの中の改行は空白として表示されるので、その空白は本文の改行の位置）、
 * 位置は本文の先頭から後ろへ進む（前の文字の位置へ戻らない）。
 */
function assertConsistent(source: string, items: Leaf[]): void {
  let last = -1;
  for (const leaf of items) {
    assert.equal(leaf.positions.length, leaf.text.length, `${leaf.type} ${JSON.stringify(leaf.text)}`);
    leaf.positions.forEach((position, index) => {
      if (position < 0) return;
      const expected = leaf.text[index];
      const actual = source[position];
      const lineBreak = actual === "\n" || actual === "\r";
      assert.ok(actual === expected || (expected === "\n" && actual === "\r") || (leaf.type === "codespan" && expected === " " && lineBreak),
        `${JSON.stringify(leaf.text)} の ${index} 文字目が本文の ${position} 文字目と異なる`);
      assert.ok(position > last, `${JSON.stringify(leaf.text)} の位置が後戻りしている`);
      last = position;
    });
  }
}

/** 本文の中の text の位置（from 以降で最初のもの）を、1文字ずつの位置の配列で返す。 */
function at(source: string, text: string, from = 0): number[] {
  const start = source.indexOf(text, from);
  assert.ok(start >= 0, `${JSON.stringify(text)} が本文にない`);
  return Array.from({ length: text.length }, (_, index) => start + index);
}

function check(source: string): Leaf[] {
  const items = leaves(source);
  assertConsistent(source, items);
  return items;
}

const find = (items: Leaf[], text: string, nth = 0): Leaf => {
  const found = items.filter(item => item.text === text)[nth];
  assert.ok(found, `${JSON.stringify(text)} を表示していない`);
  return found;
};

test("見出し（ATX と setext）の文字を、記号を除いた本文の位置に対応付ける", () => {
  const atx = "# 見出し #\n\n本文";
  let items = check(atx);
  assert.deepEqual(find(items, "見出し").positions, at(atx, "見出し"));
  assert.deepEqual(find(items, "本文").positions, at(atx, "本文"));
  const setext = "下線の見出し\n===\n\n二つ目\n---\n\n段落";
  items = check(setext);
  assert.deepEqual(find(items, "下線の見出し").positions, at(setext, "下線の見出し"));
  assert.deepEqual(find(items, "二つ目").positions, at(setext, "二つ目"));
  assert.deepEqual(find(items, "段落").positions, at(setext, "段落"));
});

test("強調・斜体・取り消し線の記号を飛ばして中の文字を対応付ける", () => {
  const source = "前 **太字** と _斜体_ と *星の斜体* と ***両方*** と ~~消し~~ 後";
  const items = check(source);
  for (const text of ["太字", "斜体", "星の斜体", "両方", "消し"]) assert.deepEqual(find(items, text).positions, at(source, text));
  // 記号の * や _ は表示しない。
  assert.equal(items.some(item => /[*_~]/.test(item.text)), false);
});

test("入れ子のリストと番号付きリストの文字を、行頭の記号と字下げを除いて対応付ける", () => {
  const source = "- 一つ目\n  - 入れ子\n    - さらに入れ子\n- 二つ目\n\n3. 三番\n4. 四番\n\n- 緩い項目\n\n  続きの段落\n- 次";
  const items = check(source);
  for (const text of ["一つ目", "入れ子", "さらに入れ子", "二つ目", "三番", "四番", "緩い項目", "続きの段落", "次"]) {
    assert.deepEqual(find(items, text).positions, at(source, text));
  }
});

test("複数行と入れ子の引用で、取り除かれた「> 」を飛ばして対応付ける", () => {
  const source = "> 一行目\n> 二行目\n>> 入れ子の引用\n\n> - 引用の中のリスト\n> - 二つ目\n\n引用の外";
  const items = check(source);
  for (const text of ["一行目", "二行目", "入れ子の引用", "引用の中のリスト", "二つ目", "引用の外"]) {
    assert.deepEqual(find(items, text).positions, at(source, text));
  }
});

test("インラインコードとコードブロック（言語名あり・字下げ）の文字を対応付け、言語名には対応付けない", () => {
  const source = "前に `code` がある\n\n```js\njs = 1;\n```\n\n    字下げの\n    コード\n\n~~~\nチルダ\n~~~";
  const items = check(source);
  assert.deepEqual(find(items, "code").positions, at(source, "code"));
  // 言語名の js ではなく、コードの行の js に対応付ける。
  assert.deepEqual(find(items, "js = 1;").positions, at(source, "js = 1;", source.indexOf("\n", source.indexOf("```js"))));
  const indented = find(items, "字下げの\nコード");
  assert.deepEqual(indented.positions, [...at(source, "字下げの"), source.indexOf("\n", source.indexOf("字下げの")), ...at(source, "コード")]);
  assert.deepEqual(find(items, "チルダ").positions, at(source, "チルダ"));
});

test("リンク（インライン・自動リンク・URL・参照）の表示文字を対応付け、URL の定義は表示しない", () => {
  const source = "[本文のリンク](https://example.com \"題\") と <https://auto.example> と https://bare.example と [参照][r]\n\n[r]: https://ref.example";
  const items = check(source);
  assert.deepEqual(find(items, "本文のリンク").positions, at(source, "本文のリンク"));
  assert.deepEqual(find(items, "https://auto.example").positions, at(source, "https://auto.example"));
  assert.deepEqual(find(items, "https://bare.example").positions, at(source, "https://bare.example"));
  assert.deepEqual(find(items, "参照").positions, at(source, "参照"));
  assert.equal(items.some(item => item.text.includes("ref.example")), false);
});

test("エスケープは記号そのものの位置に、生の HTML は文字列として元の位置に対応付ける", () => {
  const source = "\\*星\\* と <b>太字ではない</b>\n\n<div>ブロック</div>";
  const items = check(source);
  assert.deepEqual(find(items, "*", 0).positions, [1]);
  assert.deepEqual(find(items, "*", 1).positions, [source.indexOf("\\*", 2) + 1]);
  assert.deepEqual(find(items, "<b>").positions, at(source, "<b>"));
  assert.deepEqual(find(items, "太字ではない").positions, at(source, "太字ではない"));
  assert.deepEqual(find(items, "<div>ブロック</div>").positions, at(source, "<div>ブロック</div>"));
});

test("絵文字（サロゲートペア・ZWJ・国旗）と結合文字を UTF-16 単位でそのまま対応付ける", () => {
  const source = "**絵😀👩‍💻🇯🇵が**";
  const items = check(source);
  const text = "絵😀👩‍💻🇯🇵が";
  assert.deepEqual(find(items, text).positions, at(source, text));
});

test("段落の中の改行は br として表示し、前後の行を対応付ける", () => {
  const source = "一行目\n二行目  \n三行目\\\n四行目";
  const tokens = lexMarkdown(source);
  const paragraph = tokens.find(token => token.type === "paragraph");
  assert.equal((paragraph as { tokens: Array<{ type: string }> }).tokens.filter(token => token.type === "br").length, 3);
  const items = check(source);
  for (const text of ["一行目", "二行目", "三行目", "四行目"]) assert.deepEqual(find(items, text).positions, at(source, text));
});

test("CRLF の本文でも、元の本文の位置に対応付ける", () => {
  const source = "一行目\r\n二行目\r\n\r\n```\r\nコード\r\n二行目のコード\r\n```";
  const items = check(source);
  assert.deepEqual(find(items, "一行目").positions, at(source, "一行目"));
  assert.deepEqual(find(items, "二行目").positions, at(source, "二行目"));
  const code = find(items, "コード\n二行目のコード");
  // コードの中の改行は、本文の CR の位置に対応付ける。
  assert.deepEqual(code.positions, [...at(source, "コード"), source.indexOf("\r", source.indexOf("コード")), ...at(source, "二行目のコード")]);
});

test("表のセルの文字を、区切りの記号を除いて対応付ける", () => {
  const source = "| 名前 | 値 |\n| --- | --- |\n| りんご | 赤 |";
  const items = check(source);
  for (const text of ["名前", "値", "りんご", "赤"]) assert.deepEqual(find(items, text).positions, at(source, text));
});

test("本文にない表示文字は対応付けず、範囲の外の同じ文字にも対応付けない", () => {
  // インラインコードの中の改行は空白として表示される。その空白は元の改行に対応付け、後ろの本物の空白や文字には対応付けない。
  const source = "`前\n後`";
  assert.deepEqual(find(check(source), "前 後").positions, [1, 2, 3]);
  const trailing = "`日\nう `";
  assert.deepEqual(find(check(trailing), "日 う ").positions, [1, 2, 3, 4]);
  // 引用の中の文字は、引用の後ろにある同じ文字ではなく、引用の中の位置に対応付ける。
  const repeated = "> 同じ\n\n同じ";
  const items = check(repeated);
  assert.deepEqual(find(items, "同じ", 0).positions, at(repeated, "同じ"));
  assert.deepEqual(find(items, "同じ", 1).positions, at(repeated, "同じ", 3));
});

test("数値文字参照が表す文字は対応付けず、後ろの同じ文字にずらさない。ほかの「&」は本文のまま表示する", () => {
  // 参照が表す「あ」は本文の1文字に当たらないので -1。後ろの2つの「あ」は、それぞれ本文の同じ位置に対応付ける。
  assert.deepEqual(leaves("&#x3042;ああ"), [{ type: "text", text: "あああ", positions: [-1, 8, 9] }]);
  assert.deepEqual(leaves("&#26085;本日"), [{ type: "text", text: "日本日", positions: [-1, 8, 9] }]);
  // marked は参照のある文の「&」を「&amp;」にするが、表示は本文の「&」のままにし、本文の「&」に対応付ける。
  const ampersand = "塩&胡椒 &#x3042;";
  assert.deepEqual(leaves(ampersand), [{ type: "text", text: "塩&胡椒 あ", positions: [0, 1, 2, 3, 4, -1] }]);
  assert.deepEqual(leaves("&#0;と&#x110000;").map(leaf => leaf.text), ["�と�"]);
  // インラインコードの中の参照は文字に直さない（marked と同じ）。
  assert.deepEqual(leaves("`&#x3042;`"), [{ type: "codespan", text: "&#x3042;", positions: at("`&#x3042;`", "&#x3042;") }]);
});

test("リスト項目の空行に字下げの空白や全角空白があっても、後ろの空行に飛ばずに各段落を対応付ける", () => {
  // marked は項目の中の空白だけの行を空の行にそろえる。空行のトークンが後ろの空行に一致すると、後の段落がずれる。
  for (const blank of ["  ", "　", " \t ", ""]) {
    const source = `- 一つ目の段落\n${blank}\n  二つ目の段落\n\n  三つ目の段落\n- 次の項目`;
    const items = check(source);
    for (const text of ["一つ目の段落", "二つ目の段落", "三つ目の段落", "次の項目"]) {
      assert.deepEqual(find(items, text).positions, at(source, text), `${JSON.stringify(blank)} の ${text}`);
    }
  }
  const ordered = "1. 手順の説明\n   \n   注意書き\n\n   補足\n2. 次の手順";
  const items = check(ordered);
  for (const text of ["手順の説明", "注意書き", "補足", "次の手順"]) assert.deepEqual(find(items, text).positions, at(ordered, text));
  // リスト項目の中の引用の空行。
  const quoted = "- > 一\n  >\n  > 二\n\n  三";
  const quotedItems = check(quoted);
  for (const text of ["一", "二", "三"]) assert.deepEqual(find(quotedItems, text).positions, at(quoted, text));
});

test("引用の中の改行・怠惰な継続行・タブ・リストで、後ろの同じ文字に対応付けない", () => {
  // 引用の中の br の raw は「\n 」で、本文の「\n>  」とは一致しない。後ろの継続行の「\n 」に飛ばない。
  const br = ">;\n>  本\n 本";
  assert.deepEqual(check(br).filter(leaf => leaf.text === "本").map(leaf => leaf.positions), [[6], [9]]);
  // 「>」のない継続行も、引用の中の同じ段落として対応付ける。
  const lazy = "> あ\n> い\n>\n> あ\nい";
  assert.deepEqual(check(lazy).map(leaf => leaf.positions), [[2], [6], [12], [14]]);
  // 引用の記号の後のタブは空白に展開される。展開された空白は対応付けず、文字は本文の同じ位置に対応付ける。
  const tab = ">\tい い";
  assert.deepEqual(find(check(tab), "  い い").positions, [-1, -1, 2, 3, 4]);
  // 引用の中のリストで、1つ目の項目のコードを2つ目の項目の同じ文字に対応付けない。
  const nested = "> - `あ\n>   い`\n> - あ い";
  const nestedItems = check(nested);
  assert.deepEqual(find(nestedItems, "あ い", 0).positions, [5, 6, 11]);
  assert.deepEqual(find(nestedItems, "あ い", 1).positions, at(nested, "あ い", 14));
});

test("引用の中・リストの記号の行・入れ子のリストの囲みコードで、コードの文字を言語名に対応付けない", () => {
  const list = "- ```日本\n  日本\n  ```";
  assert.deepEqual(find(check(list), "日本").positions, [10, 11]);
  const quote = "> ```js\n> js\n> ```";
  assert.deepEqual(find(check(quote), "js").positions, [10, 11]);
  assert.deepEqual(find(check(">>```語\n>>語"), "語").positions, [9]);
  const multiline = "> ```js\n> js = 1;\n> js = 2;\n> ```";
  const lines = find(check(multiline), "js = 1;\njs = 2;");
  assert.deepEqual(lines.positions, [...at(multiline, "js = 1;"), multiline.indexOf("\n", 8), ...at(multiline, "js = 2;")]);
  const nested = "- 外\n  - 内\n\n    ```js\n    js = 1;\n    js = 2;\n    ```";
  const nestedCode = find(check(nested), "js = 1;\njs = 2;");
  assert.deepEqual(nestedCode.positions, [...at(nested, "js = 1;"), nested.indexOf("\n", nested.indexOf("js = 1;")), ...at(nested, "js = 2;")]);
  // リストの説明の後の囲みコードと、最上位の囲みコードも同じ規則で対応付ける。
  const after = "1. 実行する:\n   ```bash\n   sh build.sh\n   ```";
  assert.deepEqual(find(check(after), "sh build.sh").positions, at(after, "sh build.sh", after.indexOf("\n", after.indexOf("```bash"))));
});

/**
 * 「双子」による検査。かなと漢字を出現ごとに異なる文字（CJK 統合漢字拡張 A）に置き換えた双子の本文では、
 * 表示する文字が本文に1回しか現れないので、その位置が正解になる。元の本文の対応付けは、-1 か正解のどちらかでなければならない。
 */
function twinMistakes(source: string): { compared: number; wrong: string[]; missed: number } {
  let next = 0x3400;
  const twin = Array.from(source, char => /[ぁ-ゖァ-ヺ一-鿿]/u.test(char) ? String.fromCharCode(next++) : char).join("");
  const original = leaves(source);
  const reference = leaves(twin);
  assert.deepEqual(reference.map(leaf => leaf.type), original.map(leaf => leaf.type), "双子の本文の構造が変わった");
  const result = { compared: 0, wrong: [] as string[], missed: 0 };
  reference.forEach((leaf, leafIndex) => {
    for (let index = 0; index < leaf.text.length; index++) {
      const code = leaf.text.charCodeAt(index);
      if (code < 0x3400 || code >= next) continue;
      result.compared++;
      const truth = twin.indexOf(leaf.text[index]);
      const mapped = original[leafIndex].positions[index];
      if (mapped < 0) result.missed++;
      else if (mapped !== truth) result.wrong.push(`${original[leafIndex].text}[${index}] → ${mapped}（正しくは ${truth}）`);
    }
  });
  return result;
}

test("双子の本文で確かめると、どの記法でも後ろや前の同じ文字に取り違えない", () => {
  const samples = [
    "# 見出し\n\n本文の段落\n二行目\n\n> 引用の一行目\n> 引用の二行目\n>> 入れ子\n\n- 項目\n  - 入れ子の項目\n\n1. 番号\n2. 番号",
    "- 一つ目の段落\n  \n  二つ目の段落\n\n  三つ目の段落\n- 次の項目",
    "- 一つ目の段落\n　\n  二つ目の段落\n\n  三つ目の段落",
    "> 引用の中の段落\n続きの行\n\n> 次の段落\n> - 引用の中の項目\n>   続き\n> - 次の項目",
    "前に **強調の中** と _斜体_ と ~~消し~~ と [リンクの文字](https://example.com) と `コードの文字` がある",
    "- ```日本\n  日本\n  ```\n\n> ```語\n> 語\n> ```",
    "| 見出し | 値 |\n| --- | :-: |\n| りんご | 赤い |\n| みかん | 黄色 |",
    "&#x3042;あい &#26085;日本 & 記号\n\n`日\n本 `と\n\n> - `あ\n>   い`\n> - あ い",
    "見出し\n===\n\n本文\n---\n\n    字下げのコード\n    二行目\n\n段落の改行  \n次の行\\\n最後の行",
  ];
  for (const source of samples) {
    const result = twinMistakes(source);
    assert.ok(result.compared > 0);
    assert.deepEqual(result.wrong, [], JSON.stringify(source));
    assert.equal(result.missed, 0, `${JSON.stringify(source)} で対応付けられない文字がある`);
  }
  // よく使う記法を組み合わせた本文を、決まった種の乱数で作って確かめる。
  let seed = 20261214;
  const random = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const words = ["今日", "雨", "晴れ", "日記", "は", "た"];
  const inline = (): string => Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
    pick([() => pick(words), () => `**${pick(words)}**`, () => `\`${pick(words)}\``, () => `[${pick(words)}](https://e.example)`,
      () => `&#x3042;${pick(words)}`, () => " "])()).join("");
  const block = (depth: number): string => {
    const shape = random();
    if (shape < 0.35 || depth > 1) return `${inline()}${random() < 0.3 ? `\n${inline()}` : ""}`;
    if (shape < 0.55) return block(depth + 1).split("\n").map(line => `> ${line}`).join("\n");
    if (shape < 0.85) {
      const blank = pick(["", "  ", "　"]);
      return `- ${inline()}${random() < 0.5 ? `\n${blank}\n${block(depth + 1).split("\n").map(line => `  ${line}`).join("\n")}` : ""}\n- ${inline()}`;
    }
    return `\`\`\`${pick(["", "日記", "js"])}\n${pick(words)}\n${pick(words)}\n\`\`\``;
  };
  let wrong = 0;
  for (let count = 0; count < 300; count++) {
    const source = Array.from({ length: 1 + Math.floor(random() * 4) }, () => block(0)).join("\n\n");
    const result = twinMistakes(source);
    wrong += result.wrong.length;
    assert.deepEqual(result.wrong, [], JSON.stringify(source));
  }
  assert.equal(wrong, 0);
});

test("長い引用やリストでも、対応付けの時間は本文の長さにおおむね比例する", () => {
  // 引用の中の段落の raw は「> 」が除かれていて本文と一致しない。そのたびに引用の終わりまで探すと、時間が長さの2乗で伸びる
  // （この長さで、以前の実装は約 0.9 秒かかった。今は約 20 ms）。
  const quote = Array.from({ length: 8000 }, (_, index) => `> 第${index}段落の一行目です。\n> 二行目です。`).join("\n>\n");
  // 1つのリスト項目の中で、字下げの空白だけの行で区切った段落が続く本文（以前の実装は約 0.25 秒）。
  const item = `- ${Array.from({ length: 8000 }, (_, index) => `第${index}段落です。`).join("\n  \n  ")}`;
  for (const source of [quote, item]) {
    const tokens = lexMarkdown(source);
    mapMarkdownSource(source, tokens);
    const started = performance.now();
    const map = mapMarkdownSource(source, tokens);
    const elapsed = performance.now() - started;
    assert.ok(source.length > 120000);
    // 遅い環境でも収まるよう、今の実装の 10 倍以上の余裕を持たせた上限にする。
    assert.ok(elapsed < 300, `${source.length} 文字で ${Math.round(elapsed)} ms`);
    // 最後の段落も、本文の同じ位置に対応付けている。
    const last = [...map].filter(([token]) => token.type === "text").at(-1)!;
    assert.equal(last[1].at(-1), source.length - 1);
  }
});

test("空の本文やトークンが想定外でも例外を出さない", () => {
  assert.deepEqual(leaves(""), []);
  const source = "本文";
  const map = mapMarkdownSource(source, [{ type: "unknown-extension", raw: "本文" }, { type: "text", raw: "ない", text: "ない" }]);
  const items = [...map.values()];
  assert.deepEqual(items[0], [0, 1]);
  assert.deepEqual(items[1], [-1, -1]);
});
