/**
 * Lightweight word canonicalization in the style of ChatMap (`canon.ts`):
 * short ending-stripping tables with a 25x dominance veto (do not strip an
 * ending when the remainder is a standalone word >=25x more frequent) and
 * `plain` / `tech` / `digits` token classes.
 */

export type TokenClass = "plain" | "tech" | "digits";

const RU_ENDINGS = [
  "вшись",
  "иться",
  "еться",
  "аться",
  "яться",
  "уться",
  "ыться",
  "ами",
  "ями",
  "ься",
  "тся",
  "ете",
  "ите",
  "ешь",
  "ишь",
  "ить",
  "еть",
  "ать",
  "ять",
  "уть",
  "ыть",
  "ила",
  "или",
  "ило",
  "ала",
  "али",
  "ало",
  "ела",
  "ели",
  "ело",
  "ого",
  "его",
  "ому",
  "ему",
  "ыми",
  "ими",
  "ую",
  "юю",
  "ых",
  "их",
  "ей",
  "ов",
  "ев",
  "ом",
  "ем",
  "ам",
  "ям",
  "ах",
  "ях",
  "ил",
  "ал",
  "ел",
  "ит",
  "ет",
  "ут",
  "ют",
  "ат",
  "ят",
  "ть",
  "ти",
  "ой",
  "ай",
  "яй",
  "ий",
  "ый",
  "ое",
  "ее",
  "ая",
  "яя",
  "ые",
  "ие",
  "а",
  "я",
  "у",
  "ю",
  "о",
  "е",
  "ы",
  "и",
  "ь",
  "й",
].sort((a, b) => b.length - a.length);

const RU_ENDINGS_BY_LAST = (() => {
  const map = new Map<string, string[]>();
  for (const ending of RU_ENDINGS) {
    const last = ending.slice(-1);
    let list = map.get(last);
    if (!list) {
      list = [];
      map.set(last, list);
    }
    list.push(ending);
  }
  return map;
})();

const LATIN_ENDINGS = ["ing", "ed", "es", "s"] as const;
const STEM_DOMINANCE = 25;
const TECH_TOKENS = new Set([
  "http",
  "https",
  "api",
  "url",
  "json",
  "npm",
  "git",
  "ssh",
  "css",
  "html",
  "sql",
  "xml",
  "csv",
  "pdf",
  "png",
  "jpg",
  "zip",
  "exe",
  "sdk",
  "api",
]);

export function classifyToken(norm: string): TokenClass {
  if (/^\p{N}+$/u.test(norm)) return "digits";
  if (TECH_TOKENS.has(norm) || /^(?=.*\d)[a-z0-9]+$/u.test(norm)) return "tech";
  return "plain";
}

function dominates(
  remainder: string,
  word: string,
  counts?: ReadonlyMap<string, number>,
): boolean {
  if (!counts) return false;
  const stemFreq = counts.get(remainder);
  const wordFreq = counts.get(word);
  if (!stemFreq || !wordFreq) return false;
  return stemFreq >= STEM_DOMINANCE * wordFreq;
}

function stemRu(word: string, counts?: ReadonlyMap<string, number>): string {
  const candidates = RU_ENDINGS_BY_LAST.get(word.slice(-1)) ?? [];
  for (const ending of candidates) {
    if (word.endsWith(ending)) {
      const remainder = word.slice(0, -ending.length);
      if (remainder.length >= 4 || remainder === "дом") {
        return dominates(remainder, word, counts) ? word : remainder;
      }
    }
  }
  return word;
}

function stemLatin(word: string): string {
  for (const ending of LATIN_ENDINGS) {
    if (word.endsWith(ending)) {
      if (ending === "s" && word.endsWith("ss")) continue;
      const remainder = word.slice(0, -ending.length);
      if (remainder.length >= 3) return remainder;
    }
  }
  return word;
}

export function canonWord(
  norm: string,
  counts?: ReadonlyMap<string, number>,
): string {
  const cls = classifyToken(norm);
  if (cls !== "plain") return norm;
  const clean = norm.toLowerCase().replace(/ё/g, "е");
  if (/[а-я]/u.test(clean)) return stemRu(clean, counts);
  if (/[a-z]/.test(clean)) return stemLatin(clean);
  return clean;
}
