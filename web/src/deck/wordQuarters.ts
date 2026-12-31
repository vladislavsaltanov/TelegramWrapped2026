import type { WordCount } from "@tgwrapped/contracts";

export interface MonthlyTopLike {
  month: string;
  words: readonly WordCount[];
}

export interface QuarterTopWords {
  /** 0 = Jan–Mar, 1 = Apr–Jun, 2 = Jul–Sep, 3 = Oct–Dec. */
  quarter: 0 | 1 | 2 | 3;
  words: WordCount[];
}

export const QUARTER_COUNT = 4;
export const QUARTER_WORD_LIMIT = 10;

/**
 * Collapses the per-month top words into four quarter buckets
 * (1–3, 4–6, 7–9, 10–12 month). Words are summed across the quarter's months
 * and the strongest ones are kept, so the slide always shows four rows instead
 * of stopping at the first four months.
 */
export function groupMonthlyTopByQuarter(
  entries: readonly MonthlyTopLike[] | undefined,
  limit: number = QUARTER_WORD_LIMIT,
): QuarterTopWords[] {
  const buckets: Array<Map<string, { word: string; count: number }>> =
    Array.from({ length: QUARTER_COUNT }, () => new Map());
  for (const entry of entries ?? []) {
    const match = /^\d{4}-(\d{2})$/.exec(entry.month);
    if (!match) continue;
    const month = Number(match[1]);
    if (!Number.isFinite(month) || month < 1 || month > 12) continue;
    const quarter = Math.floor((month - 1) / 3) as 0 | 1 | 2 | 3;
    const bucket = buckets[quarter];
    if (!bucket) continue;
    for (const item of entry.words) {
      const key = item.w.toLowerCase().replace(/ё/g, "е");
      const existing = bucket.get(key);
      if (existing) {
        existing.count += item.c;
      } else {
        bucket.set(key, { word: item.w, count: item.c });
      }
    }
  }
  const max = Math.max(1, Math.min(20, Math.round(limit)));
  return buckets.map((bucket, index) => ({
    quarter: index as 0 | 1 | 2 | 3,
    words: [...bucket.values()]
      .sort(
        (a, b) =>
          b.count - a.count || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0),
      )
      .slice(0, max)
      .map((item) => ({ w: item.word, c: item.count })),
  }));
}
