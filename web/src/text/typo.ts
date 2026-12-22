import { thresholds } from "@tgwrapped/contracts";
import { isNormalizedStopWord } from "./stopwords.ts";
import { isNumericToken } from "./tokenize.ts";
import { codePointLength } from "./unicode.ts";

export interface TypoGluerOptions {
  maxRareWords?: number;
  timeLimitMs?: number;
  now?: () => number;
}

export interface TypoGlueResult {
  /** Rare normalized word -> frequent normalized word. */
  map: Map<string, string>;
  rareConsidered: number;
  skippedForTime: boolean;
}

function deletionVariants(word: string): string[] {
  if (word.length <= 1) return [];
  const variants: string[] = [];
  let astral = false;
  for (let index = 0; index < word.length; index += 1) {
    const code = word.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      astral = true;
      break;
    }
  }
  if (!astral) {
    for (let index = 0; index < word.length; index += 1) {
      variants.push(word.slice(0, index) + word.slice(index + 1));
    }
    return variants;
  }
  const chars = [...word];
  if (chars.length <= 1) return [];
  for (let index = 0; index < chars.length; index += 1) {
    variants.push(
      chars.slice(0, index).join("") + chars.slice(index + 1).join(""),
    );
  }
  return variants;
}

/** Deleted-letter index: every word is keyed by itself and its 1-deletion variants. */
export function createDeletionIndex(
  words: Iterable<string>,
): Map<string, string | string[]> {
  const index = new Map<string, string | string[]>();
  const add = (key: string, word: string): void => {
    const bucket = index.get(key);
    if (bucket === undefined) {
      index.set(key, word);
    } else if (typeof bucket === "string") {
      if (bucket !== word) index.set(key, [bucket, word]);
    } else if (!bucket.includes(word)) {
      bucket.push(word);
    }
  };
  for (const word of words) {
    add(word, word);
    for (const variant of deletionVariants(word)) {
      add(variant, word);
    }
  }
  return index;
}

/** Exactly one letter substitution, insertion or deletion. */
export function isOneEditApart(left: string, right: string): boolean {
  if (left === right) return false;
  const a = [...left];
  const b = [...right];
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let mismatches = 0;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) {
        mismatches += 1;
        if (mismatches > 1) return false;
      }
    }
    return mismatches === 1;
  }
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else if (skipped) {
      return false;
    } else {
      skipped = true;
      j += 1;
    }
  }
  return true;
}

/** Finds words at one letter distance from `word` using a deletion index. */
export function lookupOneEdit(
  word: string,
  index: ReadonlyMap<string, string | readonly string[]>,
): string[] {
  const candidates = new Set<string>();
  const keys = [word, ...deletionVariants(word)];
  const add = (candidate: string): void => {
    if (candidate !== word) candidates.add(candidate);
  };
  for (const key of keys) {
    const bucket = index.get(key);
    if (bucket === undefined) continue;
    if (typeof bucket === "string") add(bucket);
    else for (const candidate of bucket) add(candidate);
  }
  const matches: string[] = [];
  for (const candidate of candidates) {
    if (isOneEditApart(word, candidate)) matches.push(candidate);
  }
  return matches;
}

/**
 * Typo gluing per CATEGORIES_SPEC §4.4: rare words (<=2 uses, length >=6) are
 * glued to frequent words (>=10 uses) at one letter distance. The rare-word
 * budget (20k) is the primary limit; the worker time limit is an emergency
 * exit only.
 */
export function buildTypoGluer(
  counts: ReadonlyMap<string, number>,
  options: TypoGluerOptions = {},
): TypoGlueResult {
  const maxRareWords = options.maxRareWords ?? thresholds.text.typoMaxRareWords;
  const timeLimitMs = options.timeLimitMs ?? thresholds.text.workerTimeLimitMs;
  const now = options.now ?? Date.now;
  const rareMaxCount = thresholds.text.typoRareMaxCount;
  const minLength = thresholds.text.typoMinLength;
  const frequentMinCount = thresholds.text.typoFrequentMinCount;
  const maxDistance = thresholds.text.typoMaxLetterDistance;

  const map = new Map<string, string>();
  if (maxDistance < 1 || maxRareWords <= 0) {
    return { map, rareConsidered: 0, skippedForTime: false };
  }

  const frequentWords: string[] = [];
  for (const [word, count] of counts) {
    if (count < frequentMinCount) continue;
    if (isNumericToken(word) || isNormalizedStopWord(word)) continue;
    frequentWords.push(word);
  }
  if (frequentWords.length === 0) {
    return { map, rareConsidered: 0, skippedForTime: false };
  }
  const frequentSet = new Set(frequentWords);
  const index = createDeletionIndex(frequentWords);

  const rareWords: Array<{ word: string; count: number }> = [];
  for (const [word, count] of counts) {
    if (count > rareMaxCount) continue;
    if (count >= frequentMinCount) continue;
    if (codePointLength(word) < minLength) continue;
    if (isNumericToken(word) || isNormalizedStopWord(word)) continue;
    if (frequentSet.has(word)) continue;
    rareWords.push({ word, count });
  }
  rareWords.sort(
    (a, b) =>
      b.count - a.count || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0),
  );
  const limited = rareWords.slice(0, maxRareWords);

  const started = now();
  let rareConsidered = 0;
  let skippedForTime = false;
  for (const rare of limited) {
    if (now() - started > timeLimitMs) {
      skippedForTime = true;
      break;
    }
    rareConsidered += 1;
    const matches = lookupOneEdit(rare.word, index);
    if (matches.length === 0) continue;
    let best: string | null = null;
    let bestCount = -1;
    for (const candidate of matches) {
      const candidateCount = counts.get(candidate) ?? 0;
      if (candidateCount < frequentMinCount) continue;
      if (
        candidateCount > bestCount ||
        (candidateCount === bestCount && best !== null && candidate < best)
      ) {
        best = candidate;
        bestCount = candidateCount;
      }
    }
    if (best !== null) map.set(rare.word, best);
  }

  return { map, rareConsidered, skippedForTime };
}
