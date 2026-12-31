/**
 * Length-aware ranking for "word of the year" lists.
 *
 * Short 3-letter filler words ("ну", "вот", "как", "все", "уже") used to
 * dominate the charts over meaningful 5+ letter words with similar counts.
 * Longer words now carry more weight; the displayed count stays the real one.
 */
export function wordLengthWeight(word: string): number {
  const length = Array.from(word).length;
  if (length <= 3) return 1;
  if (length === 4) return 1.15;
  return 1.35;
}

export function weightedWordScore(word: string, count: number): number {
  return count * wordLengthWeight(word);
}

/** Comparator: weighted score desc, raw count desc, then word asc. */
export function compareWeightedWords(
  a: { w: string; c: number },
  b: { w: string; c: number },
): number {
  const scoreDiff = weightedWordScore(b.w, b.c) - weightedWordScore(a.w, a.c);
  if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
  if (b.c !== a.c) return b.c - a.c;
  return a.w < b.w ? -1 : a.w > b.w ? 1 : 0;
}
