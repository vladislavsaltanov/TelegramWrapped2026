import type { WordCount } from "@tgwrapped/contracts";
import { normalizeWord } from "../text/index.ts";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function withYo(escaped: string): string {
  return escaped.replace(/е/g, "[её]");
}

/** Folds case, ё/е and all repeated-letter runs for tolerant name matching. */
function foldForMatch(text: string): string {
  return normalizeWord(text).replace(/(.)\1+/gu, "$1");
}

function endingPattern(variant: string): string {
  const escapedVariant = withYo(escapeRegex(variant));
  if (variant.endsWith("ая") || variant.endsWith("яя")) {
    const stem = withYo(escapeRegex(variant.slice(0, -2)));
    return `${stem}(?:ая|яя|ой|ей|ую|юю|ое|ее|ые|ие|ых|их|ым|им|ыми|ими)?`;
  }
  if (variant.endsWith("ий") || variant.endsWith("ый")) {
    const stem = withYo(escapeRegex(variant.slice(0, -2)));
    return `${stem}(?:ий|ый|ого|его|ому|ему|им|ым|ом|ем|ая|яя|ое|ее|ие|ые|их|ых|ими|ыми)?`;
  }
  const last = variant.slice(-1);
  const stem = variant.slice(0, -1);
  const escapedStem = withYo(escapeRegex(stem));
  if (last === "а") {
    return `${escapedStem}(?:а|ы|е|у|ой|ою|ам|ами|ах|к(?:а|и|е|у|ой)?|ечк(?:а|и|е|у|ой)?|очк(?:а|и|е|у|ой)?)?`;
  }
  if (last === "я") {
    return `${escapedStem}(?:я|и|е|ю|ей|ею|ую|юю|ям|ями|ях|ьк(?:а|и|е|у|ой)?|ечк(?:а|и|е|у|ой)?|очк(?:а|и|е|у|ой)?)?`;
  }
  if (last === "й") {
    return `${escapedStem}(?:й|я|ю|ем|е|и|ев|ям|ями|ях)?`;
  }
  if (last === "ь") {
    return `${escapedStem}(?:ь|я|ю|ем|е|и|ей|ям|ями|ях)?`;
  }
  if (last === "о") {
    return `${escapedStem}(?:о|а|у|ом|е|ам|ами|ах|к(?:а|и|е|у|ой)?)?`;
  }
  if (/[a-z]/i.test(last)) {
    return `${escapedVariant}(?:s|es)?`;
  }
  return `${escapedVariant}(?:а|у|ом|е|ы|ов|ам|ами|ах)?`;
}

export interface NameScrubber {
  readonly hasNames: boolean;
  matches(text: string): boolean;
  scrub(text: string, fallback: string): string;
  filterWords(words: readonly WordCount[]): WordCount[];
}

export function createNameScrubber(
  names: readonly (string | null | undefined)[],
): NameScrubber {
  const variants = new Set<string>();
  for (const raw of names) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    const parts = trimmed.split(/[^\p{L}\p{N}]+/u);
    for (const part of parts) {
      if (part.length < 2) continue;
      const normalized = foldForMatch(part);
      if (normalized.length >= 2) variants.add(normalized);
    }
  }
  const patterns: RegExp[] = [];
  for (const variant of variants) {
    try {
      patterns.push(
        new RegExp(`(?<![\\p{L}])${endingPattern(variant)}(?![\\p{L}])`, "iu"),
      );
    } catch {
      // Ignore variants that cannot form a valid Unicode pattern.
    }
  }
  const hasNames = patterns.length > 0;

  const matches = (text: string): boolean => {
    if (!hasNames || text.length === 0) return false;
    const folded = foldForMatch(text);
    for (const pattern of patterns) {
      if (pattern.test(folded)) return true;
    }
    return false;
  };

  const scrub = (text: string, fallback: string): string => {
    if (!hasNames || text.length === 0) return text;
    let changed = false;
    const replaced = text.replace(/[\p{L}\p{N}]+/gu, (token) => {
      if (!matches(token)) return token;
      changed = true;
      return "";
    });
    if (!changed) return text;
    const out = replaced
      .replace(/\s+/g, " ")
      .replace(/\s+([,.!?;:])/g, "$1")
      .trim();
    const letters = out.match(/\p{L}/gu)?.length ?? 0;
    if (letters < 2) return fallback;
    return out;
  };

  const filterWords = (words: readonly WordCount[]): WordCount[] => {
    if (!hasNames) return words.map((word) => ({ ...word }));
    return words
      .filter((word) => !matches(word.w))
      .map((word) => ({ w: word.w, c: word.c }));
  };

  return { hasNames, matches, scrub, filterWords };
}
