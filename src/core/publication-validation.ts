import type { PublicProfile } from "../contracts/publication.ts";

/** タグは見た目の揺れを抑え、入力順を保って重複を取り除く。 */
export function normalizeTags(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 10) return null;
  const tags: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    const tag = entry.normalize("NFKC").trim();
    if (!tag || Array.from(tag).length > 30 || /[\u0000-\u001f\u007f]/u.test(tag)) return null;
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** 自己紹介と表示名だけが公開対象。ログイン名や秘密情報は含めない。 */
export function validPublicProfile(value: unknown): value is PublicProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const profile = value as Record<string, unknown>;
  return Object.keys(profile).length === 2 && typeof profile.displayName === "string" &&
    Array.from(profile.displayName.trim()).length <= 50 && !/[\u0000-\u001f\u007f]/u.test(profile.displayName) &&
    typeof profile.bio === "string" && Array.from(profile.bio).length <= 500 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(profile.bio);
}
