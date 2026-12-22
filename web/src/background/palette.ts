import type { WaveParams } from "./activity.ts";
import { mulberry32 } from "./hash.ts";

export const PALETTE_VERSION = 1;
export const SCRIM_TARGET_CONTRAST = 4.5;
/** White text (#ffffff) is the worst case for a dark background scrim. */
const TEXT_WHITE: Rgb = { r: 255, g: 255, b: 255 };

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Palette {
  /** paletteId@version, safe for the frame manifest. */
  id: string;
  themeId: string;
  deep: Rgb;
  mid: Rgb;
  accent: Rgb;
  glow: Rgb;
  scrim: Rgb;
  /** Minimal opacity that keeps 4.5:1 against white text for every stop. */
  scrimOpacity: number;
  hex: {
    deep: string;
    mid: string;
    accent: string;
    glow: string;
    scrim: string;
  };
}

interface Theme {
  id: string;
  deep: string;
  mid: string;
  accent: string;
  glow: string;
}

const THEMES: readonly Theme[] = [
  {
    id: "aurora",
    deep: "#050b18",
    mid: "#12294d",
    accent: "#3273e0",
    glow: "#5fb4f0",
  },
  {
    id: "ember",
    deep: "#160806",
    mid: "#471810",
    accent: "#d9552a",
    glow: "#e08a3c",
  },
  {
    id: "tide",
    deep: "#04131a",
    mid: "#0d3b45",
    accent: "#149e93",
    glow: "#46c9c0",
  },
  {
    id: "dusk",
    deep: "#0b0a1f",
    mid: "#2c1e5c",
    accent: "#7c5ce0",
    glow: "#c06ae0",
  },
];

const DEFAULT_THEME: Theme = {
  id: "aurora",
  deep: "#050b18",
  mid: "#12294d",
  accent: "#3273e0",
  glow: "#5fb4f0",
};

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 255) return 255;
  return Math.round(value);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function hexToRgb(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match || match[1] === undefined) return { r: 0, g: 0, b: 0 };
  const value = Number.parseInt(match[1], 16);
  return {
    r: (value >>> 16) & 255,
    g: (value >>> 8) & 255,
    b: value & 255,
  };
}

export function rgbToHex(rgb: Rgb): string {
  const toHex = (channel: number) =>
    clampChannel(channel).toString(16).padStart(2, "0");
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

export function rgbToCss(rgb: Rgb): string {
  return `rgb(${clampChannel(rgb.r)}, ${clampChannel(rgb.g)}, ${clampChannel(rgb.b)})`;
}

function formatAlpha(alpha: number): string {
  return String(Number(clamp(alpha, 0, 1).toFixed(3)));
}

export function rgbaToCss(rgb: Rgb, alpha: number): string {
  return `rgba(${clampChannel(rgb.r)}, ${clampChannel(rgb.g)}, ${clampChannel(rgb.b)}, ${formatAlpha(alpha)})`;
}

/** Alpha-composite foreground over background in sRGB channels (WCAG math). */
export function compositeOver(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  const a = clamp(alpha, 0, 1);
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  };
}

export function relativeLuminance(rgb: Rgb): number {
  const linear = (channel: number): number => {
    const s = clamp(channel, 0, 255) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b)
  );
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Minimal scrim opacity so white text keeps target contrast over any stop. */
export function computeScrimOpacity(
  stops: readonly Rgb[],
  scrim: Rgb,
  targetContrast = SCRIM_TARGET_CONTRAST,
): number {
  if (stops.length === 0) return 0;
  const meets = (alpha: number): boolean =>
    stops.every(
      (stop) =>
        contrastRatio(TEXT_WHITE, compositeOver(scrim, stop, alpha)) >=
        targetContrast,
    );
  if (meets(0)) return 0;
  let low = 0;
  let high = 1;
  if (!meets(high)) return 1;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const mid = (low + high) / 2;
    if (meets(mid)) high = mid;
    else low = mid;
  }
  return Math.min(1, Math.ceil(high * 1000) / 1000);
}

function scaleRgb(rgb: Rgb, factor: number): Rgb {
  return {
    r: clampChannel(rgb.r * factor),
    g: clampChannel(rgb.g * factor),
    b: clampChannel(rgb.b * factor),
  };
}

function shiftWarmth(rgb: Rgb, warmth: number): Rgb {
  const w = clamp(warmth, -1, 1);
  return {
    r: clampChannel(rgb.r * (1 + 0.1 * w)),
    g: clampChannel(rgb.g * (1 + 0.02 * w)),
    b: clampChannel(rgb.b * (1 - 0.1 * w)),
  };
}

export function createPalette(
  seed: number,
  mood: Pick<WaveParams, "nightShare" | "energy" | "warmth">,
): Palette {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const themeIndex = Math.min(
    THEMES.length - 1,
    Math.floor(rng() * THEMES.length),
  );
  const theme = THEMES[themeIndex] ?? DEFAULT_THEME;
  const jitter = (hex: string): Rgb => {
    const base = hexToRgb(hex);
    return {
      r: clampChannel(base.r * (0.94 + rng() * 0.12)),
      g: clampChannel(base.g * (0.94 + rng() * 0.12)),
      b: clampChannel(base.b * (0.94 + rng() * 0.12)),
    };
  };

  const jitteredDeep = jitter(theme.deep);
  const jitteredMid = jitter(theme.mid);
  const jitteredAccent = jitter(theme.accent);
  const jitteredGlow = jitter(theme.glow);

  const nightShare = clamp(mood.nightShare, 0, 1);
  const energy = clamp(mood.energy, 0, 1);
  const warmth = clamp(mood.warmth, -1, 1);

  const deep = scaleRgb(jitteredDeep, 1 - nightShare * 0.35);
  const mid = scaleRgb(
    jitteredMid,
    (1 - nightShare * 0.25) * (0.92 + energy * 0.16),
  );
  const accent = shiftWarmth(jitteredAccent, warmth);
  const glow = shiftWarmth(jitteredGlow, warmth * 0.8);
  const scrim = deep;
  const scrimOpacity = computeScrimOpacity([deep, mid, accent, glow], scrim);

  return {
    id: `${theme.id}@${PALETTE_VERSION}`,
    themeId: theme.id,
    deep,
    mid,
    accent,
    glow,
    scrim,
    scrimOpacity,
    hex: {
      deep: rgbToHex(deep),
      mid: rgbToHex(mid),
      accent: rgbToHex(accent),
      glow: rgbToHex(glow),
      scrim: rgbToHex(scrim),
    },
  };
}

/** CSS fallback for the final rung of the degradation ladder (no oklch/hsl). */
export function paletteToCssGradient(palette: Palette): string {
  const scrim = rgbaToCss(palette.scrim, palette.scrimOpacity);
  return [
    `linear-gradient(0deg, ${scrim}, ${scrim})`,
    `radial-gradient(75% 55% at 18% 12%, ${rgbaToCss(palette.glow, 0.42)} 0%, ${rgbaToCss(palette.glow, 0)} 70%)`,
    `radial-gradient(70% 60% at 82% 86%, ${rgbaToCss(palette.accent, 0.38)} 0%, ${rgbaToCss(palette.accent, 0)} 72%)`,
    `linear-gradient(165deg, ${palette.hex.deep} 0%, ${palette.hex.mid} 52%, ${palette.hex.deep} 100%)`,
  ].join(", ");
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws the same palette as the CSS gradient with Canvas 2D (PNG fallback). */
export function drawCssGradientFallback(
  ctx: Canvas2D,
  width: number,
  height: number,
  palette: Palette,
): void {
  const base = ctx.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, palette.hex.deep);
  base.addColorStop(0.52, palette.hex.mid);
  base.addColorStop(1, palette.hex.deep);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  const radius = Math.max(width, height);
  const glow = ctx.createRadialGradient(
    width * 0.18,
    height * 0.12,
    0,
    width * 0.18,
    height * 0.12,
    radius * 0.62,
  );
  glow.addColorStop(0, rgbaToCss(palette.glow, 0.42));
  glow.addColorStop(1, rgbaToCss(palette.glow, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const accent = ctx.createRadialGradient(
    width * 0.82,
    height * 0.86,
    0,
    width * 0.82,
    height * 0.86,
    radius * 0.55,
  );
  accent.addColorStop(0, rgbaToCss(palette.accent, 0.38));
  accent.addColorStop(1, rgbaToCss(palette.accent, 0));
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = rgbaToCss(palette.scrim, palette.scrimOpacity);
  ctx.fillRect(0, 0, width, height);
}
