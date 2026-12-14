import type { InputKind, SpeedBand } from "../../contracts/document.ts";
import { SPEED_INTERVAL_MS } from "../../core/input-speed.ts";

/** 表示上の区分。直接入力と日本語変換は速度で分け、それ以外は速度も不明として示す。 */
export type AttributeCategory = "typed-fast" | "typed-medium" | "typed-slow" | "typed-unknown" |
  "ime-fast" | "ime-medium" | "ime-slow" | "ime-unknown" | "pasted" | "source-unknown";

/**
 * 見た目の区分。速度（速い・普通・遅い）は文字色で、貼り付けは背景のハイライトと下線で示す。
 * 速度や入力元を測れなかった文字には色を付けない。入力元（直接入力か日本語変換か）の違いは色では示さず、
 * 「詳しく」の文字で確かめられるようにする。
 */
export type AttributeTone = "fast" | "medium" | "slow" | "pasted" | "none";

export interface AttributeCategoryDefinition {
  category: AttributeCategory;
  /** 範囲の前に付ける文字。色が識別できなくても、この文字で区分を確認できる。 */
  label: string;
  /** 見た目の区分。色は区分ごとではなく、見た目の区分から決まる。 */
  tone: AttributeTone;
  /** 凡例に示す意味。 */
  description: string;
}

export interface AttributeToneDefinition {
  tone: AttributeTone;
  /** 凡例に示す名前。 */
  label: string;
  /** 文字色。null は色を付けず、本文の色のままにする。 */
  color: string | null;
  /** 背景のハイライト。 */
  background: string | null;
  /** 下線の色。 */
  underline: string | null;
}

/** 本文の文字色。貼り付けの文字は、ハイライトの上でもこの色で読めるようにする。 */
export const ATTRIBUTE_TEXT_COLOR = "#263832";

// 暫定の配色。判定の境界値とは独立して変更できる。並びは凡例の順序でもある。
// 描画は CSS のクラス（attr--fast など）で行うため、同じ値を src/styles/global.css の CSS 変数にも書く。
// 2か所の値が食い違わないことは単体テスト（tests/attribute-legend.test.ts）で確かめる。
export const attributeTones: readonly AttributeToneDefinition[] = [
  { tone: "fast", label: "速い", color: "#1d4ed8", background: null, underline: null },
  { tone: "medium", label: "普通", color: "#166534", background: null, underline: null },
  { tone: "slow", label: "遅い", color: "#92400e", background: null, underline: null },
  { tone: "pasted", label: "貼り付け", color: ATTRIBUTE_TEXT_COLOR, background: "#fde68a", underline: "#b45309" },
  { tone: "none", label: "色なし", color: null, background: null, underline: null },
];

const { fastUpper, mediumUpper, pause } = SPEED_INTERVAL_MS;
const direct = "キーボードから1文字ずつ直接入力した文字で、前の直接入力から";
const ime = "日本語変換で確定した範囲。変換中の最初と最後の文字キーの時間差をキー間隔の数で割った平均";

// 区分の並びは「詳しく」の凡例の順序でもある。
export const attributeCategories: readonly AttributeCategoryDefinition[] = [
  { category: "typed-fast", label: "直接入力・速度：速い", tone: "fast", description: `${direct} ${fastUpper} ms 未満` },
  { category: "typed-medium", label: "直接入力・速度：普通", tone: "medium", description: `${direct} ${fastUpper} ms 以上 ${mediumUpper} ms 未満` },
  { category: "typed-slow", label: "直接入力・速度：遅い", tone: "slow", description: `${direct} ${mediumUpper} ms 以上 ${pause} ms 未満` },
  { category: "typed-unknown", label: "直接入力・速度：不明", tone: "none",
    description: `直接入力した文字で速度を測れなかったもの。記事の最初の文字、${pause} ms 以上あけて入力した文字、貼り付け・日本語変換・削除・元に戻すなどの操作の直後の文字` },
  { category: "ime-fast", label: "日本語変換・速度：速い", tone: "fast", description: `${ime}が ${fastUpper} ms 未満` },
  { category: "ime-medium", label: "日本語変換・速度：普通", tone: "medium", description: `${ime}が ${fastUpper} ms 以上 ${mediumUpper} ms 未満` },
  { category: "ime-slow", label: "日本語変換・速度：遅い", tone: "slow", description: `${ime}が ${mediumUpper} ms 以上 ${pause} ms 未満` },
  { category: "ime-unknown", label: "日本語変換・速度：不明", tone: "none", description: `文字キーが2回未満、${pause} ms 以上の中断、またはキー情報を取得できない場合` },
  { category: "pasted", label: "貼り付け・速度：不明", tone: "pasted", description: "貼り付けで入力した文字。貼り付けは速度を測らない" },
  { category: "source-unknown", label: "入力元不明・速度：不明", tone: "none",
    description: "どう入力されたか特定できなかった文字や入力属性のない文字。入力元や速度を推測しない" },
];
const byCategory = new Map(attributeCategories.map(definition => [definition.category, definition]));
const byTone = new Map(attributeTones.map(definition => [definition.tone, definition]));
const typedCategories: Record<SpeedBand, AttributeCategory> = {
  fast: "typed-fast", medium: "typed-medium", slow: "typed-slow", unknown: "typed-unknown",
};
const imeCategories: Record<SpeedBand, AttributeCategory> = {
  fast: "ime-fast", medium: "ime-medium", slow: "ime-slow", unknown: "ime-unknown",
};

/**
 * 定義にない組合せ（貼り付けや入力元不明に速度が付くなど）は、速度を測れていないとして扱う。
 * 保存先から届いた想定外の速度の値でも例外にせず、速度不明として示す。
 */
export function findAttributeCategory(kind: InputKind, speed: SpeedBand): AttributeCategoryDefinition {
  if (kind === "typed") return byCategory.get(typedCategories[speed]) ?? byCategory.get("typed-unknown")!;
  if (kind === "ime") return byCategory.get(imeCategories[speed]) ?? byCategory.get("ime-unknown")!;
  return byCategory.get(kind === "pasted" ? "pasted" : "source-unknown")!;
}

export function findAttributeTone(tone: AttributeTone): AttributeToneDefinition {
  return byTone.get(tone)!;
}

/** 範囲の文字に付けるクラス。色は祖先が data-attribute-colors="on" のときだけ付く（src/styles/global.css）。 */
export function attributeToneClass(tone: AttributeTone): string {
  return `attr attr--${tone}`;
}

/** 表示の限界。「詳しく」の最初に示す説明。 */
export const attributeLimits: readonly string[] = [
  "表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。",
  "人が書いたか、AI が生成したかを判定するものではありません。",
  "以前に保存した日本語変換の色は、当時の計算方法による場合があります。",
];

/** 色付きのときにトグルの近くへ出す1行の凡例の注記。 */
export const ATTRIBUTE_COLOR_NOTE = "色は入力の様子を示すもので、執筆者や AI 不使用の証明ではありません。";
/** 色なしの意味。1行の凡例では短く示す。 */
export const ATTRIBUTE_NONE_NOTE = "色なし＝測定できなかった文字";
