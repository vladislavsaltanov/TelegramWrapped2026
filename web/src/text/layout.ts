const LAYOUT_MAP: Readonly<Record<string, string>> = {
  q: "й",
  w: "ц",
  e: "у",
  r: "к",
  t: "е",
  y: "н",
  u: "г",
  i: "ш",
  o: "щ",
  p: "з",
  "[": "х",
  "]": "ъ",
  a: "ф",
  s: "ы",
  d: "в",
  f: "а",
  g: "п",
  h: "р",
  j: "о",
  k: "л",
  l: "д",
  ";": "ж",
  "'": "э",
  z: "я",
  x: "ч",
  c: "с",
  v: "м",
  b: "и",
  n: "т",
  m: "ь",
  ",": "б",
  ".": "ю",
};

const TRANSLIT_MULTI: ReadonlyArray<readonly [string, string]> = [
  ["shch", "щ"],
  ["sch", "щ"],
  ["zh", "ж"],
  ["kh", "х"],
  ["ts", "ц"],
  ["ch", "ч"],
  ["sh", "ш"],
  ["yu", "ю"],
  ["ya", "я"],
  ["yo", "е"],
  ["ye", "е"],
];

const TRANSLIT_SINGLE: Readonly<Record<string, string>> = {
  a: "а",
  b: "б",
  c: "к",
  d: "д",
  e: "е",
  f: "ф",
  g: "г",
  h: "х",
  i: "и",
  j: "дж",
  k: "к",
  l: "л",
  m: "м",
  n: "н",
  o: "о",
  p: "п",
  q: "к",
  r: "р",
  s: "с",
  t: "т",
  u: "у",
  v: "в",
  w: "в",
  x: "кс",
  y: "й",
  z: "з",
};

const LATIN_ONLY_RE = /^[a-z]+$/;

export function toRussianLayout(word: string): string {
  if (!/^[a-z[\]',.;]+$/.test(word)) return word;
  let result = "";
  for (const ch of word) {
    result += LAYOUT_MAP[ch] ?? ch;
  }
  return result;
}

export function transliterateToCyrillic(word: string): string {
  if (!LATIN_ONLY_RE.test(word)) return word;
  let result = "";
  let index = 0;
  while (index < word.length) {
    let matched = false;
    for (const [latin, cyrillic] of TRANSLIT_MULTI) {
      if (word.startsWith(latin, index)) {
        result += cyrillic;
        index += latin.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const ch = word[index] ?? "";
    result += TRANSLIT_SINGLE[ch] ?? ch;
    index += 1;
  }
  return result;
}

/**
 * Fixes QWERTY-on-Russian layout or Latin transliteration only when the result
 * is a known word (e.g. from the chat vocabulary).
 */
export function fixLayoutOrTranslit(
  word: string,
  knownWords: ReadonlySet<string>,
): string {
  if (!LATIN_ONLY_RE.test(word)) return word;
  const layout = toRussianLayout(word);
  if (layout !== word && knownWords.has(layout)) return layout;
  const translit = transliterateToCyrillic(word);
  if (translit !== word && knownWords.has(translit)) return translit;
  return word;
}
