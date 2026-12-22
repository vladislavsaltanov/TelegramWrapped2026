import { stemEn } from "./stemmerEn.ts";
import { stemRu } from "./stemmerRu.ts";

export type StemLanguage = "ru" | "en";

const CYRILLIC_WORD_RE = /^[а-я]+$/;
const LATIN_WORD_RE = /^[a-z]+$/;

export function detectLanguage(normalized: string): StemLanguage | null {
  if (CYRILLIC_WORD_RE.test(normalized)) return "ru";
  if (LATIN_WORD_RE.test(normalized)) return "en";
  return null;
}

/** Snowball stemmer for a normalized lowercase word. */
export function stemWord(normalized: string, lang?: StemLanguage): string {
  if (lang === "ru") return stemRu(normalized);
  if (lang === "en") return stemEn(normalized);
  const detected = detectLanguage(normalized);
  if (detected === "ru") return stemRu(normalized);
  if (detected === "en") return stemEn(normalized);
  return normalized;
}
