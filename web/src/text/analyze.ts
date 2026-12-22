import { thresholds } from "@tgwrapped/contracts";
import { WordCache } from "./cache.ts";
import { isNormalizedStopWord } from "./stopwords.ts";
import { tokenizeWords } from "./tokenize.ts";

const defaultCache = new WordCache();

export interface AnalyzeTextOptions {
  /** Stem tokens (default false: normalized words only). */
  stem?: boolean;
}

/**
 * Normalized analysis tokens: length >= minTopWordLength, no stop words, no
 * pure numbers; optionally Snowball-stemmed. Words as written are available
 * through tokenizeWords.
 */
export function analyzeText(text: string, opts?: AnalyzeTextOptions): string[] {
  const stem = opts?.stem ?? false;
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  const result: string[] = [];
  for (const raw of tokenizeWords(text)) {
    const info = defaultCache.get(raw);
    if (info.numeric && excludeNumeric) continue;
    if ([...info.norm].length < minLength) continue;
    if (isNormalizedStopWord(info.norm)) continue;
    result.push(stem ? defaultCache.stem(info.norm) : info.norm);
  }
  return result;
}
