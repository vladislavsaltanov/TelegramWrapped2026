import { thresholds } from "@tgwrapped/contracts";
import type { WordCache } from "../../text/cache.ts";
import { isNormalizedStopWord } from "../../text/stopwords.ts";
import { tokenizeWords } from "../../text/tokenize.ts";

export interface SurfaceToken {
  /** Token as written in the message. */
  raw: string;
  norm: string;
  stem: string;
}

/**
 * Eligible tokens with both the stem and the as-written surface form.
 * Filtering matches analyzeText: min length, no numbers, no stop words.
 */
export function eligibleSurfaceTokens(
  text: string,
  cache: WordCache,
): SurfaceToken[] {
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  const tokens: SurfaceToken[] = [];
  for (const raw of tokenizeWords(text)) {
    const info = cache.get(raw);
    if (info.numeric && excludeNumeric) continue;
    if ([...info.norm].length < minLength) continue;
    if (isNormalizedStopWord(info.norm)) continue;
    tokens.push({
      raw,
      norm: info.norm,
      stem: cache.stem(info.norm),
    });
  }
  return tokens;
}
