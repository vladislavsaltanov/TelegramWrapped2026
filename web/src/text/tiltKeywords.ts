export type TiltGroup = "work" | "study" | "gaming";

const PAR_FORMS = new Set(["пара", "пары", "паре", "пару", "парой", "парах"]);

const INVITATION_WORDS = new Set([
  "давай",
  "давайте",
  "пошли",
  "пойдем",
  "приглашаю",
  "встретимся",
  "сходим",
]);

const LAUGHTER_WORDS = new Set([
  "лол",
  "ржу",
  "ору",
  "смешно",
  "ахаха",
  "ахах",
  "хаха",
  "хахаха",
]);

export interface TiltKeywordEntry {
  group: TiltGroup;
  canonical: string;
  bit: number;
}

export const TILT_KEYWORD_ENTRIES: readonly TiltKeywordEntry[] = [
  { group: "work", canonical: "созвон", bit: 1 << 0 },
  { group: "work", canonical: "задача", bit: 1 << 1 },
  { group: "work", canonical: "дедлайн", bit: 1 << 2 },
  { group: "work", canonical: "документы", bit: 1 << 3 },
  { group: "work", canonical: "Docs", bit: 1 << 4 },
  { group: "work", canonical: "GitHub", bit: 1 << 5 },
  { group: "work", canonical: "Zoom", bit: 1 << 6 },
  { group: "study", canonical: "пара", bit: 1 << 7 },
  { group: "study", canonical: "лаба", bit: 1 << 8 },
  { group: "study", canonical: "зачёт", bit: 1 << 9 },
  { group: "study", canonical: "препод", bit: 1 << 10 },
  { group: "gaming", canonical: "катка", bit: 1 << 11 },
  { group: "gaming", canonical: "го", bit: 1 << 12 },
  { group: "gaming", canonical: "Steam", bit: 1 << 13 },
  { group: "gaming", canonical: "Discord", bit: 1 << 14 },
];

export const TILT_LAUGH_BIT = 1 << 15;
export const TILT_INVITE_BIT = 1 << 16;

/** Bit mask of chat-tilt keyword matches for one normalized token. */
export function tiltTokenBits(norm: string): number {
  let bits = 0;
  if (norm.startsWith("созвон")) bits |= 1 << 0;
  if (norm.startsWith("задач")) bits |= 1 << 1;
  if (norm === "дедлайн") bits |= 1 << 2;
  if (norm.startsWith("документ")) bits |= 1 << 3;
  if (norm === "docs") bits |= 1 << 4;
  if (norm === "github") bits |= 1 << 5;
  if (norm === "zoom") bits |= 1 << 6;
  if (PAR_FORMS.has(norm)) bits |= 1 << 7;
  if (norm.startsWith("лаб")) bits |= 1 << 8;
  if (norm.startsWith("зачет")) bits |= 1 << 9;
  if (norm.startsWith("препод")) bits |= 1 << 10;
  if (norm.startsWith("катк")) bits |= 1 << 11;
  if (norm === "го") bits |= 1 << 12;
  if (norm === "steam") bits |= 1 << 13;
  if (norm === "discord") bits |= 1 << 14;
  if (LAUGHTER_WORDS.has(norm)) bits |= TILT_LAUGH_BIT;
  if (INVITATION_WORDS.has(norm)) bits |= TILT_INVITE_BIT;
  return bits;
}
