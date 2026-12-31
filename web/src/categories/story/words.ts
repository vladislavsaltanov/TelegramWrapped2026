import { thresholds } from "@tgwrapped/contracts";
import type { WordCache } from "../../text/cache.ts";
import { isLaughterWord } from "../../text/noise.ts";
import { forEachWord } from "../../text/tokenize.ts";

export interface SurfaceToken {
  /** Token as written in the message. */
  raw: string;
  norm: string;
  stem: string;
}

/** Streams eligible tokens without allocating an array of token objects. */
export function forEachEligibleSurfaceToken(
  text: string,
  cache: WordCache,
  visit: (raw: string, norm: string, stem: string) => void,
): void {
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  forEachWord(text, (raw) => {
    const info = cache.get(raw);
    if (info.numeric && excludeNumeric) return;
    if (info.length < minLength) return;
    if (info.stop) return;
    if (isLaughterWord(info.norm)) return;
    visit(raw, info.norm, cache.stemOf(info));
  });
}

/**
 * Eligible tokens with both the stem and the as-written surface form.
 * Filtering matches analyzeText: min length, no numbers, no stop words.
 */
export function eligibleSurfaceTokens(
  text: string,
  cache: WordCache,
): SurfaceToken[] {
  const tokens: SurfaceToken[] = [];
  forEachEligibleSurfaceToken(text, cache, (raw, norm, stem) => {
    tokens.push({ raw, norm, stem });
  });
  return tokens;
}
