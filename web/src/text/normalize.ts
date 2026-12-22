/** Collapse runs of 3+ identical characters to two ("привееет" -> "привеет"). */
export function collapseStretched(text: string): string {
  return text.replace(/(.)\1{2,}/g, "$1$1");
}

/** Lowercase, ё -> е, collapse stretched letters. */
export function normalizeWord(raw: string): string {
  return collapseStretched(raw.toLowerCase().replace(/ё/g, "е"));
}
