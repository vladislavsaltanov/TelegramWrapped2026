const VOWELS = new Set(["a", "e", "i", "o", "u", "y"]);
const VOWELS_WXY = new Set(["a", "e", "i", "o", "u", "y", "w", "x", "Y"]);
const VALID_LI = new Set(["c", "d", "e", "g", "h", "k", "m", "n", "r", "t"]);

const EXCEPTIONS1: Readonly<Record<string, string>> = {
  skis: "ski",
  skies: "sky",
  idly: "idl",
  gently: "gentl",
  ugly: "ugli",
  early: "earli",
  only: "onli",
  singly: "singl",
  sky: "sky",
  news: "news",
  howe: "howe",
  atlas: "atlas",
  cosmos: "cosmos",
  bias: "bias",
  andes: "andes",
};

const SPECIAL_PREFIXES = [
  "gener",
  "commun",
  "arsen",
  "past",
  "univers",
  "later",
  "emerg",
  "organ",
  "inter",
];

const DOUBLE_CONSONANTS = [
  "bb",
  "dd",
  "ff",
  "gg",
  "mm",
  "nn",
  "pp",
  "rr",
  "tt",
];

const STEP2_SUFFIXES: ReadonlyArray<{ suffix: string; replacement: string }> = [
  { suffix: "ization", replacement: "ize" },
  { suffix: "ational", replacement: "ate" },
  { suffix: "fulness", replacement: "ful" },
  { suffix: "ousness", replacement: "ous" },
  { suffix: "iveness", replacement: "ive" },
  { suffix: "tional", replacement: "tion" },
  { suffix: "lessli", replacement: "less" },
  { suffix: "entli", replacement: "ent" },
  { suffix: "biliti", replacement: "ble" },
  { suffix: "alism", replacement: "al" },
  { suffix: "aliti", replacement: "al" },
  { suffix: "ousli", replacement: "ous" },
  { suffix: "iviti", replacement: "ive" },
  { suffix: "fulli", replacement: "ful" },
  { suffix: "ation", replacement: "ate" },
  { suffix: "ogist", replacement: "og" },
  { suffix: "enci", replacement: "ence" },
  { suffix: "anci", replacement: "ance" },
  { suffix: "abli", replacement: "able" },
  { suffix: "izer", replacement: "ize" },
  { suffix: "ator", replacement: "ate" },
  { suffix: "alli", replacement: "al" },
  { suffix: "bli", replacement: "ble" },
  { suffix: "ogi", replacement: "og" },
  { suffix: "li", replacement: "" },
];

const STEP3_SUFFIXES: ReadonlyArray<{ suffix: string; replacement: string }> = [
  { suffix: "ational", replacement: "ate" },
  { suffix: "tional", replacement: "tion" },
  { suffix: "alize", replacement: "al" },
  { suffix: "icate", replacement: "ic" },
  { suffix: "iciti", replacement: "ic" },
  { suffix: "ative", replacement: "" },
  { suffix: "ical", replacement: "ic" },
  { suffix: "ful", replacement: "" },
  { suffix: "ness", replacement: "" },
];

const STEP4_SUFFIXES = [
  "ement",
  "ance",
  "ence",
  "able",
  "ible",
  "ment",
  "ant",
  "ent",
  "ism",
  "ate",
  "iti",
  "ous",
  "ive",
  "ize",
  "al",
  "er",
  "ic",
];

function isVowel(ch: string | undefined): boolean {
  return ch !== undefined && VOWELS.has(ch);
}

function hasVowel(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (isVowel(text[i])) return true;
  }
  return false;
}

function nextVowelFrom(text: string, from: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (isVowel(text[i])) return i;
  }
  return -1;
}

function nextNonVowelFrom(text: string, from: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (!isVowel(text[i])) return i;
  }
  return -1;
}

function markRegions(word: string): { p1: number; p2: number } {
  const len = word.length;
  let p1 = len;
  let p2 = len;
  const prefix = SPECIAL_PREFIXES.find((candidate) =>
    word.startsWith(candidate),
  );
  if (prefix !== undefined) {
    p1 = prefix.length;
    const vowel = nextVowelFrom(word, p1);
    if (vowel !== -1) {
      const nonVowel = nextNonVowelFrom(word, vowel + 1);
      if (nonVowel !== -1) p2 = nonVowel + 1;
    }
    return { p1, p2 };
  }
  const vowel1 = nextVowelFrom(word, 0);
  if (vowel1 === -1) return { p1, p2 };
  const nonVowel1 = nextNonVowelFrom(word, vowel1 + 1);
  if (nonVowel1 === -1) return { p1, p2 };
  p1 = nonVowel1 + 1;
  const vowel2 = nextVowelFrom(word, p1);
  if (vowel2 === -1) return { p1, p2 };
  const nonVowel2 = nextNonVowelFrom(word, vowel2 + 1);
  if (nonVowel2 === -1) return { p1, p2 };
  p2 = nonVowel2 + 1;
  return { p1, p2 };
}

function endsWithShortSyllable(word: string): boolean {
  const len = word.length;
  if (len === 2) {
    return isVowel(word[0]) && !isVowel(word[1]);
  }
  if (len >= 3) {
    const last = word[len - 1];
    const middle = word[len - 2];
    const before = word[len - 3];
    if (
      last !== undefined &&
      middle !== undefined &&
      before !== undefined &&
      !VOWELS_WXY.has(last) &&
      isVowel(middle) &&
      !isVowel(before)
    ) {
      return true;
    }
  }
  return word.endsWith("past");
}

function isShortWord(word: string, p1: number): boolean {
  return p1 >= word.length && endsWithShortSyllable(word);
}

function step1a(input: string): string {
  let word = input;
  for (const suffix of ["'s'", "'s", "'"]) {
    if (word.endsWith(suffix)) {
      word = word.slice(0, -suffix.length);
      break;
    }
  }
  if (word.endsWith("sses")) {
    return `${word.slice(0, -4)}ss`;
  }
  if (word.endsWith("ied") || word.endsWith("ies")) {
    const start = word.length - 3;
    return `${word.slice(0, start)}${start >= 2 ? "i" : "ie"}`;
  }
  if (word.endsWith("us") || word.endsWith("ss")) {
    return word;
  }
  if (word.endsWith("s")) {
    const start = word.length - 1;
    if (hasVowel(word.slice(0, Math.max(0, start - 1)))) {
      return word.slice(0, start);
    }
  }
  return word;
}

function postProcess1b(word: string, p1: number): string {
  if (word.endsWith("at") || word.endsWith("bl") || word.endsWith("iz")) {
    return `${word}e`;
  }
  for (const double of DOUBLE_CONSONANTS) {
    if (word.endsWith(double)) {
      // Snowball guards "not (aeo atlimit)": do not undouble a double after a
      // single leading a/e/o (e.g. "add" stays "add").
      const prefix = word.slice(0, -2);
      if (
        !(
          prefix.length === 1 &&
          (prefix === "a" || prefix === "e" || prefix === "o")
        )
      ) {
        return word.slice(0, -1);
      }
      return word;
    }
  }
  if (isShortWord(word, p1)) return `${word}e`;
  return word;
}

function step1b(input: string, p1: number): string {
  let word = input;
  if (word.endsWith("eedly")) {
    const start = word.length - 5;
    if (start >= p1) {
      const prefix = word.slice(0, start);
      if (prefix !== "proc" && prefix !== "exc" && prefix !== "succ") {
        word = `${prefix}ee`;
      }
    }
    return word;
  }
  if (word.endsWith("eed")) {
    const start = word.length - 3;
    if (start >= p1) {
      const prefix = word.slice(0, start);
      if (prefix !== "proc" && prefix !== "exc" && prefix !== "succ") {
        word = `${prefix}ee`;
      }
    }
    return word;
  }

  let suffixLength = 0;
  if (word.endsWith("ingly")) suffixLength = 5;
  else if (word.endsWith("edly")) suffixLength = 4;
  else if (word.endsWith("ing")) suffixLength = 3;
  else if (word.endsWith("ed")) suffixLength = 2;
  if (suffixLength === 0) return word;

  if (word.endsWith("ing")) {
    if (word.length === 5 && word.endsWith("ying") && !isVowel(word[0])) {
      return `${word.slice(0, 1)}ie`;
    }
    if (
      word === "inning" ||
      word === "outing" ||
      word === "canning" ||
      word === "herring" ||
      word === "earring" ||
      word === "evening"
    ) {
      return word;
    }
  }

  const start = word.length - suffixLength;
  const stem = word.slice(0, start);
  if (!hasVowel(stem)) return word;
  return postProcess1b(stem, p1);
}

function step1c(input: string): string {
  const word = input;
  const len = word.length;
  if (len < 3) return word;
  const last = word[len - 1];
  if (last !== "y" && last !== "Y") return word;
  const prev = word[len - 2];
  if (prev !== undefined && !isVowel(prev)) {
    return `${word.slice(0, -1)}i`;
  }
  return word;
}

function step2(input: string, p1: number): string {
  const word = input;
  let best: { suffix: string; replacement: string; start: number } | null =
    null;
  for (const entry of STEP2_SUFFIXES) {
    if (!word.endsWith(entry.suffix)) continue;
    const start = word.length - entry.suffix.length;
    if (best === null || entry.suffix.length > best.suffix.length) {
      best = { ...entry, start };
    }
  }
  if (best === null) return word;
  if (best.start < p1) return word;
  if (best.suffix === "ogi") {
    if (word[best.start - 1] !== "l") return word;
  }
  if (best.suffix === "li") {
    const prev = word[best.start - 1];
    if (prev === undefined || !VALID_LI.has(prev)) return word;
    return word.slice(0, best.start);
  }
  return `${word.slice(0, best.start)}${best.replacement}`;
}

function step3(input: string, p1: number, p2: number): string {
  const word = input;
  let best: { suffix: string; replacement: string; start: number } | null =
    null;
  for (const entry of STEP3_SUFFIXES) {
    if (!word.endsWith(entry.suffix)) continue;
    const start = word.length - entry.suffix.length;
    if (best === null || entry.suffix.length > best.suffix.length) {
      best = { ...entry, start };
    }
  }
  if (best === null) return word;
  if (best.start < p1) return word;
  if (best.suffix === "ative" && best.start < p2) return word;
  return `${word.slice(0, best.start)}${best.replacement}`;
}

function step4(input: string, p2: number): string {
  const word = input;
  let best: { suffix: string; start: number } | null = null;
  for (const suffix of STEP4_SUFFIXES) {
    if (!word.endsWith(suffix)) continue;
    const start = word.length - suffix.length;
    if (best === null || suffix.length > best.suffix.length) {
      best = { suffix, start };
    }
  }
  if (word.endsWith("ion")) {
    const start = word.length - 3;
    if (best === null || 3 > best.suffix.length) {
      best = { suffix: "ion", start };
    }
  }
  if (best === null) return word;
  if (best.start < p2) return word;
  if (best.suffix === "ion") {
    const prev = word[best.start - 1];
    if (prev !== "s" && prev !== "t") return word;
  }
  return word.slice(0, best.start);
}

function step5(input: string, p1: number, p2: number): string {
  const word = input;
  if (word.endsWith("e")) {
    const start = word.length - 1;
    if (start >= p2) return word.slice(0, start);
    if (start >= p1 && !endsWithShortSyllable(word.slice(0, start))) {
      return word.slice(0, start);
    }
    return word;
  }
  if (word.endsWith("l")) {
    const start = word.length - 1;
    if (start >= p2 && word[start - 1] === "l") {
      return word.slice(0, start);
    }
  }
  return word;
}

export function stemEn(input: string): string {
  if (input.length === 0) return input;
  const exception = EXCEPTIONS1[input];
  if (exception !== undefined) return exception;
  if (input.length < 3) return input;
  if (!/^[a-z']+$/.test(input)) return input;

  let word = input;
  if (word.startsWith("'")) word = word.slice(1);
  const chars = [...word];
  let yFound = false;
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] === "y" && (i === 0 || isVowel(chars[i - 1]))) {
      chars[i] = "Y";
      yFound = true;
    }
  }
  word = chars.join("");
  const { p1, p2 } = markRegions(word);

  word = step1a(word);
  word = step1b(word, p1);
  word = step1c(word);
  word = step2(word, p1);
  word = step3(word, p1, p2);
  word = step4(word, p2);
  word = step5(word, p1, p2);

  if (yFound) word = word.replace(/Y/g, "y");
  return word;
}
