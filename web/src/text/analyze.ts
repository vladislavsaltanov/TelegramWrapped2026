import { thresholds } from "@tgwrapped/contracts";
import { WordCache } from "./cache.ts";
import { isLaughterWord } from "./noise.ts";
import { tokenizeWords } from "./tokenize.ts";

const defaultCache = new WordCache();

export interface AnalyzeTextOptions {
  /** Stem tokens (default false: normalized words only). */
  stem?: boolean;
  /** Shared word cache; defaults to the module cache. */
  cache?: WordCache;
}

/**
 * Normalized analysis tokens: length >= minTopWordLength, no stop words, no
 * pure numbers; optionally Snowball-stemmed. Words as written are available
 * through tokenizeWords.
 */
export function analyzeText(text: string, opts?: AnalyzeTextOptions): string[] {
  const stem = opts?.stem ?? false;
  const cache = opts?.cache ?? defaultCache;
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  const result: string[] = [];
  for (const raw of tokenizeWords(text)) {
    const info = cache.get(raw);
    if (info.numeric && excludeNumeric) continue;
    if (info.length < minLength) continue;
    if (info.stop) continue;
    if (isLaughterWord(info.norm)) continue;
    result.push(stem ? cache.stemOf(info) : info.norm);
  }
  return result;
}
