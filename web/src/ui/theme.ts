export const PALETTE = {
  bg: "#120D16",
  bg2: "#1D1524",
  panel: "#241A2C",
  ink: "#FFF4E2",
  muted: "rgba(255,244,226,0.68)",
  faint: "rgba(255,244,226,0.42)",
  lilac: "#B9B4FF",
  ice: "#A9E4F0",
  mint: "#BDEFC7",
  peach: "#FFC7A0",
  rose: "#F7A6C1",
  gold: "#FFD48A",
  darkInk: "#1A1213",
} as const;

export const SLIDE_ACCENTS: readonly (readonly [string, string])[] = [
  [PALETTE.peach, PALETTE.rose],
  [PALETTE.lilac, PALETTE.ice],
  [PALETTE.rose, PALETTE.gold],
  [PALETTE.mint, PALETTE.ice],
  [PALETTE.gold, PALETTE.peach],
  [PALETTE.lilac, PALETTE.rose],
  [PALETTE.ice, PALETTE.mint],
  [PALETTE.peach, PALETTE.lilac],
  [PALETTE.rose, PALETTE.mint],
  [PALETTE.gold, PALETTE.rose],
];

export function accentPair(index: number): readonly [string, string] {
  const length = SLIDE_ACCENTS.length;
  return (
    SLIDE_ACCENTS[((index % length) + length) % length] ?? [
      PALETTE.peach,
      PALETTE.rose,
    ]
  );
}

export type SlideTransition = "rise" | "wipe" | "zoom" | "circle";

export const SLIDE_TRANSITIONS: readonly SlideTransition[] = [
  "wipe",
  "rise",
  "zoom",
  "circle",
];

export function transitionForSlide(index: number): SlideTransition {
  const length = SLIDE_TRANSITIONS.length;
  return SLIDE_TRANSITIONS[((index % length) + length) % length] ?? "rise";
}
