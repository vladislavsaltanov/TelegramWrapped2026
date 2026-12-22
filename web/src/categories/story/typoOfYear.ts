import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import { normalizeWord } from "../../text/normalize.ts";
import { isStopWord } from "../../text/stopwords.ts";
import { tokenizeWords } from "../../text/tokenize.ts";
import { createDeletionIndex, lookupOneEdit } from "../../text/typo.ts";
import {
  addNameTokens,
  dominantSurface,
  isExcludedName,
  isInPeriod,
  resolveYear,
  yearPeriod,
} from "./util.ts";

export interface TypoOfYearOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
}

export interface TypoOfYearResult {
  /** Distorted form as written (most frequent surface). */
  typo: string;
  /** Frequent word as written (most frequent surface). */
  correct: string;
  typoKey: string;
  correctKey: string;
  repeatCount: number;
  correctCount: number;
  authors: number;
}

interface WordNormStat {
  count: number;
  authors: Set<string>;
  surfaces: Map<string, number>;
}

function increment(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function codePointLength(word: string): number {
  return [...word].length;
}

/**
 * CATEGORIES_SPEC §6.6: a distortion of a frequent word (length >=6, one
 * letter) repeated >=5 times by >=2 authors. Computed on normalized words
 * before typo gluing.
 */
export function findTypoOfYear(
  pass1: Pass1Result,
  messages: Iterable<MessageRecord>,
  options: TypoOfYearOptions = {},
): TypoOfYearResult | null {
  const year = resolveYear(pass1, options.year);
  const period = yearPeriod(year);
  const cache = options.cache ?? new WordCache();
  const cfg = thresholds.typoOfYear;
  const frequentMinCount = thresholds.text.typoFrequentMinCount;
  const minVariantLength = Math.max(1, cfg.minLength - 1);

  const stats = new Map<string, WordNormStat>();
  const nameNorms = new Set<string>();
  const nameStems = new Set<string>();
  addNameTokens(pass1.meta.chatName, nameNorms, nameStems);
  for (const name of options.names ?? []) {
    addNameTokens(name, nameNorms, nameStems);
  }

  for (const message of messages) {
    if (!isInPeriod(message.day, period)) continue;
    addNameTokens(message.authorName, nameNorms, nameStems);
    for (const raw of tokenizeWords(message.text)) {
      const info = cache.get(raw);
      if (info.numeric) continue;
      if (isStopWord(info.norm)) continue;
      if (codePointLength(info.norm) < minVariantLength) continue;
      let stat = stats.get(info.norm);
      if (stat === undefined) {
        stat = { count: 0, authors: new Set(), surfaces: new Map() };
        stats.set(info.norm, stat);
      }
      stat.count += 1;
      stat.authors.add(message.authorId);
      increment(stat.surfaces, raw);
    }
  }

  const frequent: string[] = [];
  for (const [norm, stat] of stats) {
    if (stat.count < frequentMinCount) continue;
    if (codePointLength(norm) < cfg.minLength) continue;
    const display = dominantSurface(stat.surfaces);
    if (isExcludedName(display, norm, nameNorms, nameStems)) continue;
    frequent.push(norm);
  }
  if (frequent.length === 0) return null;
  const frequentSet = new Set(frequent);
  const index = createDeletionIndex(frequent);

  interface Candidate {
    typoKey: string;
    correctKey: string;
    repeatCount: number;
    correctCount: number;
    authors: number;
    typo: string;
    correct: string;
  }
  const candidates: Candidate[] = [];
  for (const [norm, stat] of stats) {
    if (frequentSet.has(norm)) continue;
    if (stat.count < cfg.minRepeat) continue;
    if (stat.authors.size < cfg.minAuthors) continue;
    const typo = dominantSurface(stat.surfaces);
    if (isExcludedName(typo, norm, nameNorms, nameStems)) continue;
    const matches = lookupOneEdit(norm, index);
    if (matches.length === 0) continue;
    let bestCorrect: string | null = null;
    let bestCount = -1;
    for (const correct of matches) {
      const correctStat = stats.get(correct);
      if (correctStat === undefined) continue;
      if (correctStat.count <= stat.count) continue;
      if (
        correctStat.count > bestCount ||
        (correctStat.count === bestCount &&
          bestCorrect !== null &&
          correct < bestCorrect)
      ) {
        bestCorrect = correct;
        bestCount = correctStat.count;
      }
    }
    if (bestCorrect === null) continue;
    const correctStat = stats.get(bestCorrect);
    if (correctStat === undefined) continue;
    candidates.push({
      typoKey: norm,
      correctKey: bestCorrect,
      repeatCount: stat.count,
      correctCount: correctStat.count,
      authors: stat.authors.size,
      typo,
      correct: dominantSurface(correctStat.surfaces) || bestCorrect,
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) =>
      b.repeatCount - a.repeatCount ||
      b.authors - a.authors ||
      b.correctCount - a.correctCount ||
      (a.typo < b.typo ? -1 : a.typo > b.typo ? 1 : 0),
  );
  const winner = candidates[0];
  if (winner === undefined) return null;
  return winner;
}

export function normalizeForTypo(raw: string): string {
  return normalizeWord(raw);
}
