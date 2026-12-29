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
  /** Flat SVG art variant: aurora edge band or none. */
  art: "aurora" | "none";
  backdrop: SlideBackdropSpec | null;
  variant: string;
  style: Record<string, string>;
}

/*
 * Owner references ref_01 / ref_06 (Wrapped 2025/2026): matte charcoal
 * stage, pastel accent typography (lime / periwinkle / salmon), rainbow
 * thermal aurora hugging the edges, centered sparse statements.
 */
const DARK_BASE = {
  ink: "#FFFFFF",
  muted: "#A6A6A6",
  border: "rgba(255, 255, 255, 0.14)",
  scheme: "dark" as const,
};

export const PALETTES = {
  /** Charcoal stage: lime hero, periwinkle + salmon support. */
  charcoal: {
    ...DARK_BASE,
    bg: "#191919",
    accent: "#D4F651",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#232323",
    track: "#2E2E2E",
  },
  chapterViolet: {
    bg: "#35287A",
    ink: "#FFFFFF",
    muted: "#C9C2F0",
    accent: "#D4F651",
    accent2: "#FFA494",
    accent3: "#FFE08A",
    surface: "#2E2269",
    border: "rgba(255, 255, 255, 0.24)",
    track: "#443399",
    scheme: "dark",
  },
  chapterCrimson: {
    bg: "#B3282D",
    ink: "#FFFFFF",
    muted: "#F2C9C4",
    accent: "#FFE08A",
    accent2: "#D4F651",
    accent3: "#FFFFFF",
    surface: "#9E2226",
    border: "rgba(255, 255, 255, 0.24)",
    track: "#C4363B",
    scheme: "dark",
  },
  chapterPine: {
    bg: "#1E5C3F",
    ink: "#FFFFFF",
    muted: "#BFDCCB",
    accent: "#D4F651",
    accent2: "#FFE08A",
    accent3: "#B5A7FF",
    surface: "#194F36",
    border: "rgba(255, 255, 255, 0.22)",
    track: "#2A6E4E",
    scheme: "dark",
  },
  riddleViolet: {
    ...DARK_BASE,
    bg: "#241A4E",
    muted: "#BCB4DE",
    accent: "#B5A7FF",
    accent2: "#D4F651",
    accent3: "#FFA494",
    surface: "#2E2263",
    track: "#3A2B7A",
  },
  spikeSalmon: {
    ...DARK_BASE,
    bg: "#191919",
    muted: "#C9BDB4",
    accent: "#FFA494",
    accent2: "#D4F651",
    accent3: "#B5A7FF",
    surface: "#232323",
    track: "#2E2E2E",
  },
  mirrorCharcoal: {
    ...DARK_BASE,
    bg: "#191919",
    accent: "#B5A7FF",
    accent2: "#D4F651",
    accent3: "#FFA494",
    surface: "#232323",
    track: "#2E2E2E",
  },
  /** s20 top-author card: charcoal + lime hero, holo violet card. */
  awardCard: {
    ...DARK_BASE,
    bg: "#191919",
    accent: "#D4F651",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#232323",
    track: "#2E2E2E",
  },
  /** s21 typo card: charcoal, salmon wrong / lime right. */
  typoCard: {
    ...DARK_BASE,
    bg: "#191919",
    accent: "#FFA494",
    accent2: "#D4F651",
    accent3: "#B5A7FF",
    surface: "#232323",
    track: "#2E2E2E",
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
      backdrop = {
        effect: "heatwave",
        needsGlSlot: true,
        variantClass: "slide-backdrop--top-silk",
        props: {
          // Rainbow thermal aurora from the owner references.
          colors: ["#FF4D6D", "#FFB86B", "#D4F651", "#7CF5E4", "#B5A7FF"],
          backgroundColor: "#191919",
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
        palette = PALETTES.charcoal;
        variant = slide.id === "s12" ? "calendar" : "hours";
        art = slide.id === "s15" ? "aurora" : "none";
        break;
      }
      if (slide.data.chapterIndex === 0) {
        palette = PALETTES.chapterViolet;
        variant = "chapter-violet";
      } else if (slide.data.chapterIndex === 1) {
        palette = PALETTES.chapterCrimson;
        variant = "chapter-crimson";
      } else {
        palette = PALETTES.chapterPine;
        variant = "chapter-pine";
      }
      break;
    }
    case "riddle": {
      palette = PALETTES.riddleViolet;
      art = "aurora";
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
            colors: ["#191919", "#B5A7FF", "#D4F651"],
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
      art = "aurora";
      variant = "finale";
      break;
    }
    case "record": {
      if (slide.id === "s20") {
        palette = PALETTES.awardCard;
        variant = "top-author";
      } else if (slide.id === "s21") {
        palette = PALETTES.typoCard;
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
