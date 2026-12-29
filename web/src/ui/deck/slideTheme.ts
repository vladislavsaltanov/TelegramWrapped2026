import type { DeckSlide } from "@tgwrapped/contracts";
import type { RbEffectKey } from "../effects/loaders.ts";

export interface SlidePalette {
  bg: string;
  ink: string;
  muted: string;
  accent: string;
  accent2: string;
  accent3: string;
  surface: string;
  border: string;
  track: string;
  scheme: "dark" | "light";
}

export interface SlideBackdropSpec {
  effect: RbEffectKey;
  props: Record<string, unknown>;
  needsGlSlot: boolean;
  variantClass: string;
}

export interface SlideTheme {
  palette: SlidePalette;
  /** Flat SVG art device: sound-wave ripples, aurora clouds, or none. */
  art: "ripples" | "aurora" | "none";
  backdrop: SlideBackdropSpec | null;
  variant: string;
  style: Record<string, string>;
}

/*
 * Real Spotify Wrapped 2026 device screens (owner screenshots, 29.12):
 * near-black #121212 stage with film grain, color mass comes ONLY from
 * graphic devices — concentric sound-wave ripples (lime cores, violet
 * glow) or big thermal aurora clouds (red/cyan/green edges); pastel
 * accent typography: lime #D4F651, periwinkle #B5A7FF, coral #FFA494.
 * Card screens (mirror / award / typo) sit on violet-tinted dark #15121F.
 */
const DARK_BASE = {
  ink: "#FFFFFF",
  muted: "#A3A3A3",
  border: "rgba(255, 255, 255, 0.14)",
  scheme: "dark" as const,
};

const NIGHT = "#121212";
const CARD_NIGHT = "#15121F";

export const PALETTES = {
  /** Charcoal stage: lime hero, periwinkle + coral support. */
  charcoal: {
    ...DARK_BASE,
    bg: NIGHT,
    accent: "#D4F651",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#1E1E1E",
    track: "#2E2E2E",
  },
  chapterViolet: {
    ...DARK_BASE,
    bg: NIGHT,
    muted: "#B3ACD6",
    accent: "#B5A7FF",
    accent2: "#D4F651",
    accent3: "#FFA494",
    surface: "#1E1E1E",
    track: "#2E2E2E",
  },
  chapterCoral: {
    ...DARK_BASE,
    bg: NIGHT,
    muted: "#C9B4AC",
    accent: "#FFA494",
    accent2: "#D4F651",
    accent3: "#B5A7FF",
    surface: "#1E1E1E",
    track: "#2E2E2E",
  },
  chapterLime: {
    ...DARK_BASE,
    bg: NIGHT,
    muted: "#BFC9A8",
    accent: "#D4F651",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#1E1E1E",
    track: "#2E2E2E",
  },
  riddleViolet: {
    ...DARK_BASE,
    bg: NIGHT,
    muted: "#B3ACD6",
    accent: "#B5A7FF",
    accent2: "#D4F651",
    accent3: "#FFA494",
    surface: "#1E1E1E",
    track: "#2E2E2E",
  },
  spikeSalmon: {
    ...DARK_BASE,
    bg: NIGHT,
    muted: "#C9BDB4",
    accent: "#FFA494",
    accent2: "#D4F651",
    accent3: "#B5A7FF",
    surface: "#1E1E1E",
    track: "#2E2E2E",
  },
  mirrorCharcoal: {
    ...DARK_BASE,
    bg: CARD_NIGHT,
    muted: "#ABA6C4",
    accent: "#B5A7FF",
    accent2: "#D4F651",
    accent3: "#FFA494",
    surface: "#1E1B2E",
    track: "#2E2A44",
  },
  /** s20 top-author card: violet night + lime hero, holo violet card. */
  awardCard: {
    ...DARK_BASE,
    bg: CARD_NIGHT,
    muted: "#ABA6C4",
    accent: "#D4F651",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#1E1B2E",
    track: "#2E2A44",
  },
  /** s21 typo card: violet night, coral wrong / lime right. */
  typoCard: {
    ...DARK_BASE,
    bg: CARD_NIGHT,
    muted: "#ABA6C4",
    accent: "#FFA494",
    accent2: "#D4F651",
    accent3: "#B5A7FF",
    surface: "#1E1B2E",
    track: "#2E2A44",
  },
} satisfies Record<string, SlidePalette>;

export function paletteVars(p: SlidePalette): Record<string, string> {
  return {
    "--slide-bg": p.bg,
    "--slide-ink": p.ink,
    "--slide-muted": p.muted,
    "--slide-accent": p.accent,
    "--slide-accent2": p.accent2,
    "--slide-accent3": p.accent3,
    "--slide-surface": p.surface,
    "--slide-border": p.border,
    "--slide-track": p.track,
  };
}

export function getSlideTheme(slide: DeckSlide): SlideTheme {
  let palette: SlidePalette = PALETTES.charcoal;
  let backdrop: SlideBackdropSpec | null = null;
  let art: SlideTheme["art"] = "none";
  let variant = "dark";

  switch (slide.kind) {
    case "prologue": {
      palette = PALETTES.charcoal;
      art = "ripples";
      variant = "prologue";
      break;
    }
    case "chapter": {
      if (slide.id === "s12" || slide.id === "s15") {
        palette = PALETTES.charcoal;
        variant = slide.id === "s12" ? "calendar" : "hours";
        art = slide.id === "s15" ? "aurora" : "none";
        break;
      }
      if (slide.data.chapterIndex === 0) {
        palette = PALETTES.chapterViolet;
        variant = "chapter-violet";
      } else if (slide.data.chapterIndex === 1) {
        palette = PALETTES.chapterCoral;
        variant = "chapter-coral";
      } else {
        palette = PALETTES.chapterLime;
        variant = "chapter-lime";
      }
      art = "ripples";
      break;
    }
    case "riddle": {
      palette = PALETTES.riddleViolet;
      art = "ripples";
      variant = "riddle";
      break;
    }
    case "spikeDay": {
      palette = PALETTES.spikeSalmon;
      backdrop = {
        effect: "lineSpiral",
        needsGlSlot: true,
        variantClass: "slide-backdrop--spiral",
        props: {
          colors: ["#FFA494", "#B5A7FF", "#D4F651", "#FFE9C9"],
          lines: 72,
          layers: 2,
          twist: 0.65,
          speed: 0.35,
          spin: 0.25,
          thickness: 1.8,
          blur: 0.2,
          streaks: 0.45,
          glow: 0.08,
          brightness: 0.32,
          grain: 0.04,
          fade: 0.34,
          opacity: 0.55,
          intro: false,
          mouseInteraction: false,
          clickBurst: false,
          lightMode: false,
          dpr: 1,
        },
      };
      variant = "spike";
      break;
    }
    case "words": {
      palette = PALETTES.charcoal;
      if (slide.id !== "s16") {
        backdrop = {
          effect: "gradientAscii",
          needsGlSlot: true,
          variantClass: "slide-backdrop--ascii",
          props: {
            colors: ["#121212", "#B5A7FF", "#D4F651"],
            shape: "horizon",
            characters: "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ*+",
            cellSize: 18,
            glyphOpacity: 0.32,
            glow: 0.2,
            flicker: 0.08,
            gradientOpacity: 0.45,
            grain: 0.04,
            speed: 0.5,
            flow: 0.5,
            mouseInteraction: false,
            clickEffect: "none",
            intro: false,
            fontFamily: "Rubik, Onest, sans-serif",
            dpr: 1,
          },
        };
      }
      variant = "words";
      break;
    }
    case "mirror": {
      palette = PALETTES.mirrorCharcoal;
      art = "aurora";
      variant = slide.id === "s17" ? "award" : "mirror";
      break;
    }
    case "finale": {
      palette = PALETTES.charcoal;
      art = "ripples";
      variant = "finale";
      break;
    }
    case "record": {
      if (slide.id === "s20") {
        palette = PALETTES.awardCard;
        art = "aurora";
        variant = "top-author";
      } else if (slide.id === "s21") {
        palette = PALETTES.typoCard;
        art = "aurora";
        variant = "typo";
      } else if (slide.id === "s14") {
        palette = PALETTES.mirrorCharcoal;
        variant = "compare-lavender";
      } else if (slide.id === "s11") {
        palette = {
          ...PALETTES.spikeSalmon,
          accent: "#FFA494",
          accent2: "#D4F651",
        };
        variant = "compare-coral";
      } else {
        palette = PALETTES.charcoal;
        variant = "record";
      }
      break;
    }
  }

  return {
    palette,
    art,
    backdrop,
    variant,
    style: paletteVars(palette),
  };
}
