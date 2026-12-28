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
  /** SVG ambient aura stops [innerColor, outerTint] rendered via SVG radialGradient in backdrop layer. */
  aura: [string, string] | null;
  backdrop: SlideBackdropSpec | null;
  variant: string;
  /** Inline CSS custom properties for the slide article root. */
  style: Record<string, string>;
}

const DARK_BASE = {
  ink: "#F5F1E8",
  muted: "#C9C5D1",
  border: "rgba(245, 241, 232, 0.14)",
  scheme: "dark" as const,
};

export const PALETTES = {
  charcoalLime: {
    ...DARK_BASE,
    bg: "#131315",
    accent: "#D5FA69",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#1D1D22",
    track: "#2E2E37",
  },
  chapterLime: {
    bg: "#D4FF4F",
    ink: "#121412",
    muted: "#2E3D16",
    accent: "#121412",
    accent2: "#2B3BFF",
    accent3: "#1E2CD6",
    surface: "#C2F039",
    border: "rgba(18, 20, 18, 0.2)",
    track: "rgba(18, 20, 18, 0.18)",
    scheme: "light",
  },
  chapterCobalt: {
    bg: "#2B3BFF",
    ink: "#F5F1E8",
    muted: "#E0E4FF",
    accent: "#D5FA69",
    accent2: "#FFA494",
    accent3: "#A9E4FF",
    surface: "#3544FF",
    border: "rgba(245, 241, 232, 0.26)",
    track: "rgba(245, 241, 232, 0.24)",
    scheme: "dark",
  },
  chapterButter: {
    bg: "#FFD84D",
    ink: "#121412",
    muted: "#3D300C",
    accent: "#1E2CD6",
    accent2: "#121412",
    accent3: "#1E2CD6",
    surface: "#F5CA3B",
    border: "rgba(18, 20, 18, 0.2)",
    track: "rgba(18, 20, 18, 0.18)",
    scheme: "light",
  },
  riddleViolet: {
    ...DARK_BASE,
    bg: "#221547",
    muted: "#D8D0FF",
    accent: "#D5FA69",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#2E1E5C",
    track: "#3E2A73",
  },
  spikeCoral: {
    ...DARK_BASE,
    bg: "#150F14",
    muted: "#D8CDD6",
    accent: "#FFA494",
    accent2: "#FFD84D",
    accent3: "#B5A7FF",
    surface: "#221822",
    track: "#382737",
  },
  mirrorDark: {
    ...DARK_BASE,
    bg: "#131315",
    accent: "#B5A7FF",
    accent2: "#D5FA69",
    accent3: "#FFA494",
    surface: "#1E1D26",
    track: "#312F40",
  },
  awardIndigo: {
    ...DARK_BASE,
    bg: "#1B1440",
    muted: "#DCD5FF",
    accent: "#FFD84D",
    accent2: "#B5A7FF",
    accent3: "#FFA494",
    surface: "#282052",
    track: "#3B2F70",
  },
  finaleDark: {
    ...DARK_BASE,
    bg: "#131315",
    accent: "#D5FA69",
    accent2: "#FFA494",
    accent3: "#B5A7FF",
    surface: "#1B1B1F",
    track: "#2C2C34",
  },
  recordPlum: {
    ...DARK_BASE,
    bg: "#14121D",
    muted: "#CFC8E8",
    accent: "#B5A7FF",
    accent2: "#D5FA69",
    accent3: "#FFA494",
    surface: "#221D35",
    track: "#352D4E",
  },
  typoButter: {
    bg: "#FFD84D",
    ink: "#121412",
    muted: "#3D300C",
    accent: "#A81232",
    accent2: "#1E2CD6",
    accent3: "#121412",
    surface: "#F4CB3E",
    border: "rgba(18, 20, 18, 0.24)",
    track: "rgba(18, 20, 18, 0.2)",
    scheme: "light",
  },
  dmLavender: {
    ...DARK_BASE,
    bg: "#131315",
    accent: "#B5A7FF",
    accent2: "#D5FA69",
    accent3: "#FFA494",
    surface: "#1C1B24",
    track: "#2E2D3C",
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
  let palette: SlidePalette = PALETTES.charcoalLime;
  let aura: [string, string] | null = null;
  let backdrop: SlideBackdropSpec | null = null;
  let variant = "dark";

  switch (slide.kind) {
    case "prologue": {
      palette = PALETTES.charcoalLime;
      aura = ["#8C6BFF", "#2B3BFF"];
      backdrop = {
        effect: "heatwave",
        needsGlSlot: true,
        variantClass: "slide-backdrop--top-silk",
        props: {
          colors: ["#D5FA69", "#B5A7FF", "#8FE8FF", "#FF8FA8", "#F2FFD9"],
          backgroundColor: "#131315",
          source: "top",
          tilt: -8,
          spacing: 1.05,
          spread: 1.25,
          stretch: 1.1,
          sharpness: 1.35,
          heat: 1.15,
          fill: 0.42,
          haze: 0.12,
          shimmer: 0.35,
          speed: 0.45,
          grain: 0.05,
          fade: 0.12,
          opacity: 1,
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
        palette =
          slide.id === "s12" ? PALETTES.charcoalLime : PALETTES.dmLavender;
        aura =
          slide.id === "s12" ? ["#D5FA69", "#3E6B1E"] : ["#B5A7FF", "#35257A"];
        variant = slide.id === "s12" ? "calendar" : "hours";
        break;
      }
      if (slide.data.chapterIndex === 0) {
        palette = PALETTES.chapterLime;
        variant = "chapter-lime";
      } else if (slide.data.chapterIndex === 1) {
        palette = PALETTES.chapterCobalt;
        variant = "chapter-cobalt";
      } else {
        palette = PALETTES.chapterButter;
        variant = "chapter-butter";
      }
      break;
    }
    case "riddle": {
      palette = PALETTES.riddleViolet;
      aura = ["#7C5CFF", "#B5A7FF"];
      variant = "riddle";
      break;
    }
    case "spikeDay": {
      palette = PALETTES.spikeCoral;
      aura = ["#FF5C39", "#FFA494"];
      backdrop = {
        effect: "lineSpiral",
        needsGlSlot: true,
        variantClass: "slide-backdrop--spiral",
        props: {
          colors: ["#FF5C39", "#FFA494", "#FFD84D", "#FF7E9D"],
          lines: 72,
          layers: 2,
          twist: 0.42,
          speed: 0.35,
          spin: 0.25,
          glow: 0.45,
          brightness: 0.95,
          grain: 0.04,
          fade: 0.22,
          opacity: 0.92,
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
      palette = PALETTES.charcoalLime;
      aura = ["#D5FA69", "#B5A7FF"];
      if (slide.id !== "s16") {
        backdrop = {
          effect: "gradientAscii",
          needsGlSlot: true,
          variantClass: "slide-backdrop--ascii",
          props: {
            colors: ["#131315", "#D5FA69", "#B5A7FF"],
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
      if (slide.id === "s17") {
        palette = PALETTES.awardIndigo;
        aura = ["#FFD84D", "#6C4DFF"];
        variant = "award";
      } else {
        palette = PALETTES.mirrorDark;
        aura = ["#8B6DFF", "#B5A7FF"];
        variant = "mirror";
      }
      break;
    }
    case "finale": {
      palette = PALETTES.finaleDark;
      aura = ["#B5A7FF", "#D5FA69"];
      variant = "finale";
      break;
    }
    case "record": {
      if (slide.id === "s20") {
        palette = PALETTES.recordPlum;
        aura = ["#8B6DFF", "#D5FA69"];
        variant = "top-author";
      } else if (slide.id === "s21") {
        palette = PALETTES.typoButter;
        variant = "typo";
      } else if (slide.id === "s14") {
        palette = PALETTES.dmLavender;
        variant = "compare-lavender";
      } else if (slide.id === "s11") {
        palette = {
          ...PALETTES.charcoalLime,
          accent: "#FFA494",
          accent2: "#B5A7FF",
        };
        variant = "compare-coral";
      } else {
        palette = PALETTES.charcoalLime;
        variant = "record";
      }
      break;
    }
  }

  return { palette, aura, backdrop, variant, style: paletteVars(palette) };
}
