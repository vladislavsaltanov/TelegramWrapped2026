const VOWELS = new Set(["а", "е", "и", "о", "у", "ы", "э", "ю", "я"]);

const PERFECTIVE_GERUND: ReadonlyArray<{ suffix: string; group: 1 | 2 }> = [
  { suffix: "ившись", group: 2 },
  { suffix: "ывшись", group: 2 },
  { suffix: "вшись", group: 1 },
  { suffix: "ивши", group: 2 },
  { suffix: "ывши", group: 2 },
  { suffix: "вши", group: 1 },
  { suffix: "ив", group: 2 },
  { suffix: "ыв", group: 2 },
  { suffix: "в", group: 1 },
];

const ADJECTIVE = [
  "ее",
  "ие",
  "ые",
  "ое",
  "ими",
  "ыми",
  "ей",
  "ий",
  "ый",
  "ой",
  "ем",
  "им",
  "ым",
  "ом",
  "его",
  "ого",
  "ему",
  "ому",
  "их",
  "ых",
  "ую",
  "юю",
  "ая",
  "яя",
  "ою",
  "ею",
];

const PARTICIPLE_GROUP1 = ["ем", "нн", "вш", "ющ", "щ"];
const PARTICIPLE_GROUP2 = ["ивш", "ывш", "ующ"];

const VERB_GROUP1 = [
  "ла",
  "на",
  "ете",
  "йте",
  "ли",
  "й",
  "л",
  "ем",
  "н",
  "ло",
  "но",
  "ет",
  "ют",
  "ны",
  "ть",
  "ешь",
  "нно",
];
const VERB_GROUP2 = [
  "ила",
  "ыла",
  "ена",
  "ейте",
  "уйте",
  "ите",
  "или",
  "ыли",
  "ей",
  "уй",
  "ил",
  "ыл",
  "им",
  "ым",
  "ен",
  "ило",
  "ыло",
  "ено",
  "ят",
  "ует",
  "уют",
  "ит",
  "ыт",
  "ены",
  "ить",
  "ыть",
  "ишь",
  "ую",
  "ю",
];

const NOUN = [
  "а",
  "ев",
  "ов",
  "ие",
  "ье",
  "е",
  "иями",
  "ями",
  "ами",
  "еи",
  "ии",
  "и",
  "ией",
  "ей",
  "ой",
  "ий",
  "й",
  "иям",
  "ям",
  "ием",
  "ем",
  "ам",
  "ом",
  "о",
  "у",
  "ах",
  "иях",
  "ях",
  "ы",
  "ь",
  "ию",
  "ью",
  "ю",
  "ия",
  "ья",
  "я",
];

const DERIVATIONAL = ["ость", "ост"];

function isVowel(ch: string | undefined): boolean {
  return ch !== undefined && VOWELS.has(ch);
}

function isPrecededByAOrYa(
  word: string,
  suffixStart: number,
  rvStart: number,
): boolean {
  const index = suffixStart - 1;
  if (index < rvStart) return false;
  const ch = word[index];
  return ch === "а" || ch === "я";
}

function findLongestSuffix(
  word: string,
  suffixes: readonly string[],
  minStart: number,
): { suffix: string; start: number } | null {
  let best: { suffix: string; start: number } | null = null;
  for (const suffix of suffixes) {
    if (word.endsWith(suffix)) {
      const start = word.length - suffix.length;
      if (
        start >= minStart &&
        (best === null || suffix.length > best.suffix.length)
      ) {
        best = { suffix, start };
      }
    }
  }
  return best;
}

function findLongestAmong(
  word: string,
  entries: ReadonlyArray<{ suffix: string; group: 1 | 2 }>,
  minStart: number,
): { suffix: string; start: number; group: 1 | 2 } | null {
  let best: { suffix: string; start: number; group: 1 | 2 } | null = null;
  for (const entry of entries) {
    if (word.endsWith(entry.suffix)) {
      const start = word.length - entry.suffix.length;
      if (
        start >= minStart &&
        (best === null || entry.suffix.length > best.suffix.length)
      ) {
        best = { suffix: entry.suffix, start, group: entry.group };
      }
    }
  }
  return best;
}

function markRegions(word: string): { rvStart: number; r2Start: number } {
  const len = word.length;
  let rvStart = len;
  let r2Start = len;
  let i = 0;
  while (i < len && !isVowel(word[i])) i += 1;
  if (i >= len) return { rvStart, r2Start };
  rvStart = i + 1;
  // First non-vowel following a vowel starts R1; then R2 starts after the next
  // vowel + non-vowel pair inside R1.
  let cursor = rvStart;
  while (cursor < len && isVowel(word[cursor])) cursor += 1;
  if (cursor >= len) return { rvStart, r2Start };
  cursor += 1;
  while (cursor < len && !isVowel(word[cursor])) cursor += 1;
  if (cursor >= len) return { rvStart, r2Start };
  cursor += 1;
  while (cursor < len && isVowel(word[cursor])) cursor += 1;
  if (cursor >= len) return { rvStart, r2Start };
  r2Start = cursor + 1;
  return { rvStart, r2Start };
}

function removeSuffix(word: string, start: number): string {
  return word.slice(0, start);
}

function undoubleN(word: string, rvStart: number): string {
  if (word.length >= 2 && word.endsWith("нн") && word.length - 1 >= rvStart) {
    return word.slice(0, -1);
  }
  return word;
}

export function stemRu(input: string): string {
  if (input.length === 0) return input;
  let word = input.replace(/ё/g, "е");
  if (!/^[а-я]+$/.test(word)) return input;

  const { rvStart, r2Start } = markRegions(word);
  if (rvStart >= word.length) return word;

  // Step 1: perfective gerund, otherwise reflexive + adjectival/verb/noun.
  const gerund = findLongestAmong(word, PERFECTIVE_GERUND, rvStart);
  let step1Done = false;
  if (gerund !== null) {
    const allowed =
      gerund.group === 2 || isPrecededByAOrYa(word, gerund.start, rvStart);
    if (allowed) {
      word = removeSuffix(word, gerund.start);
      step1Done = true;
    }
  }

  if (!step1Done) {
    if (word.endsWith("ся") && word.length - 2 >= rvStart) {
      word = word.slice(0, -2);
    } else if (word.endsWith("сь") && word.length - 2 >= rvStart) {
      word = word.slice(0, -2);
    }

    const adjective = findLongestSuffix(word, ADJECTIVE, rvStart);
    if (adjective !== null) {
      word = removeSuffix(word, adjective.start);
      const participle = findLongestAmong(
        word,
        [
          ...PARTICIPLE_GROUP1.map((suffix) => ({ suffix, group: 1 as const })),
          ...PARTICIPLE_GROUP2.map((suffix) => ({ suffix, group: 2 as const })),
        ],
        rvStart,
      );
      if (participle !== null) {
        if (
          participle.group === 2 ||
          isPrecededByAOrYa(word, participle.start, rvStart)
        ) {
          word = removeSuffix(word, participle.start);
        }
      }
    } else {
      const verb = findLongestAmong(
        word,
        [
          ...VERB_GROUP1.map((suffix) => ({ suffix, group: 1 as const })),
          ...VERB_GROUP2.map((suffix) => ({ suffix, group: 2 as const })),
        ],
        rvStart,
      );
      let verbRemoved = false;
      if (verb !== null) {
        const allowed =
          verb.group === 2 || isPrecededByAOrYa(word, verb.start, rvStart);
        if (allowed) {
          word = removeSuffix(word, verb.start);
          verbRemoved = true;
        }
      }
      if (!verbRemoved) {
        const noun = findLongestSuffix(word, NOUN, rvStart);
        if (noun !== null) word = removeSuffix(word, noun.start);
      }
    }
  }

  // Step 2: drop a trailing "и" (RV limit is enforced by rvStart).
  if (word.endsWith("и") && word.length - 1 >= rvStart) {
    word = word.slice(0, -1);
  }

  // Step 3: derivational ending in R2.
  const derivational = findLongestSuffix(word, DERIVATIONAL, r2Start);
  if (derivational !== null) {
    word = removeSuffix(word, derivational.start);
  }

  // Step 4: tidy up (superlative, undouble н, soft sign).
  if (word.endsWith("ейше") && word.length - 4 >= rvStart) {
    word = word.slice(0, -4);
    word = undoubleN(word, rvStart);
  } else if (word.endsWith("ейш") && word.length - 3 >= rvStart) {
    word = word.slice(0, -3);
    word = undoubleN(word, rvStart);
  } else {
    word = undoubleN(word, rvStart);
    if (word.endsWith("ь") && word.length - 1 >= rvStart) {
      word = word.slice(0, -1);
    }
  }

  return word;
}
