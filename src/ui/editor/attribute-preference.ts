/**
 * 入力の色（色付き・単色）の初期値。ここを変えるだけで、各画面の初期値を変えられる。
 * reader は公開記事・共有ページ・Markdown プレビュー、editor はエディターの本文欄。
 * 読む画面は Markdown の見た目を優先して単色、書く画面は入力の様子を見ながら書けるよう色付きにする。
 */
export const ATTRIBUTE_COLOR_DEFAULTS = { reader: false, editor: true } as const;

export type AttributeColorContext = keyof typeof ATTRIBUTE_COLOR_DEFAULTS;

/** 選んだ状態を残す localStorage のキー。値は "on"（色付き）か "off"（単色）。 */
export const ATTRIBUTE_COLOR_STORAGE_KEYS: Readonly<Record<AttributeColorContext, string>> = {
  reader: "tenote.attributeColors.reader",
  editor: "tenote.attributeColors.editor",
};

export type AttributeColorStorage = Pick<Storage, "getItem" | "setItem">;

/** プライベートブラウズなどで localStorage に触れるだけで例外になる環境があるため、例外は外に出さない。 */
function defaultStorage(): AttributeColorStorage | null {
  try { return globalThis.localStorage ?? null; }
  catch { return null; }
}

/** 保存した状態を読む。読めない場合や想定外の値は初期値にする。 */
export function readAttributeColors(context: AttributeColorContext, storage: AttributeColorStorage | null = defaultStorage()): boolean {
  try {
    const value = storage?.getItem(ATTRIBUTE_COLOR_STORAGE_KEYS[context]);
    if (value === "on") return true;
    if (value === "off") return false;
  } catch { /* 読めない環境では初期値で動かす。 */ }
  return ATTRIBUTE_COLOR_DEFAULTS[context];
}

/** 選んだ状態を残す。書けない環境（容量超過や無効化）では、この画面の中だけで状態を保つ。 */
export function writeAttributeColors(context: AttributeColorContext, on: boolean, storage: AttributeColorStorage | null = defaultStorage()): void {
  try { storage?.setItem(ATTRIBUTE_COLOR_STORAGE_KEYS[context], on ? "on" : "off"); }
  catch { /* 保存できなくても切り替え自体は続ける。 */ }
}
