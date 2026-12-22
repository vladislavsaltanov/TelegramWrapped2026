import type { WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { analyzeText } from "../../text/analyze.ts";
import { WordCache } from "../../text/cache.ts";
import {
  addMonthsClamped,
  addNameTokens,
  dominantSurface,
  isExcludedName,
  isInPeriod,
  resolveYear,
  yearPeriod,
} from "./util.ts";
import { eligibleSurfaceTokens } from "./words.ts";

export interface WordLifecycleOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
}

export interface WordLifecycleResult {
  born: WordCount[];
  died: WordCount[];
}

interface LifecycleStat {
  count: number;
  authors: Set<string>;
  firstDay: string;
  firstHalfCount: number;
  lastMonthsCount: number;
}

function increment(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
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
  const halfEnd = addMonthsClamped(period.from, 6);
  const lastMonthsStart = addMonthsClamped(
    `${period.to.slice(0, 7)}-01`,
    -(cfg.diedLastMonths - 1),
  );

  const stats = new Map<string, LifecycleStat>();
  const surfaceByStem = new Map<string, Map<string, number>>();
  const nameNorms = new Set<string>();
  const nameStems = new Set<string>();
  addNameTokens(pass1.meta.chatName, nameNorms, nameStems);
  for (const name of options.names ?? []) {
    addNameTokens(name, nameNorms, nameStems);
  }

  for (const message of messages) {
    if (!isInPeriod(message.day, period)) continue;
    addNameTokens(message.authorName, nameNorms, nameStems);
    const stems = analyzeText(message.text, { stem: true });
    for (const stem of stems) {
      let stat = stats.get(stem);
      if (stat === undefined) {
        stat = {
          count: 0,
          authors: new Set(),
          firstDay: message.day,
          firstHalfCount: 0,
          lastMonthsCount: 0,
        };
        stats.set(stem, stat);
      }
      stat.count += 1;
      stat.authors.add(message.authorId);
      if (message.day < stat.firstDay) stat.firstDay = message.day;
      if (message.day < halfEnd) stat.firstHalfCount += 1;
      if (message.day >= lastMonthsStart) stat.lastMonthsCount += 1;
    }
    for (const token of eligibleSurfaceTokens(message.text, cache)) {
      let surfaces = surfaceByStem.get(token.stem);
      if (surfaces === undefined) {
        surfaces = new Map();
        surfaceByStem.set(token.stem, surfaces);
      }
      increment(surfaces, token.raw);
    }
  }

  const born: WordCount[] = [];
  const died: WordCount[] = [];
  for (const [stem, stat] of stats) {
    const word = dominantSurface(surfaceByStem.get(stem)) || stem;
    if (isExcludedName(word, stem, nameNorms, nameStems)) continue;
    if (
      stat.firstDay >= bornEnd &&
      stat.count >= cfg.minCount &&
      stat.authors.size >= cfg.minAuthors
    ) {
      born.push({ w: word, c: stat.count });
    }
    if (
      stat.firstHalfCount >= cfg.diedFirstHalfMinCount &&
      stat.lastMonthsCount <= cfg.diedLastMonthsMaxCount
    ) {
      died.push({ w: word, c: stat.count });
    }
  }
  const compare = (a: WordCount, b: WordCount): number =>
    b.c - a.c || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0);
  born.sort(compare);
  died.sort(compare);
  return { born, died };
}
