const WORD_RE = /[\p{L}\p{N}]+/gu;
const NUMERIC_RE = /^\p{N}+$/u;

/**
 * Words as written: tokens of Unicode letters/digits, at least 2 characters.
 * Case, ё and stretched letters are preserved; callers normalize for counting.
 */
export function tokenizeWords(text: string): string[] {
  const tokens: string[] = [];
  for (const match of text.matchAll(WORD_RE)) {
    const token = match[0];
    if ([...token].length >= 2) {
      tokens.push(token);
    }
  }
  return tokens;
}

export function isNumericToken(word: string): boolean {
  return NUMERIC_RE.test(word);
}
