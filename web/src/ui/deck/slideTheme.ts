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
  /** Flat SVG art variant: thermal blob frame or none. */
  art: "blob" | "none";
  backdrop: SlideBackdropSpec | null;
  variant: string;
  style: Record<string, string>;
}

/*
 * Warm New Year world system (DECISIONS #64/#66): warm charcoal stage with
 * Wrapped 2026 story anatomy — one warm accent world per segment, thermal
 * blob edges kept for slides without a WebGL backdrop.
 */
const DARK_BASE = {
  ink: "#F7EFE1",
  muted: "#BBA98F",
  border: "rgba(247, 239, 225, 0.14)",
  scheme: "dark" as const,
};

export const PALETTES = {
  /** Default warm charcoal stage: gold hero, coral + fir support. */
  emberDark: {
    ...DARK_BASE,
    bg: "#171310",
    accent: "#F2B84B",
    accent2: "#FFA98C",
    accent3: "#9FD6A9",
    surface: "#221B14",
    track: "#2C2418",
  },
  chapterCrimson: {
    bg: "#A33420",
    ink: "#F7EFE1",
    muted: "#EBD2BC",
    accent: "#F2B84B",
    accent2: "#F7EFE1",
    accent3: "#241505",
    surface: "#93301D",
    border: "rgba(247, 239, 225, 0.24)",
    track: "#8A2E1B",
    scheme: "dark",
  },
  chapterGold: {
    bg: "#F2B84B",
    ink: "#241505",
    muted: "#4A3210",
    accent: "#A33420",
    accent2: "#241505",
    accent3: "#241505",
    surface: "#E3A83C",
    border: "rgba(36, 21, 5, 0.24)",
    track: "#D9A83F",
    scheme: "light",
  },
  chapterFir: {
    bg: "#1F4A33",
    ink: "#F7EFE1",
    muted: "#C3D6C2",
    accent: "#F2B84B",
    accent2: "#FFA98C",
    accent3: "#F7EFE1",
    surface: "#26573D",
    border: "rgba(247, 239, 225, 0.22)",
    track: "#2C5E44",
    scheme: "dark",
  },
  riddleWine: {
    ...DARK_BASE,
    bg: "#3A1626",
    muted: "#E3CFBB",
    accent: "#F2B84B",
    accent2: "#FFA98C",
    accent3: "#F7EFE1",
    surface: "#481D30",
    track: "#54253A",
  },
  spikeEmber: {
    ...DARK_BASE,
    bg: "#1B1210",
    muted: "#D9CDBA",
    accent: "#FFA98C",
    accent2: "#F2B84B",
    accent3: "#F7EFE1",
    surface: "#261A15",
    track: "#33241D",
  },
  mirrorEmber: {
    ...DARK_BASE,
    bg: "#171310",
    accent: "#F2B84B",
    accent2: "#FFA98C",
    accent3: "#F7EFE1",
    surface: "#221B14",
    track: "#2C2418",
  },
  /** s20 top-author trading card: gold certificate world. */
  awardGold: {
    bg: "#F2B84B",
    ink: "#241505",
    muted: "#4A3210",
    accent: "#241505",
    accent2: "#A33420",
    accent3: "#241505",
    surface: "#E3A83C",
    border: "rgba(36, 21, 5, 0.26)",
    track: "#D9A83F",
    scheme: "light",
  },
  /** s21 typo card: gold world, crimson wrong / fir right. */
  typoGold: {
    bg: "#F2B84B",
    ink: "#241505",
    muted: "#4A3210",
    accent: "#A32A16",
    accent2: "#1F4A33",
    accent3: "#241505",
    surface: "#E3A83C",
    border: "rgba(36, 21, 5, 0.26)",
    track: "#D9A83F",
    scheme: "light",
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
  let palette: SlidePalette = PALETTES.emberDark;
  let backdrop: SlideBackdropSpec | null = null;
  let art: SlideTheme["art"] = "none";
  let variant = "dark";

  switch (slide.kind) {
    case "prologue": {
      palette = PALETTES.emberDark;
      backdrop = {
        effect: "heatwave",
        needsGlSlot: true,
        variantClass: "slide-backdrop--top-silk",
        props: {
          colors: ["#F2B84B", "#FFA98C", "#F7EFE1", "#E4593A", "#FFE9C9"],
          backgroundColor: "#171310",
          source: "top",
          tilt: -8,
          spacing: 1.05,
          spread: 1.25,
          stretch: 1.1,
          sharpness: 1.05,
          heat: 1.15,
          fill: 0.42,
          haze: 0.12,
          shimmer: 0.35,
          speed: 0.45,
          grain: 0.05,
          fade: 0.12,
          opacity: 0.92,
          intro: false,
          mouseInteraction: false,
          clickWave: false,
          dpr: 1,
        },
      };
      variant = "prologue";
      break;
    }
    case "chapter": {
      if (slide.id === "s12" || slide.id === "s15") {
        palette = PALETTES.emberDark;
        variant = slide.id === "s12" ? "calendar" : "hours";
        art = slide.id === "s15" ? "blob" : "none";
        break;
      }
      if (slide.data.chapterIndex === 0) {
        palette = PALETTES.chapterCrimson;
        variant = "chapter-crimson";
      } else if (slide.data.chapterIndex === 1) {
        palette = PALETTES.chapterGold;
        variant = "chapter-gold";
      } else {
        palette = PALETTES.chapterFir;
        variant = "chapter-fir";
      }
      break;
    }
    case "riddle": {
      palette = PALETTES.riddleWine;
      art = "blob";
      variant = "riddle";
      break;
    }
    case "spikeDay": {
      palette = PALETTES.spikeEmber;
      backdrop = {
        effect: "lineSpiral",
        needsGlSlot: true,
        variantClass: "slide-backdrop--spiral",
        props: {
          colors: ["#E4593A", "#FFA98C", "#F2B84B", "#FFE9C9"],
          lines: 72,
          layers: 2,
          twist: 0.65,
          speed: 0.35,
          spin: 0.25,
          thickness: 1.8,
          blur: 0.2,
          streaks: 0.7,
          glow: 0.18,
          brightness: 0.5,
          grain: 0.04,
          fade: 0.22,
          opacity: 0.95,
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
      palette = PALETTES.emberDark;
      if (slide.id !== "s16") {
        backdrop = {
          effect: "gradientAscii",
          needsGlSlot: true,
          variantClass: "slide-backdrop--ascii",
          props: {
            colors: ["#171310", "#F2B84B", "#FFA98C"],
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
      palette = PALETTES.mirrorEmber;
      art = "blob";
      variant = slide.id === "s17" ? "award" : "mirror";
      break;
    }
    case "finale": {
      palette = PALETTES.emberDark;
      art = "blob";
      variant = "finale";
      break;
    }
    case "record": {
      if (slide.id === "s20") {
        palette = PALETTES.awardGold;
        variant = "top-author";
      } else if (slide.id === "s21") {
        palette = PALETTES.typoGold;
        variant = "typo";
      } else if (slide.id === "s14") {
        palette = PALETTES.mirrorEmber;
        variant = "compare-lavender";
      } else if (slide.id === "s11") {
        palette = {
          ...PALETTES.spikeEmber,
          accent: "#FFA98C",
          accent2: "#F2B84B",
        };
        variant = "compare-coral";
      } else {
        palette = PALETTES.emberDark;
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
