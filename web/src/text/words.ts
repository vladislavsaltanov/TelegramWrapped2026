import type { WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import { WordCache, type WordInfo } from "./cache.ts";
import { fixLayoutOrTranslit } from "./layout.ts";
import { isLaughterWord } from "./noise.ts";
import { normalizeWord } from "./normalize.ts";
import { tokenizeWords } from "./tokenize.ts";
import { buildTypoGluer } from "./typo.ts";
import { compareWeightedWords } from "./wordWeight.ts";

export interface WordSource {
  text: string;
  authorId?: string;
  day?: string;
}

export interface WordStatsOptions {
  cache?: WordCache;
  /** Stem keys for counting (default true). */
  stem?: boolean;
  excludeStopWords?: boolean;
  minLength?: number;
  excludeNumeric?: boolean;
  /** Words (normalized or raw names) excluded from stats, e.g. participant names. */
  excludeWords?: Iterable<string>;
  glueTypos?: boolean;
  applyLayoutFix?: boolean;
  timeLimitMs?: number;
  now?: () => number;
}

export interface WordStat {
  /** Counting key (stem when stem=true, otherwise normalized word). */
  key: string;
  /** Representative normalized form. */
  norm: string;
  /** Display form as written (most frequent surface). */
  word: string;
  count: number;
  authors: Set<string>;
  firstDay: string | null;
  lastDay: string | null;
}

export interface WordStatsResult {
  /** All tokens length >= 2, including stop words and numbers. */
  totalWords: number;
  /** Eligible words merged by counting key, sorted by count desc, word asc. */
  stats: WordStat[];
  topWords: WordCount[];
  /** Normalized rare word -> frequent word applied during counting. */
  typoMap: Map<string, string>;
  skippedTypoForTime: boolean;
}

interface MutableStat {
  count: number;
  authors: Set<string>;
  firstDay: string | null;
  lastDay: string | null;
  surfaces: Map<string, number>;
  norms: Map<string, number>;
}

function createStat(): MutableStat {
  return {
    count: 0,
    authors: new Set(),
    firstDay: null,
    lastDay: null,
    surfaces: new Map(),
    norms: new Map(),
  };
}

function increment(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function mergeInto(target: MutableStat, source: MutableStat): void {
  target.count += source.count;
  for (const author of source.authors) target.authors.add(author);
  if (source.firstDay !== null) {
    if (target.firstDay === null || source.firstDay < target.firstDay) {
      target.firstDay = source.firstDay;
    }
  }
  if (source.lastDay !== null) {
    if (target.lastDay === null || source.lastDay > target.lastDay) {
      target.lastDay = source.lastDay;
    }
  }
  for (const [surface, count] of source.surfaces) {
    increment(target.surfaces, surface, count);
  }
  for (const [norm, count] of source.norms) {
    increment(target.norms, norm, count);
  }
}

function dominantKey(counts: ReadonlyMap<string, number>): string {
  let best = "";
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (
      count > bestCount ||
      (count === bestCount && (best === "" || key < best))
    ) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

function normalizeExclusions(words: Iterable<string>): {
  norms: Set<string>;
  stems: Set<string>;
} {
  const norms = new Set<string>();
  const stems = new Set<string>();
  for (const word of words) {
    for (const raw of tokenizeWords(word)) {
      const norm = normalizeWord(raw);
      norms.add(norm);
    }
    const whole = normalizeWord(word);
    if (whole !== "") norms.add(whole);
  }
  const cache = new WordCache();
  for (const norm of norms) stems.add(cache.stem(norm));
  return { norms, stems };
}

function isEligible(
  info: WordInfo,
  options: {
    excludeStopWords: boolean;
    excludeNumeric: boolean;
    minLength: number;
    excludedNorms: ReadonlySet<string>;
  },
): boolean {
  if (options.excludeNumeric && info.numeric) return false;
  if (options.excludeStopWords && info.stop) return false;
  if (options.excludeStopWords && isLaughterWord(info.norm)) return false;
  if (info.length < options.minLength) return false;
  if (options.excludedNorms.has(info.norm)) return false;
  return true;
}

/**
 * Counts words over a stream of message texts with unique-word caching,
 * layout/translit correction (only to known chat words), typo gluing, optional
 * stemming, and display forms as written.
 */
export function collectWordStats(
  sources: Iterable<WordSource>,
  options: WordStatsOptions = {},
): WordStatsResult {
  const cache = options.cache ?? new WordCache();
  const stem = options.stem ?? true;
  const excludeStopWords = options.excludeStopWords ?? true;
  const excludeNumeric =
    options.excludeNumeric ?? thresholds.text.excludeNumericFromTops;
  const minLength = options.minLength ?? thresholds.text.minTopWordLength;
  const excluded = normalizeExclusions(options.excludeWords ?? []);
  const applyLayoutFix = options.applyLayoutFix ?? true;
  const glueTypos = options.glueTypos ?? true;

  let totalWords = 0;
  const normStats = new Map<string, MutableStat>();

  for (const source of sources) {
    const authorId = source.authorId;
    const day = source.day;
    for (const raw of tokenizeWords(source.text)) {
      totalWords += 1;
      const info = cache.get(raw);
      if (
        !isEligible(info, {
          excludeStopWords,
          excludeNumeric,
          minLength,
          excludedNorms: excluded.norms,
        })
      ) {
        continue;
      }
      let stat = normStats.get(info.norm);
      if (stat === undefined) {
        stat = createStat();
        normStats.set(info.norm, stat);
      }
      stat.count += 1;
      if (authorId !== undefined) stat.authors.add(authorId);
      if (day !== undefined) {
        if (stat.firstDay === null || day < stat.firstDay) stat.firstDay = day;
        if (stat.lastDay === null || day > stat.lastDay) stat.lastDay = day;
      }
      increment(stat.surfaces, raw);
      increment(stat.norms, info.norm);
    }
  }

  if (applyLayoutFix) {
    const knownCyrillic = new Set<string>();
    for (const [norm, stat] of normStats) {
      if (stat.count >= 2 && /^[а-я]+$/.test(norm)) knownCyrillic.add(norm);
    }
    for (const norm of [...normStats.keys()]) {
      if (!/^[a-z]+$/.test(norm)) continue;
      const fixed = fixLayoutOrTranslit(norm, knownCyrillic);
      if (fixed === norm) continue;
      const source = normStats.get(norm);
      const target = normStats.get(fixed);
      if (source === undefined || target === undefined) continue;
      mergeInto(target, source);
      normStats.delete(norm);
    }
  }

  let typoMap = new Map<string, string>();
  let skippedTypoForTime = false;
  if (glueTypos) {
    const counts = new Map<string, number>();
    for (const [norm, stat] of normStats) counts.set(norm, stat.count);
    const glue = buildTypoGluer(counts, {
      ...(options.timeLimitMs === undefined
        ? {}
        : { timeLimitMs: options.timeLimitMs }),
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    typoMap = glue.map;
    skippedTypoForTime = glue.skippedForTime;
    for (const [rare, frequent] of typoMap) {
      const source = normStats.get(rare);
      const target = normStats.get(frequent);
      if (source === undefined || target === undefined) continue;
      mergeInto(target, source);
      normStats.delete(rare);
    }
  }

  const merged = new Map<string, MutableStat>();
  for (const [norm, stat] of normStats) {
    const key = stem ? cache.stem(norm) : norm;
    if (excluded.stems.has(key)) continue;
    const target = merged.get(key);
    if (target === undefined) {
      merged.set(key, {
        count: stat.count,
        authors: new Set(stat.authors),
        firstDay: stat.firstDay,
        lastDay: stat.lastDay,
        surfaces: new Map(stat.surfaces),
        norms: new Map(stat.norms),
      });
    } else {
      mergeInto(target, stat);
    }
  }

  const stats: WordStat[] = [];
  for (const [key, stat] of merged) {
    stats.push({
      key,
      norm: dominantKey(stat.norms),
      word: dominantKey(stat.surfaces),
      count: stat.count,
      authors: stat.authors,
      firstDay: stat.firstDay,
      lastDay: stat.lastDay,
    });
  }
  stats.sort((a, b) =>
    compareWeightedWords({ w: a.word, c: a.count }, { w: b.word, c: b.count }),
  );

  return {
    totalWords,
    stats,
    topWords: stats.map((item) => ({ w: item.word, c: item.count })),
    typoMap,
    skippedTypoForTime,
  };
}

export interface ExtractKeysOptions {
  cache?: WordCache;
  stem?: boolean;
  excludeStopWords?: boolean;
  minLength?: number;
  excludeNumeric?: boolean;
}

/** Eligible word keys of one message, without typo gluing (e.g. "who said first"). */
export function extractWordKeys(
  text: string,
  options: ExtractKeysOptions = {},
): string[] {
  const cache = options.cache ?? new WordCache();
  const stem = options.stem ?? true;
  const excludeStopWords = options.excludeStopWords ?? true;
  const excludeNumeric =
    options.excludeNumeric ?? thresholds.text.excludeNumericFromTops;
  const minLength = options.minLength ?? thresholds.text.minTopWordLength;
  const keys: string[] = [];
  const excludedNorms = new Set<string>();
  for (const raw of tokenizeWords(text)) {
    const info = cache.get(raw);
    if (
      !isEligible(info, {
        excludeStopWords,
        excludeNumeric,
        minLength,
        excludedNorms,
      })
    ) {
      continue;
    }
    keys.push(stem ? cache.stemOf(info) : info.norm);
  }
  return keys;
}
