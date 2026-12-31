import type { WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord } from "../shared/pipeline.ts";
import { WordCache } from "../text/cache.ts";
import { canonWord } from "../text/canon.ts";
import { isLaughterWord } from "../text/noise.ts";
import { forEachWord } from "../text/tokenize.ts";
import { compareWeightedWords } from "../text/wordWeight.ts";

export interface MonthlyTopEntry {
  month: string;
  words: WordCount[];
}

export interface MonthlyTopOptions {
  limit?: number;
  excludeWords?: Iterable<string>;
  cache?: WordCache;
}

/**
 * Top words per month with cross-month deduplication:
 * a word belongs to at most one month — the month where its relative share
 * (count / total eligible words in month) is highest. Months left with fewer
 * than 3 words after dedup are omitted ("топ только отдельных месяцев").
 */
export function buildMonthlyTopWords(
  messages: readonly MessageRecord[],
  year: number,
  options: MonthlyTopOptions = {},
): MonthlyTopEntry[] {
  const limit = Math.min(20, Math.max(3, Math.round(options.limit ?? 10)));
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  const cache = options.cache ?? new WordCache();

  const excludedNorms = new Set<string>();
  for (const raw of options.excludeWords ?? []) {
    for (const token of raw.split(/\s+/u)) {
      if (token) excludedNorms.add(token.toLowerCase().replace(/ё/g, "е"));
    }
  }

  const prefix = `${year}-`;
  const monthCounts = new Map<string, Map<string, number>>();
  const monthSurfaces = new Map<string, Map<string, Map<string, number>>>();
  const normCountsAll = new Map<string, number>();

  for (const message of messages) {
    if (!message.day.startsWith(prefix) || message.day.length < 10) continue;
    const month = message.day.slice(0, 7);
    let counts = monthCounts.get(month);
    let surfaces = monthSurfaces.get(month);
    forEachWord(message.text, (raw) => {
      const info = cache.get(raw);
      if (info.numeric && excludeNumeric) return;
      if (info.length < minLength || info.stop) return;
      if (isLaughterWord(info.norm)) return;
      normCountsAll.set(info.norm, (normCountsAll.get(info.norm) ?? 0) + 1);
      const group = canonWord(info.norm, normCountsAll);
      if (excludedNorms.has(info.norm) || excludedNorms.has(group)) return;

      if (!counts) {
        counts = new Map<string, number>();
        monthCounts.set(month, counts);
      }
      if (!surfaces) {
        surfaces = new Map<string, Map<string, number>>();
        monthSurfaces.set(month, surfaces);
      }
      counts.set(group, (counts.get(group) ?? 0) + 1);
      let smap = surfaces.get(group);
      if (!smap) {
        smap = new Map<string, number>();
        surfaces.set(group, smap);
      }
      smap.set(raw, (smap.get(raw) ?? 0) + 1);
    });
  }

  // Recompute groups against the final global frequency map so 25x veto is exact.
  const stableMonthCounts = new Map<string, Map<string, number>>();
  const stableSurfaces = new Map<string, Map<string, Map<string, number>>>();
  const stableTotals = new Map<string, number>();
  // Second pass over already collected tokens is avoided: merge provisional canon
  // groups that canonWord would map to the same canon with final frequencies.
  for (const [month, counts] of monthCounts) {
    const merged = new Map<string, number>();
    const mergedSurfaces = new Map<string, Map<string, number>>();
    let total = 0;
    for (const [group, count] of counts) {
      const key = canonWord(group, normCountsAll);
      merged.set(key, (merged.get(key) ?? 0) + count);
      total += count;
      const srcSurfaces = monthSurfaces.get(month)?.get(group);
      if (!srcSurfaces) continue;
      let dst = mergedSurfaces.get(key);
      if (!dst) {
        dst = new Map<string, number>();
        mergedSurfaces.set(key, dst);
      }
      for (const [surf, c] of srcSurfaces)
        dst.set(surf, (dst.get(surf) ?? 0) + c);
    }
    stableMonthCounts.set(month, merged);
    stableSurfaces.set(month, mergedSurfaces);
    stableTotals.set(month, total);
  }

  const months = [...stableMonthCounts.keys()].sort();
  // All groups that occur in at least two months must belong to only one month.
  const groupsInMonths = new Set<string>();
  for (const m of months) {
    for (const g of stableMonthCounts.get(m)?.keys() ?? [])
      groupsInMonths.add(g);
  }

  const ownerMonth = new Map<string, string>();
  for (const group of groupsInMonths) {
    let bestMonth = "";
    let bestShare = -1;
    let bestCount = -1;
    for (const month of months) {
      const count = stableMonthCounts.get(month)?.get(group) ?? 0;
      if (count <= 0) continue;
      const total = stableTotals.get(month) ?? 1;
      const share = count / Math.max(1, total);
      if (
        share > bestShare + 1e-12 ||
        (Math.abs(share - bestShare) <= 1e-12 && count > bestCount)
      ) {
        bestMonth = month;
        bestShare = share;
        bestCount = count;
      }
    }
    if (bestMonth !== "") ownerMonth.set(group, bestMonth);
  }

  const result: MonthlyTopEntry[] = [];
  for (const month of months) {
    const counts = stableMonthCounts.get(month);
    if (!counts) continue;
    const entries: Array<{ group: string; count: number; word: string }> = [];
    for (const [group, count] of counts) {
      if (ownerMonth.get(group) !== month) continue;
      const smap = stableSurfaces.get(month)?.get(group);
      let word = group;
      let best = -1;
      for (const [surf, c] of smap ?? []) {
        if (c > best || (c === best && surf < word)) {
          word = surf;
          best = c;
        }
      }
      entries.push({ group, count, word });
    }
    entries.sort((a, b) =>
      compareWeightedWords(
        { w: a.word, c: a.count },
        { w: b.word, c: b.count },
      ),
    );
    const words: WordCount[] = entries
      .slice(0, limit)
      .map((entry) => ({ w: entry.word, c: entry.count }));
    if (words.length >= 3) result.push({ month, words });
  }
  return result;
}

export interface AuthorActivity {
  msgCounts: Record<string, number>;
  wordTotals: Record<string, number>;
}

/** Per-author message counts and eligible word totals for `year` (authorId already mapped). */
export function computeYearAuthorActivity(
  messages: readonly MessageRecord[],
  year: number,
  cache: WordCache = new WordCache(),
): AuthorActivity {
  const msgCounts: Record<string, number> = {};
  const wordTotals: Record<string, number> = {};
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  for (const message of messages) {
    if (!message.day.startsWith(`${year}-`)) continue;
    msgCounts[message.authorId] = (msgCounts[message.authorId] ?? 0) + 1;
    let words = 0;
    forEachWord(message.text, (raw) => {
      const info = cache.get(raw);
      if (info.numeric && excludeNumeric) return;
      if (info.length < minLength || info.stop) return;
      words += 1;
    });
    wordTotals[message.authorId] = (wordTotals[message.authorId] ?? 0) + words;
  }
  return { msgCounts, wordTotals };
}
