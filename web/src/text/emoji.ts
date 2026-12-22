const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

/** Extracts emoji graphemes (ZWJ sequences and modifiers stay one grapheme). */
export function extractEmoji(text: string): string[] {
  if (!PICTOGRAPHIC_RE.test(text)) return [];
  const emoji: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (PICTOGRAPHIC_RE.test(segment)) emoji.push(segment);
  }
  return emoji;
}
