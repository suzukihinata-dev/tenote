import type { TenoteDocument } from "../contracts/document.ts";

const kinds = new Set(["typed", "ime", "pasted", "unknown"]);
const speeds = new Set(["slow", "medium", "fast", "unknown"]);

/** UTC の日付時刻として解釈でき、存在しない日付を正規化していないことを確認する。 */
function isUtcTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]00:00)$/.exec(value);
  if (!match) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 19) === match[1];
}

export function isDocument(value: unknown): value is TenoteDocument {
  if (typeof value !== "object" || value === null) return false;
  const doc = value as Record<string, unknown>;
  if (typeof doc.id !== "string" || !doc.id || typeof doc.title !== "string" || typeof doc.text !== "string" ||
      !isUtcTimestamp(doc.updatedAt) || !Array.isArray(doc.spans)) return false;
  const text = doc.text;
  const ranges: { start: number; end: number }[] = [];
  const valid = doc.spans.every((span: unknown) => {
    if (typeof span !== "object" || span === null) return false;
    const part = span as Record<string, unknown>;
    if (typeof part.start !== "number" || typeof part.end !== "number" || !Number.isInteger(part.start) ||
        !Number.isInteger(part.end) || part.start < 0 || part.start >= part.end || part.end > text.length ||
        typeof part.kind !== "string" || !kinds.has(part.kind) || typeof part.speed !== "string" || !speeds.has(part.speed) ||
        (part.kind !== "typed" && part.kind !== "ime" && part.speed !== "unknown")) return false;
    ranges.push({ start: part.start, end: part.end });
    return true;
  });
  ranges.sort((a, b) => a.start - b.start);
  return valid && ranges.every((range, index) => index === 0 || ranges[index - 1].end <= range.start);
}

