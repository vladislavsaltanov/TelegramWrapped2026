/**
 * Тёплая новогодняя палитра: мягкие бумажные поля, винный тёмный грунт,
 * марigold и обожжённая глина. Без фиолетовых свечений и «ИИ-градиентов».
 * Акценты не несут мелкий текст: значения даются контрастной парой «поле/чернила».
 */
export const PALETTE = {
  bg: "#2A1618",
  bg2: "#3E2325",
  panel: "#4A2B2B",
  ink: "#FBF2E4",
  muted: "rgba(251,242,228,0.78)",
  faint: "rgba(251,242,228,0.52)",
  darkInk: "#251718",
  darkMuted: "rgba(37,23,24,0.7)",
  butter: "#F3D8B6",
  apricot: "#EDB98C",
  honey: "#E3B25E",
  brick: "#C86B4A",
  rose: "#DF9BA6",
  sage: "#98AA8E",
  lilac: "#E8C7C2",
  ice: "#BFD2C7",
  mint: "#B8C8A6",
  peach: "#EDB98C",
  gold: "#E3B25E",
} as const;

/** Две тональные поверхности: поле и чернила к нему. */
export interface FieldTone {
  field: string;
  fieldEnd: string;
  ink: string;
  softInk: string;
  accent: string;
  second: string;
  dark: boolean;
}

/** Чередование полей по слайдам: ни один соседний слайд не повторяет поверхность. */
export const SLIDE_FIELDS: readonly FieldTone[] = [
  {
    field: "#F3D8B6",
    fieldEnd: "#EDB98C",
    ink: "#251718",
    softInk: "rgba(37,23,24,0.72)",
    accent: "#C86B4A",
    second: "#8E4A36",
    dark: false,
  },
  {
    field: "#FBF2E4",
    fieldEnd: "#F3D8B6",
    ink: "#251718",
    softInk: "rgba(37,23,24,0.68)",
    accent: "#C86B4A",
    second: "#8C6240",
    dark: false,
  },
  {
    field: "#2A1618",
    fieldEnd: "#4A2827",
    ink: "#FBF2E4",
    softInk: "rgba(251,242,228,0.76)",
    accent: "#E3B25E",
    second: "#EDB98C",
    dark: true,
  },
  {
    field: "#EDB98C",
    fieldEnd: "#E3B25E",
    ink: "#251718",
    softInk: "rgba(37,23,24,0.7)",
    accent: "#9C432C",
    second: "#6E4A31",
    dark: false,
  },
  {
    field: "#2A1618",
    fieldEnd: "#5E2E27",
    ink: "#FBF2E4",
    softInk: "rgba(251,242,228,0.78)",
    accent: "#E3B25E",
    second: "#EDB98C",
    dark: true,
  },
  {
    field: "#2A1618",
    fieldEnd: "#3E2325",
    ink: "#FBF2E4",
    softInk: "rgba(251,242,228,0.76)",
    accent: "#E3B25E",
    second: "#DF9BA6",
    dark: true,
  },
  {
    field: "#F3D8B6",
    fieldEnd: "#98AA8E",
    ink: "#251718",
    softInk: "rgba(37,23,24,0.72)",
    accent: "#9C432C",
    second: "#4C6148",
    dark: false,
  },
  {
    field: "#2A1618",
    fieldEnd: "#4A2827",
    ink: "#FBF2E4",
    softInk: "rgba(251,242,228,0.76)",
    accent: "#E3B25E",
    second: "#EDB98C",
    dark: true,
  },
  {
    field: "#3E2325",
    fieldEnd: "#F3D8B6",
    ink: "#FBF2E4",
    softInk: "rgba(251,242,228,0.78)",
    accent: "#E3B25E",
    second: "#DF9BA6",
    dark: true,
  },
  {
    field: "#2A1618",
    fieldEnd: "#5E2E27",
    ink: "#FBF2E4",
    softInk: "rgba(251,242,228,0.78)",
    accent: "#E3B25E",
    second: "#EDB98C",
    dark: true,
  },
];

export const SLIDE_ACCENTS: readonly (readonly [string, string])[] =
  SLIDE_FIELDS.map((tone) => [tone.accent, tone.second]);

export function accentPair(index: number): readonly [string, string] {
  const length = SLIDE_ACCENTS.length;
  return (
    SLIDE_ACCENTS[((index % length) + length) % length] ?? [
      PALETTE.brick,
      PALETTE.honey,
    ]
  );
}

export function fieldForSlide(index: number): FieldTone {
  const length = SLIDE_FIELDS.length;
  const tone = SLIDE_FIELDS[((index % length) + length) % length];
  if (!tone) throw new Error("SLIDE_FIELDS is empty");
  return tone;
}

export type SlideTransition =
  | "bloom"
  | "wipe"
  | "iris"
  | "bands"
  | "impact"
  | "flip"
  | "unfold"
  | "rise"
  | "split"
  | "drop";

/**
 * У каждого из 10 сегментов свой физический переход: год расцветает,
 * главы разворачиваются по-разному, загадки открываются то спиралью,
 * то переворотом ночного листа, финал опускает пропуск на тросе.
 */
const TRANSITIONS_BY_INDEX: readonly SlideTransition[] = [
  "bloom",
  "wipe",
  "iris",
  "bands",
  "impact",
  "flip",
  "unfold",
  "rise",
  "split",
  "drop",
];

const TRANSITIONS_BY_KIND: Record<string, SlideTransition> = {
  prologue: "bloom",
  chapter: "wipe",
  riddle: "iris",
  spikeDay: "impact",
  words: "rise",
  mirror: "split",
  finale: "drop",
  record: "bands",
};

export function transitionForSlide(
  kind: string,
  index: number,
): SlideTransition {
  const normalized =
    ((index % TRANSITIONS_BY_INDEX.length) + TRANSITIONS_BY_INDEX.length) %
    TRANSITIONS_BY_INDEX.length;
  const byIndex = TRANSITIONS_BY_INDEX[normalized];
  if (kind === "chapter" && normalized === 3) return "bands";
  if (kind === "chapter" && normalized === 6) return "unfold";
  if (kind === "riddle" && normalized === 5) return "flip";
  if (kind === "record") return TRANSITIONS_BY_KIND.record ?? "bands";
  return byIndex ?? TRANSITIONS_BY_KIND[kind] ?? "rise";
}
