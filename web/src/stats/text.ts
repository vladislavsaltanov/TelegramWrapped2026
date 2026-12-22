import { isRecord } from "./message.ts";

export interface TextSegment {
  type: string;
  text: string;
}

const EXCLUDED_WORD_ENTITY_TYPES = new Set([
  "link",
  "text_link",
  "phone",
  "email",
]);

const WORD_RE = /[\p{L}\p{N}]+/gu;
const NUMERIC_RE = /^\p{N}+$/u;
const EMBEDDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Extracts text pieces from `text_entities` (preferred) or `text`. */
export function extractTextSegments(
  message: Record<string, unknown>,
): TextSegment[] {
  const entities = extractTextValue(message.text_entities);
  if (entities.length > 0) return entities;
  return extractTextValue(message.text);
}

function extractTextValue(value: unknown): TextSegment[] {
  if (typeof value === "string") {
    return value === "" ? [] : [{ type: "plain", text: value }];
  }
  if (!Array.isArray(value)) return [];
  const segments: TextSegment[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      if (item !== "") segments.push({ type: "plain", text: item });
      continue;
    }
    if (!isRecord(item) || typeof item.text !== "string") continue;
    if (item.text === "") continue;
    segments.push({
      type: typeof item.type === "string" ? item.type : "plain",
      text: item.text,
    });
  }
  return segments;
}

/** Full message text as stored in the export, entity markup removed. */
export function extractMessageText(message: Record<string, unknown>): string {
  return extractTextSegments(message)
    .map((segment) => segment.text)
    .join("");
}

/** Text used for word counts; link/phone/email entities are excluded. */
export function extractWordText(message: Record<string, unknown>): string {
  let text = "";
  for (const segment of extractTextSegments(message)) {
    if (EXCLUDED_WORD_ENTITY_TYPES.has(segment.type)) continue;
    text += segment.text;
  }
  return text;
}

export function tokenizeWords(
  text: string,
  minLength: number,
  excludeNumeric: boolean,
): string[] {
  const normalized = text.toLowerCase().replaceAll("ё", "е");
  const tokens: string[] = [];
  for (const match of normalized.matchAll(WORD_RE)) {
    const token = match[0];
    if ([...token].length < minLength) continue;
    if (excludeNumeric && NUMERIC_RE.test(token)) continue;
    tokens.push(token);
  }
  return tokens;
}

export function extractEmoji(text: string): string[] {
  const emoji: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (EMBEDDED_PICTOGRAPHIC_RE.test(segment)) emoji.push(segment);
  }
  return emoji;
}
