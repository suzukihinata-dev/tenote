import type { InputKind, SpeedBand } from "../../contracts/document.ts";
import { SPEED_INTERVAL_MS } from "../../core/input-speed.ts";

/** 表示上の区分。直接入力だけは速度で分け、それ以外は速度も不明として示す。 */
export type AttributeCategory = "typed-fast" | "typed-medium" | "typed-slow" | "typed-unknown" |
  "ime-fast" | "ime-medium" | "ime-slow" | "ime-unknown" | "pasted" | "source-unknown";

export interface AttributeCategoryDefinition {
  category: AttributeCategory;
  /** 範囲の前に付ける文字。色が識別できなくても、この文字で区分を確認できる。 */
  label: string;
  color: string;
  /** 凡例に示す意味。 */
  description: string;
}

const { fastUpper, mediumUpper, pause } = SPEED_INTERVAL_MS;
const direct = "キーボードから1文字ずつ直接入力した文字で、前の直接入力から";
const ime = "日本語変換で確定した範囲。前の変換確定から今回の確定までの時間を今回観測した文字キー数で割った値";

// 暫定の配色。判定の境界値とは独立して変更できる。区分の並びは凡例の順序でもある。
export const attributeCategories: readonly AttributeCategoryDefinition[] = [
  { category: "typed-fast", label: "直接入力・速度：速い", color: "#1d4ed8", description: `${direct} ${fastUpper} ms 未満` },
  { category: "typed-medium", label: "直接入力・速度：普通", color: "#166534", description: `${direct} ${fastUpper} ms 以上 ${mediumUpper} ms 未満` },
  { category: "typed-slow", label: "直接入力・速度：遅い", color: "#92400e", description: `${direct} ${mediumUpper} ms 以上 ${pause} ms 未満` },
  { category: "typed-unknown", label: "直接入力・速度：不明", color: "#4b5563",
    description: `直接入力した文字で速度を測れなかったもの。文書の最初の文字、${pause} ms 以上あけて入力した文字、貼り付け・日本語変換・削除・元に戻すなどの操作の直後の文字` },
  { category: "ime-fast", label: "日本語変換・速度：速い", color: "#1d4ed8", description: `${ime}が ${fastUpper} ms 未満` },
  { category: "ime-medium", label: "日本語変換・速度：普通", color: "#166534", description: `${ime}が ${fastUpper} ms 以上 ${mediumUpper} ms 未満` },
  { category: "ime-slow", label: "日本語変換・速度：遅い", color: "#92400e", description: `${ime}が ${mediumUpper} ms 以上 ${pause} ms 未満` },
  { category: "ime-unknown", label: "日本語変換・速度：不明", color: "#4b5563", description: `最初の変換、${pause} ms 以上の中断、文字キー数を取得できない場合、貼り付け・削除などの操作直後の変換` },
  { category: "pasted", label: "貼り付け・速度：不明", color: "#4b5563", description: "貼り付けで入力した文字。貼り付けは速度を測らない" },
  { category: "source-unknown", label: "入力元不明・速度：不明", color: "#4b5563",
    description: "どう入力されたか特定できなかった文字や入力属性のない文字。入力元や速度を推測しない" },
];
const byCategory = new Map(attributeCategories.map(definition => [definition.category, definition]));
const typedCategories: Record<SpeedBand, AttributeCategory> = {
  fast: "typed-fast", medium: "typed-medium", slow: "typed-slow", unknown: "typed-unknown",
};
const imeCategories: Record<SpeedBand, AttributeCategory> = {
  fast: "ime-fast", medium: "ime-medium", slow: "ime-slow", unknown: "ime-unknown",
};

/** 定義にない組合せ（貼り付けや入力元不明に速度が付くなど）は、速度を測れていないとして扱う。 */
export function findAttributeCategory(kind: InputKind, speed: SpeedBand): AttributeCategoryDefinition {
  if (kind === "typed") return byCategory.get(typedCategories[speed])!;
  if (kind === "ime") return byCategory.get(imeCategories[speed])!;
  return byCategory.get(kind === "pasted" ? "pasted" : "source-unknown")!;
}

/** 表示の限界。画面に常に示す説明。 */
export const attributeLimits: readonly string[] = [
  "表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。",
  "人が書いたか、AI が生成したかを判定するものではありません。",
  "以前に保存した日本語変換の色は、当時の計算方法による場合があります。",
];
