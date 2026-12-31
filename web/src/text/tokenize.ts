import { stripWordNoise } from "./noise.ts";

const WORD_CHAR_RE = /^[\p{L}\p{N}]$/u;
const NUMERIC_RE = /^\p{N}+$/u;
const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;

// Unique token strings shared across passes: repeated words are matched
// without allocating a fresh substring for every occurrence.
const internBuckets = new Map<number, string | string[]>();

function isAsciiOrCyrillicWordCode(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0x0410 && code <= 0x044f) ||
    code === 0x0401 ||
    code === 0x0451
  );
}

function isWordCodePointAt(text: string, index: number): number {
  const code = text.charCodeAt(index);
  if (isAsciiOrCyrillicWordCode(code)) return 1;
  if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
    const next = text.charCodeAt(index + 1);
    if (next >= 0xdc00 && next <= 0xdfff) {
      const codePoint = (code - 0xd800) * 0x400 + (next - 0xdc00) + 0x10000;
      return WORD_CHAR_RE.test(String.fromCodePoint(codePoint)) ? 2 : 0;
    }
  }
  if (code < 0x80) return 0;
  return WORD_CHAR_RE.test(String.fromCharCode(code)) ? 1 : 0;
}

function sameString(
  candidate: string,
  text: string,
  start: number,
  end: number,
): boolean {
  if (candidate.length !== end - start) return false;
  for (let index = 0; index < candidate.length; index += 1) {
    if (candidate.charCodeAt(index) !== text.charCodeAt(start + index)) {
      return false;
    }
  }
  return true;
}

function internToken(
  text: string,
  start: number,
  end: number,
  hash: number,
): string {
  const bucket = internBuckets.get(hash);
  if (bucket !== undefined) {
    if (typeof bucket === "string") {
      if (sameString(bucket, text, start, end)) return bucket;
    } else {
      for (const candidate of bucket) {
        if (sameString(candidate, text, start, end)) return candidate;
      }
    }
  }
  const token = text.slice(start, end);
  if (bucket === undefined) internBuckets.set(hash, token);
  else if (typeof bucket === "string") internBuckets.set(hash, [bucket, token]);
  else bucket.push(token);
  return token;
}

/**
 * Streams words as written: tokens of Unicode letters/digits, at least 2
 * characters. Case, ё and stretched letters are preserved; callers normalize.
 */
export function forEachWord(
  text: string,
  visit: (token: string) => void,
): void {
  // Links, bare domains, e-mails and @mentions are never words.
  const cleaned = stripWordNoise(text);
  const length = cleaned.length;
  let index = 0;
  while (index < length) {
    const firstLength = isWordCodePointAt(cleaned, index);
    if (firstLength === 0) {
      index += 1;
      continue;
    }
    const start = index;
    let codePoints = 0;
    let hash = FNV_OFFSET;
    while (index < length) {
      const step = isWordCodePointAt(cleaned, index);
      if (step === 0) break;
      hash = Math.imul(hash ^ cleaned.charCodeAt(index), FNV_PRIME);
      if (step === 2) {
        hash = Math.imul(hash ^ cleaned.charCodeAt(index + 1), FNV_PRIME);
      }
      index += step;
      codePoints += 1;
    }
    if (codePoints >= 2) visit(internToken(cleaned, start, index, hash >>> 0));
  }
}

/**
 * Words as written: tokens of Unicode letters/digits, at least 2 characters.
 * Case, ё and stretched letters are preserved; callers normalize for counting.
 */
export function tokenizeWords(text: string): string[] {
  const tokens: string[] = [];
  forEachWord(text, (token) => {
    tokens.push(token);
  });
  return tokens;
}

export function isNumericToken(word: string): boolean {
  return NUMERIC_RE.test(word);
}
