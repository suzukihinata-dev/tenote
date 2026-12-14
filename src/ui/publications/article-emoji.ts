/** 記事 ID から決まる絵文字と背景色。カードのサムネイルや記事ページで使う。 */

// 中立的な絵文字だけ。国旗・宗教・人物（肌の色）・手のしぐさ・武器・不快なものは入れない。
// 異体字セレクタや ZWJ 列が要るものも避け、どの環境でも1文字で表示できるものにする。
export const ARTICLE_EMOJIS: readonly string[] = [
  "🌱", "🌿", "🍀", "🌸", "🌻", "🌲", "🍁", "🌾", "🌵", "🍄",
  "🍎", "🍊", "🍋", "🍇", "🍓", "🍑", "🍞", "🍵", "🍪", "🥕",
  "🐱", "🐶", "🐰", "🐻", "🐢", "🐟", "🦊", "🐝", "🦉", "🐧",
  "📚", "📝", "🔭", "🧭", "💡", "🔑", "🎨", "🎧", "⏰", "🧩",
  "🌙", "⭐", "🌅", "🌈", "🗻", "🌊", "🍂", "🪴", "🧵", "🎈",
];

// tenote の配色（淡い緑・砂色・淡いテラコッタ）の範囲の淡い色。
export const ARTICLE_BACKGROUNDS: readonly string[] = [
  "#e4eddc", "#eef0d8", "#f3ead7", "#f6e3d3", "#f2dcd2", "#e3ebe6", "#ece6d8", "#dfe9df",
];

/** FNV-1a 32bit。同じ文字列には常に同じ値を返す。 */
function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash >>> 0;
}

export function articleEmoji(id: string): { emoji: string; background: string } {
  const hash = fnv1a(id);
  // 絵文字と背景色は別のビットから選ぶ（上位は絵文字、下位は色）。さらに混ぜて偏りを減らす。
  const mixed = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0;
  return { emoji: ARTICLE_EMOJIS[mixed % ARTICLE_EMOJIS.length]!, background: ARTICLE_BACKGROUNDS[(hash >>> 5) % ARTICLE_BACKGROUNDS.length]! };
}
