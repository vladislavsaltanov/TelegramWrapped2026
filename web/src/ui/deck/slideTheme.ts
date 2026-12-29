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
 * Wrapped 2026 world system (DECISIONS #65): neutral charcoal stage,
 * one electric accent world per segment, thermal blob edges kept for
 * slides without a WebGL backdrop.
 */
const DARK_BASE = {
  ink: "#FFFFFF",
  muted: "#A9A9A9",
  border: "rgba(255, 255, 255, 0.14)",
  scheme: "dark" as const,
};

export const PALETTES = {
  /** Default charcoal stage: lime hero, periwinkle + salmon support. */
  charcoal: {
    ...DARK_BASE,
    bg: "#181818",
    accent: "#D5FA69",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#242424",
    track: "#333333",
  },
  chapterCobalt: {
    bg: "#2B3BFF",
    ink: "#FFFFFF",
    muted: "#C9D0FF",
    accent: "#D5FA69",
    accent2: "#F2E9D8",
    accent3: "#FFFFFF",
    surface: "#2331D6",
    border: "rgba(255, 255, 255, 0.28)",
    track: "#2230C9",
    scheme: "dark",
  },
  chapterLime: {
    bg: "#D4F651",
    ink: "#131315",
    muted: "#3C4A0A",
    accent: "#131315",
    accent2: "#2B3BFF",
    accent3: "#131315",
    surface: "#C4E63F",
    border: "rgba(19, 19, 21, 0.24)",
    track: "#BBD944",
    scheme: "light",
  },
  chapterButter: {
    bg: "#FFD84D",
    ink: "#171006",
    muted: "#5C440C",
    accent: "#171006",
    accent2: "#A32A16",
    accent3: "#171006",
    surface: "#F2C93B",
    border: "rgba(23, 16, 6, 0.24)",
    track: "#E6BF3C",
    scheme: "light",
  },
  riddleViolet: {
    ...DARK_BASE,
    bg: "#221547",
    muted: "#B8B0D8",
    accent: "#B5A7FF",
    accent2: "#D5FA69",
    accent3: "#FFFFFF",
    surface: "#2D1C60",
    track: "#38256E",
  },
  spikeSalmon: {
    ...DARK_BASE,
    bg: "#181818",
    muted: "#C9BDB4",
    accent: "#FFA494",
    accent2: "#D5FA69",
    accent3: "#F2E9D8",
    surface: "#242424",
    track: "#333333",
  },
  mirrorCharcoal: {
    ...DARK_BASE,
    bg: "#181818",
    accent: "#B5A7FF",
    accent2: "#D5FA69",
    accent3: "#FFA494",
    surface: "#242424",
    track: "#333333",
  },
  /** s20 top-author trading card: butter certificate world. */
  awardGold: {
    bg: "#FFD84D",
    ink: "#171006",
    muted: "#5C440C",
    accent: "#171006",
    accent2: "#A32A16",
    accent3: "#171006",
    surface: "#F2C93B",
    border: "rgba(23, 16, 6, 0.26)",
    track: "#E6BF3C",
    scheme: "light",
  },
  /** s21 typo card: butter world, crimson wrong / fir right. */
  typoGold: {
    bg: "#FFD84D",
    ink: "#171006",
    muted: "#5C440C",
    accent: "#A32A16",
    accent2: "#1F4A33",
    accent3: "#171006",
    surface: "#F2C93B",
    border: "rgba(23, 16, 6, 0.26)",
    track: "#E6BF3C",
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
          // Thermal band colors from the 2026 identity: periwinkle / lime /
          // olive / cream over charcoal.
          colors: ["#B1A4F5", "#D4F651", "#6E7C2C", "#F2E9D8", "#3A4A8C"],
          backgroundColor: "#181818",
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
        art = slide.id === "s15" ? "blob" : "none";
        break;
      }
      if (slide.data.chapterIndex === 0) {
        palette = PALETTES.chapterCobalt;
        variant = "chapter-cobalt";
      } else if (slide.data.chapterIndex === 1) {
        palette = PALETTES.chapterLime;
        variant = "chapter-lime";
      } else {
        palette = PALETTES.chapterButter;
        variant = "chapter-butter";
      }
      break;
    }
    case "riddle": {
      palette = PALETTES.riddleViolet;
      art = "blob";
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
          colors: ["#FFA494", "#E4593A", "#D4F651", "#F2E9D8"],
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
      palette = PALETTES.charcoal;
      if (slide.id !== "s16") {
        backdrop = {
          effect: "gradientAscii",
          needsGlSlot: true,
          variantClass: "slide-backdrop--ascii",
          props: {
            colors: ["#181818", "#B5A7FF", "#D5FA69"],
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
      art = "blob";
      variant = slide.id === "s17" ? "award" : "mirror";
      break;
    }
    case "finale": {
      palette = PALETTES.charcoal;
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
        palette = PALETTES.mirrorCharcoal;
        variant = "compare-lavender";
      } else if (slide.id === "s11") {
        palette = {
          ...PALETTES.spikeSalmon,
          accent: "#FFA494",
          accent2: "#D5FA69",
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
