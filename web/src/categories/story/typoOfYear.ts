import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import type { WordCache } from "../../text/cache.ts";
import { normalizeWord } from "../../text/normalize.ts";
import { createDeletionIndex, lookupOneEdit } from "../../text/typo.ts";
import { codePointLength } from "../../text/unicode.ts";
import { distinctAuthors, type StoryScan, scanStory } from "./scan.ts";
import { isExcludedName, resolveYear, yearPeriod } from "./util.ts";

export interface TypoOfYearOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
  scan?: StoryScan;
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
  const _period = yearPeriod(year);
  const cfg = thresholds.typoOfYear;
  const frequentMinCount = thresholds.text.typoFrequentMinCount;
  const minVariantLength = Math.max(1, cfg.minLength - 1);
  const scan =
    options.scan ??
    scanStory(pass1, messages, {
      year,
      names: options.names,
      cache: options.cache,
    });
  const { words, nameNorms, nameStems } = scan;

  const frequent: string[] = [];
  for (let id = 0; id < words.norms.length; id += 1) {
    const norm = words.norms[id];
    if (norm === undefined) continue;
    if ((words.counts[id] ?? 0) < frequentMinCount) continue;
    if (codePointLength(norm) < cfg.minLength) continue;
    if (isExcludedName(words.surfaces[id] ?? "", norm, nameNorms, nameStems)) {
      continue;
    }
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
  for (let id = 0; id < words.norms.length; id += 1) {
    const norm = words.norms[id];
    if (norm === undefined) continue;
    if (frequentSet.has(norm)) continue;
    const count = words.counts[id] ?? 0;
    if (count < cfg.minRepeat) continue;
    const authorCount = distinctAuthors(words.authorMasks[id] ?? 0);
    if (authorCount < cfg.minAuthors) continue;
    if (codePointLength(norm) < minVariantLength) continue;
    const typo = words.surfaces[id] ?? norm;
    if (isExcludedName(typo, norm, nameNorms, nameStems)) continue;
    const matches = lookupOneEdit(norm, index);
    if (matches.length === 0) continue;
    let bestCorrect: string | null = null;
    let bestCount = -1;
    for (const correct of matches) {
      const correctId = words.ids.get(correct);
      if (correctId === undefined) continue;
      const correctCount = words.counts[correctId] ?? 0;
      if (correctCount <= count) continue;
      if (
        correctCount > bestCount ||
        (correctCount === bestCount &&
          bestCorrect !== null &&
          correct < bestCorrect)
      ) {
        bestCorrect = correct;
        bestCount = correctCount;
      }
    }
    if (bestCorrect === null) continue;
    const correctId = words.ids.get(bestCorrect);
    if (correctId === undefined) continue;
    candidates.push({
      typoKey: norm,
      correctKey: bestCorrect,
      repeatCount: count,
      correctCount: words.counts[correctId] ?? 0,
      authors: authorCount,
      typo,
      correct: words.surfaces[correctId] || bestCorrect,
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
