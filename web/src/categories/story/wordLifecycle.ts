import type { WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import { distinctAuthors, type StoryScan, scanStory } from "./scan.ts";
import {
  addMonthsClamped,
  dominantSurface,
  isExcludedName,
  resolveYear,
  yearPeriod,
} from "./util.ts";

export interface WordLifecycleOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
  scan?: StoryScan;
}

export interface WordLifecycleResult {
  born: WordCount[];
  died: WordCount[];
}

/**
 * CATEGORIES_SPEC §6.4: words born during the year (first used after the first
 * two months, >=15 uses by >=2 authors) and words that died (>=15 uses in the
 * first half, <=1 use in the last three months).
 */
export function findWordLifecycle(
  pass1: Pass1Result,
  messages: Iterable<MessageRecord>,
  options: WordLifecycleOptions = {},
): WordLifecycleResult {
  const year = resolveYear(pass1, options.year);
  const period = yearPeriod(year);
  const cache = options.cache ?? new WordCache();
  const cfg = thresholds.wordLifecycle;
  const bornEnd = addMonthsClamped(period.from, cfg.bornSkipInitialMonths);
  const scan =
    options.scan ??
    scanStory(pass1, messages, { year, names: options.names, cache });
  const {
    stems,
    surfaces,
    lifecycleCounts,
    lifecycleAuthorMasks,
    lifecycleFirstDay,
    lifecycleFirstHalf,
    lifecycleLastMonths,
    nameNorms,
    nameStems,
  } = scan;

  const born: WordCount[] = [];
  const died: WordCount[] = [];
  for (let stemId = 0; stemId < stems.length; stemId += 1) {
    const count = lifecycleCounts[stemId] ?? 0;
    if (count === 0) continue;
    const stem = stems[stemId] ?? "";
    const word = dominantSurface(surfaces[stemId]) || stem;
    if (isExcludedName(word, stem, nameNorms, nameStems)) continue;
    if (
      (lifecycleFirstDay[stemId] ?? "") >= bornEnd &&
      count >= cfg.minCount &&
      distinctAuthors(lifecycleAuthorMasks[stemId] ?? 0) >= cfg.minAuthors
    ) {
      born.push({ w: word, c: count });
    }
    if (
      (lifecycleFirstHalf[stemId] ?? 0) >= cfg.diedFirstHalfMinCount &&
      (lifecycleLastMonths[stemId] ?? 0) <= cfg.diedLastMonthsMaxCount
    ) {
      died.push({ w: word, c: count });
    }
  }
  const compare = (a: WordCount, b: WordCount): number =>
    b.c - a.c || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0);
  born.sort(compare);
  died.sort(compare);
  return { born, died };
}
