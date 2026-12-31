import type {
  ChapterData,
  DeckSlide,
  EmojiCount,
  EmotionsData,
  FinaleData,
  Fingerprint,
  MirrorAxis,
  MirrorCard,
  MirrorData,
  MirrorWindow,
  PrologueData,
  RecordData,
  RecordFact,
  RiddleData,
  RiddleOption,
  SpikeDayData,
  TiltSummary,
  WindowSnapshot,
  WordCount,
  WordsData,
  YoyCard,
  YoyData,
} from "@tgwrapped/contracts";
import { texts } from "../ui/texts.ts";
import { FONT_CONDENSED, FONT_DISPLAY, FONT_FAMILY } from "./fonts.ts";

export interface RenderAssets {
  width: number;
  height: number;
}

export const CANONICAL_WIDTH = 1080;
export const CANONICAL_HEIGHT = 1350;
export const T_END = 1;

const SEGMENT_SEC = 30;
const MARGIN = 88;
/* Warm graphite story palette — the exported card must read like the deck. */
const BG = "#161519";
const INK = "#f6f2eb";
const MUTED = "rgba(246,242,235,0.74)";
const FAINT = "rgba(246,242,235,0.5)";
const PANEL = "rgba(246,242,235,0.06)";
const PANEL_SOFT = "rgba(246,242,235,0.04)";
const PANEL_STRONG = "rgba(246,242,235,0.1)";
const STROKE = "rgba(246,242,235,0.16)";
const TRACK = "rgba(246,242,235,0.12)";
const ACCENT = "#79c98f";
export const ACCENT_FILL = "#bfe6c9";
const SECONDARY = "#f3a664";

interface RenderPalette {
  accent: string;
  secondary: string;
}

const PALETTE: RenderPalette = { accent: ACCENT, secondary: SECONDARY };

export type Canvas2D =
  CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/* ---------- number / label formatting ---------- */

function isNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatPercent(value: unknown): string {
  if (!isNum(value)) return texts.slides.emptyValue;
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

function formatNumber(value: unknown, digits = 1): string {
  if (!isNum(value)) return texts.slides.emptyValue;
  return String(Number(value.toFixed(digits)));
}

function formatHour(value: unknown): string {
  if (!isNum(value)) return texts.slides.emptyValue;
  const hour = Math.max(0, Math.min(23, Math.round(value)));
  return `${String(hour).padStart(2, "0")}:00`;
}

function formatDuration(value: unknown): string {
  if (!isNum(value)) return texts.slides.emptyValue;
  if (value < 60) return `${Math.round(value)} ${texts.slides.secShort}`;
  return `${formatNumber(value / 60, 1)} ${texts.slides.minShort}`;
}

function formatScalar(value: string | number | boolean | null | undefined) {
  if (value === null || value === undefined) return texts.slides.emptyValue;
  if (typeof value === "boolean") {
    return value ? texts.slides.yes : texts.slides.no;
  }
  if (typeof value === "number") return formatNumber(value, 2);
  return value;
}

function personLabel(
  id: string | null | undefined,
  name?: string | null,
): string {
  if (typeof name === "string" && name.trim() !== "") return name;
  if (!id) return texts.slides.unknownPerson;
  const match = /^p(\d+)$/.exec(id);
  if (match) return `${texts.slides.person} ${Number(match[1])}`;
  return texts.slides.unknownPerson;
}

function axisLabel(code: string): string {
  const labels: Readonly<Record<string, string>> = texts.slides.axisLabels;
  return labels[code] ?? code;
}

function riddleKindLabel(kind: RiddleData["riddle"]): string {
  const labels: Readonly<Record<string, string>> = texts.slides.riddleKinds;
  return labels[kind] ?? "";
}

function participantNames(participants: MirrorData["participants"]) {
  const names = new Map<string, string | null>();
  for (const participant of participants) {
    names.set(participant.id, participant.name);
  }
  return names;
}

/* ---------- text drawing ---------- */

type FontRole = "body" | "display" | "condensed";

/**
 * Every stack keeps Onest as a fallback so the exported card degrades to the
 * body face when a display face is unavailable.
 */
function setFont(
  ctx: Canvas2D,
  size: number,
  weight = 700,
  role: FontRole = "body",
): void {
  const px = Math.max(1, Math.round(size));
  const family =
    role === "display"
      ? `"${FONT_DISPLAY}", "${FONT_FAMILY}"`
      : role === "condensed"
        ? `"${FONT_CONDENSED}", "${FONT_FAMILY}"`
        : `"${FONT_FAMILY}"`;
  ctx.font = `${weight} ${px}px ${family}, system-ui, -apple-system, "Segoe UI", sans-serif`;
}

function ellipsize(ctx: Canvas2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1) {
    end -= 1;
    const candidate = `${text.slice(0, end)}…`;
    if (ctx.measureText(candidate).width <= maxWidth) return candidate;
  }
  return "…";
}

function truncateLine(
  ctx: Canvas2D,
  text: string,
  maxWidth: number,
  forceEllipsis: boolean,
): string {
  if (!forceEllipsis && ctx.measureText(text).width <= maxWidth) return text;
  const marked = `${text}…`;
  if (ctx.measureText(marked).width <= maxWidth) return marked;
  return ellipsize(ctx, text, maxWidth);
}

function splitLongToken(
  ctx: Canvas2D,
  token: string,
  maxWidth: number,
): string[] {
  const parts: string[] = [];
  let chunk = "";
  for (const char of token) {
    const candidate = chunk + char;
    if (chunk !== "" && ctx.measureText(candidate).width > maxWidth) {
      parts.push(chunk);
      chunk = char;
    } else {
      chunk = candidate;
    }
  }
  if (chunk !== "") parts.push(chunk);
  return parts;
}

function wrapLines(ctx: Canvas2D, text: string, maxWidth: number): string[] {
  const words = text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current === "" ? word : `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current !== "") {
      lines.push(current);
      current = "";
    }
    if (ctx.measureText(word).width <= maxWidth) {
      current = word;
    } else if (word.length > 24) {
      // Only break exceptionally long non-word tokens (URLs/hashes); keep real words intact.
      const parts = splitLongToken(ctx, word, maxWidth);
      for (let index = 0; index < parts.length - 1; index += 1) {
        const part = parts[index];
        if (part !== undefined) lines.push(part);
      }
      current = parts[parts.length - 1] ?? "";
    } else {
      lines.push(word);
      current = "";
    }
  }
  if (current !== "") lines.push(current);
  return lines;
}

interface LayoutBlock {
  lines: string[];
  size: number;
  lineHeight: number;
  truncated: boolean;
}

interface FittedLayoutOptions {
  maxSize: number;
  minSize: number;
  weight: number;
  maxLines: number;
  maxHeight?: number;
  lineHeightRatio?: number;
  role?: FontRole;
}

function paintLayout(
  ctx: Canvas2D,
  layout: LayoutBlock,
  x: number,
  baseline: number,
  maxWidth: number,
  weight: number,
  color: string,
  align: CanvasTextAlign,
  role: FontRole = "body",
): number {
  setFont(ctx, layout.size, weight, role);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  const lines = layout.lines;
  if (lines.length === 0) return baseline;
  let cursor = baseline;
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? "";
    const isLast = index === lines.length - 1;
    const line =
      layout.truncated && isLast
        ? truncateLine(ctx, raw, maxWidth, true)
        : ellipsize(ctx, raw, maxWidth);
    ctx.fillText(line, x, cursor);
    cursor += layout.lineHeight;
  }
  return cursor - layout.lineHeight;
}

function layoutFitted(
  ctx: Canvas2D,
  text: string,
  maxWidth: number,
  opts: FittedLayoutOptions,
): LayoutBlock {
  const ratio = opts.lineHeightRatio ?? 1.2;
  let size = Math.max(8, opts.maxSize);
  const minSize = Math.max(8, Math.min(opts.minSize, size));
  const compute = (fontSize: number): LayoutBlock => {
    setFont(ctx, fontSize, opts.weight, opts.role ?? "body");
    return {
      lines: wrapLines(ctx, text, maxWidth),
      size: fontSize,
      lineHeight: Math.round(fontSize * ratio),
      truncated: false,
    };
  };
  let layout = compute(size);
  const maxHeight = opts.maxHeight ?? Number.POSITIVE_INFINITY;
  while (
    size > minSize &&
    (layout.lines.length > opts.maxLines ||
      layout.lines.length * layout.lineHeight > maxHeight)
  ) {
    size = Math.max(minSize, size - 3);
    layout = compute(size);
  }
  let lines = layout.lines;
  let truncated = false;
  if (lines.length > opts.maxLines) {
    lines = lines.slice(0, opts.maxLines);
    truncated = true;
  }
  const maxLinesByHeight = Math.max(
    1,
    Math.floor(maxHeight / layout.lineHeight),
  );
  if (lines.length > maxLinesByHeight) {
    lines = lines.slice(0, maxLinesByHeight);
    truncated = true;
  }
  return {
    lines,
    size: layout.size,
    lineHeight: layout.lineHeight,
    truncated,
  };
}

function drawFitted(
  ctx: Canvas2D,
  text: string,
  x: number,
  baseline: number,
  maxWidth: number,
  opts: {
    size: number;
    minSize?: number;
    weight?: number;
    maxLines?: number;
    maxHeight?: number;
    color?: string;
    align?: CanvasTextAlign;
    lineHeightRatio?: number;
    role?: FontRole;
  },
): number {
  const weight = opts.weight ?? 700;
  const maxLines = opts.maxLines ?? 1;
  const minSize =
    opts.minSize ??
    Math.max(10, Math.round(opts.size * (maxLines > 1 ? 0.55 : 0.7)));
  const layoutOpts: FittedLayoutOptions = {
    maxSize: opts.size,
    minSize,
    weight,
    maxLines,
    ...(opts.maxHeight === undefined ? {} : { maxHeight: opts.maxHeight }),
    ...(opts.lineHeightRatio === undefined
      ? {}
      : { lineHeightRatio: opts.lineHeightRatio }),
    ...(opts.role === undefined ? {} : { role: opts.role }),
  };
  const layout = layoutFitted(ctx, text, maxWidth, layoutOpts);
  return paintLayout(
    ctx,
    layout,
    x,
    baseline,
    maxWidth,
    weight,
    opts.color ?? INK,
    opts.align ?? "left",
    opts.role ?? "body",
  );
}

/* ---------- shapes ---------- */

function roundRectPath(
  ctx: Canvas2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(
    0,
    Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2),
  );
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function fillPanel(
  ctx: Canvas2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 28,
  fill = PANEL,
  stroke?: string,
): void {
  if (width <= 0 || height <= 0) return;
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke !== undefined) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawBar(
  ctx: Canvas2D,
  x: number,
  y: number,
  width: number,
  height: number,
  fraction: number,
  color: string,
  track = TRACK,
): void {
  const barWidth = Math.max(0, width);
  const barHeight = Math.max(1, height);
  const clamped = isNum(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  fillPanel(ctx, x, y, barWidth, barHeight, barHeight / 2, track);
  const filled = barWidth * clamped;
  if (filled > 0.5) {
    fillPanel(
      ctx,
      x,
      y,
      Math.max(barHeight, filled),
      barHeight,
      barHeight / 2,
      color,
    );
  }
}

function drawCheck(
  ctx: Canvas2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, size * 0.16);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.4, cy);
  ctx.lineTo(cx - size * 0.1, cy + size * 0.32);
  ctx.lineTo(cx + size * 0.45, cy - size * 0.32);
  ctx.stroke();
}

/** Deterministic 0..1 stream so the grain is identical on every export. */
function grainRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BackgroundPaletteStops {
  topInner: string;
  topMid: string;
  topOuter: string;
  bottomInner: string;
  bottomMid: string;
  bottomOuter: string;
}

const BACKDROP_PALETTES: Readonly<Record<string, BackgroundPaletteStops>> = {
  "pine-champagne": {
    topInner: "rgba(147, 211, 244, 0.24)",
    topMid: "rgba(121, 201, 143, 0.30)",
    topOuter: "rgba(243, 166, 100, 0.14)",
    bottomInner: "rgba(243, 166, 100, 0.26)",
    bottomMid: "rgba(229, 123, 118, 0.20)",
    bottomOuter: "rgba(121, 201, 143, 0.14)",
  },
  "hearth-coral": {
    topInner: "rgba(243, 166, 100, 0.28)",
    topMid: "rgba(229, 123, 118, 0.32)",
    topOuter: "rgba(138, 48, 52, 0.18)",
    bottomInner: "rgba(229, 123, 118, 0.28)",
    bottomMid: "rgba(243, 166, 100, 0.24)",
    bottomOuter: "rgba(121, 201, 143, 0.10)",
  },
  "winter-twilight": {
    topInner: "rgba(210, 240, 255, 0.24)",
    topMid: "rgba(147, 211, 244, 0.30)",
    topOuter: "rgba(42, 92, 122, 0.20)",
    bottomInner: "rgba(121, 201, 143, 0.24)",
    bottomMid: "rgba(147, 211, 244, 0.24)",
    bottomOuter: "rgba(229, 123, 118, 0.10)",
  },
  "holo-foil": {
    topInner: "rgba(243, 166, 100, 0.26)",
    topMid: "rgba(147, 211, 244, 0.26)",
    topOuter: "rgba(229, 123, 118, 0.18)",
    bottomInner: "rgba(147, 211, 244, 0.24)",
    bottomMid: "rgba(121, 201, 143, 0.20)",
    bottomOuter: "rgba(243, 166, 100, 0.16)",
  },
};

/**
 * Draw palette-matched thermal contour overlay (used both by the offline
 * renderer and layered atop the captured live WebGL canvas during PNG export).
 */
export function drawThermalOverlay(
  ctx: Canvas2D,
  width: number,
  height: number,
  paletteName = "pine-champagne",
): void {
  const stops =
    BACKDROP_PALETTES[paletteName] ?? BACKDROP_PALETTES["pine-champagne"];
  if (!stops) return;

  const top = ctx.createLinearGradient(0, 0, 0, height * 0.44);
  top.addColorStop(0, stops.topInner);
  top.addColorStop(0.45, stops.topMid);
  top.addColorStop(0.75, stops.topOuter);
  top.addColorStop(1, "rgba(19, 19, 22, 0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, width, height * 0.44);

  const bottom = ctx.createLinearGradient(0, height * 0.56, 0, height);
  bottom.addColorStop(0, "rgba(19, 19, 22, 0)");
  bottom.addColorStop(0.32, stops.bottomOuter);
  bottom.addColorStop(0.68, stops.bottomMid);
  bottom.addColorStop(1, stops.bottomInner);
  ctx.fillStyle = bottom;
  ctx.fillRect(0, height * 0.56, width, height * 0.44);

  // Calm center radial vignette matching .grain-gradient__vignette in fx.css.
  const cx = width / 2;
  const cy = height / 2;
  const r = Math.max(width, height) * 0.65;
  if (typeof ctx.createRadialGradient === "function") {
    const vig = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    vig.addColorStop(0, "rgba(19, 19, 22, 0.88)");
    vig.addColorStop(0.55, "rgba(19, 19, 22, 0.58)");
    vig.addColorStop(1, "rgba(19, 19, 22, 0.06)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  } else {
    const centre = ctx.createLinearGradient(0, height * 0.16, 0, height * 0.84);
    centre.addColorStop(0, "rgba(19, 19, 22, 0)");
    centre.addColorStop(0.5, "rgba(19, 19, 22, 0.62)");
    centre.addColorStop(1, "rgba(19, 19, 22, 0)");
    ctx.fillStyle = centre;
    ctx.fillRect(0, height * 0.16, width, height * 0.68);
  }
}

/**
 * Story backdrop: warm graphite, thermal glow along the top and bottom edges,
 * a calm centre for the type, and a film-grain pass.
 */
export function drawBackground(
  ctx: Canvas2D,
  width: number,
  height: number,
  paletteName = "pine-champagne",
): void {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);

  drawThermalOverlay(ctx, width, height, paletteName);

  const random = grainRandom(2026);
  const specks = 1200;
  const size = Math.max(2, Math.round(width / 540));
  for (let index = 0; index < specks; index += 1) {
    const x = Math.round(random() * width);
    const y = Math.round(random() * height);
    const light = random() > 0.5;
    ctx.fillStyle = light
      ? `rgba(246, 242, 235, ${(0.025 + random() * 0.045).toFixed(3)})`
      : `rgba(0, 0, 0, ${(0.04 + random() * 0.07).toFixed(3)})`;
    ctx.fillRect(x, y, size, size);
  }
}

export function drawFooter(ctx: Canvas2D, width: number, height: number): void {
  ctx.fillStyle = "rgba(246, 242, 235, 0.52)";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  setFont(ctx, 22, 700, "condensed");
  ctx.fillText(texts.slides.footer.toUpperCase(), width / 2, height - 30);
}

function drawProgress(
  ctx: Canvas2D,
  width: number,
  height: number,
  t: number,
): void {
  const fraction = isNum(t) ? Math.min(1, Math.max(0, t)) : 1;
  const trackWidth = width - MARGIN * 2;
  const y = height - 114;
  drawBar(ctx, MARGIN, y, trackWidth, 6, 1, "rgba(246,242,235,0.16)");
  if (fraction > 0) {
    drawBar(ctx, MARGIN, y, trackWidth, 6, fraction, "rgba(246,242,235,0.8)");
  }
}

interface ChipItem {
  text: string;
  sub?: string;
}

function drawChips(
  ctx: Canvas2D,
  items: ChipItem[],
  x: number,
  y: number,
  maxWidth: number,
  opts: {
    size?: number;
    chipHeight?: number;
    gapX?: number;
    gapY?: number;
    maxRows?: number;
    fill?: string;
    color?: string;
    subColor?: string;
  } = {},
): number {
  if (items.length === 0) return 0;
  const size = opts.size ?? 28;
  const chipHeight = opts.chipHeight ?? 48;
  const gapX = Math.max(22, opts.gapX ?? 0);
  const gapY = opts.gapY ?? 12;
  const maxRows = opts.maxRows ?? 2;
  const color = opts.color ?? INK;
  const subColor = opts.subColor ?? "rgba(246,242,235,0.62)";
  const subSize = Math.max(12, size - 6);
  let cursorX = x;
  let row = 0;
  let rowsUsed = 0;
  let drewInRow = false;

  for (const item of items) {
    setFont(ctx, size, 600);
    let labelText = item.text;
    let labelWidth = ctx.measureText(labelText).width;
    const subText = item.sub ?? "";
    let subWidth = 0;
    if (subText !== "") {
      setFont(ctx, subSize, 500);
      subWidth = ctx.measureText(subText).width;
    }
    const subGap = subText === "" ? 0 : 8;
    const maxLabelWidth = maxWidth - subWidth - subGap;
    if (labelWidth > maxLabelWidth && maxLabelWidth > 10) {
      setFont(ctx, size, 600);
      labelText = ellipsize(ctx, labelText, maxLabelWidth);
      labelWidth = ctx.measureText(labelText).width;
    }
    const chipWidth = Math.min(
      maxWidth,
      Math.ceil(labelWidth + subWidth + subGap),
    );
    if (drewInRow && cursorX + chipWidth > x + maxWidth) {
      cursorX = x;
      row += 1;
      drewInRow = false;
      if (row >= maxRows) break;
    }
    const chipY = y + row * (chipHeight + gapY);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    setFont(ctx, size, 600);
    ctx.fillStyle = color;
    ctx.fillText(labelText, cursorX, chipY + chipHeight / 2 + size * 0.35);
    if (subText !== "") {
      ctx.textAlign = "left";
      setFont(ctx, subSize, 500);
      ctx.fillStyle = subColor;
      ctx.fillText(
        subText,
        cursorX + labelWidth + subGap,
        chipY + chipHeight / 2 + size * 0.32,
      );
    }
    cursorX += chipWidth + gapX;
    drewInRow = true;
    rowsUsed = Math.max(rowsUsed, row + 1);
  }
  ctx.textAlign = "left";
  return rowsUsed * chipHeight + Math.max(0, rowsUsed - 1) * gapY;
}

function drawWordGrid(
  ctx: Canvas2D,
  words: WordCount[],
  x: number,
  y: number,
  width: number,
  maxItems: number,
  accent: string,
  opts: { cols?: number; rowH?: number; size?: number } = {},
): number {
  const items = words.slice(0, maxItems);
  if (items.length === 0) return 0;
  const cols = opts.cols ?? 2;
  const rowH = opts.rowH ?? 42;
  const size = opts.size ?? 30;
  const colGap = 20;
  const colWidth = (width - colGap * (cols - 1)) / cols;
  let maxCount = 1;
  for (const item of items) {
    if (isNum(item.c) && item.c > maxCount) maxCount = item.c;
  }
  const rows = Math.ceil(items.length / cols);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item) continue;
    const col = index % cols;
    const row = Math.floor(index / cols);
    const cx = x + col * (colWidth + colGap);
    const base = y + row * rowH + size;
    drawFitted(ctx, item.w, cx, base, colWidth - 64, {
      size,
      minSize: 16,
      weight: 600,
      maxLines: 1,
      color: INK,
    });
    setFont(ctx, Math.max(16, size - 6), 500);
    ctx.fillStyle = MUTED;
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(String(item.c), cx + colWidth, base - 2);
    ctx.textAlign = "left";
    drawBar(
      ctx,
      cx,
      y + row * rowH + size + 6,
      colWidth,
      5,
      isNum(item.c) ? item.c / maxCount : 0,
      accent,
    );
  }
  return rows * rowH;
}

function drawWordRows(
  ctx: Canvas2D,
  words: WordCount[],
  x: number,
  y: number,
  width: number,
  maxItems: number,
  accent: string,
  rowH = 30,
  size = 28,
): number {
  const items = words.slice(0, maxItems);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item) continue;
    const base = y + index * rowH + size * 0.8;
    drawFitted(ctx, item.w, x, base, width - 70, {
      size,
      minSize: 16,
      weight: 600,
      maxLines: 1,
      color: INK,
    });
    setFont(ctx, Math.max(14, size - 4), 500);
    ctx.fillStyle = accent;
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(String(item.c), x + width, base);
    ctx.textAlign = "left";
  }
  return items.length * rowH;
}

interface HeaderOptions {
  kicker: string;
  title?: string;
  subtitle?: string;
}

function drawHeader(
  ctx: Canvas2D,
  slide: DeckSlide,
  width: number,
  opts: HeaderOptions,
): number {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ACCENT;
  ctx.globalAlpha = 1;
  setFont(ctx, 32, 800, "condensed");
  ctx.fillText(opts.kicker.toUpperCase(), MARGIN, 150);

  const titleText =
    (opts.title ?? slide.title).trim() !== ""
      ? (opts.title ?? slide.title)
      : texts.slides.genericTitle;
  const lastTitleBaseline = drawFitted(
    ctx,
    titleText,
    MARGIN,
    245,
    width - MARGIN * 2,
    {
      size: 82,
      minSize: 44,
      weight: 800,
      maxLines: 2,
      lineHeightRatio: 1.06,
      color: INK,
      role: "display",
    },
  );
  let cursor = lastTitleBaseline + 40;
  const subtitle = opts.subtitle ?? slide.subtitle;
  if (subtitle !== undefined && subtitle.trim() !== "") {
    const lastSubtitle = drawFitted(
      ctx,
      subtitle,
      MARGIN,
      cursor + 34,
      width - MARGIN * 2,
      {
        size: 38,
        minSize: 26,
        weight: 500,
        maxLines: 2,
        color: MUTED,
      },
    );
    cursor = lastSubtitle + 44;
  }
  return cursor + 8;
}

/* ---------- slide renderers ---------- */

function renderPrologue(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "prologue" }>,
  data: PrologueData,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  const y0 = drawHeader(ctx, slide, width, {
    kicker: texts.slides.prologueKicker,
    title: slide.title.trim() !== "" ? slide.title : texts.slides.prologueTitle,
  });

  const countBase = y0 + 250;
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  drawFitted(
    ctx,
    String(data.msgCount),
    MARGIN,
    countBase,
    width - MARGIN * 2,
    {
      size: 250,
      minSize: 96,
      weight: 800,
      maxLines: 1,
      color: INK,
    },
  );
  ctx.fillStyle = MUTED;
  setFont(ctx, 52, 600);
  ctx.fillText(texts.slides.messages, MARGIN, countBase + 74);

  const gap = 28;
  const cardWidth = (width - MARGIN * 2 - gap) / 2;
  const cardTop = countBase + 140;
  const cardHeight = 168;
  const stats = [
    { value: String(data.activeDays), label: texts.slides.activeDays },
    { value: String(data.participantCount), label: texts.slides.participants },
  ];
  for (let index = 0; index < stats.length; index += 1) {
    const stat = stats[index];
    if (!stat) continue;
    const x = MARGIN + index * (cardWidth + gap);
    fillPanel(ctx, x, cardTop, cardWidth, cardHeight, 28, PANEL, STROKE);
    drawFitted(ctx, stat.value, x + 28, cardTop + 92, cardWidth - 56, {
      size: 84,
      minSize: 44,
      weight: 800,
      maxLines: 1,
      color: index === 0 ? palette.accent : palette.secondary,
    });
    ctx.fillStyle = MUTED;
    setFont(ctx, 32, 500);
    ctx.textAlign = "left";
    ctx.fillText(stat.label, x + 28, cardTop + 138);
  }
  let cursor = cardTop + cardHeight + 28;

  if (data.firstMessage !== null) {
    const first = data.firstMessage;
    const panelHeight = 170;
    fillPanel(
      ctx,
      MARGIN,
      cursor,
      width - MARGIN * 2,
      panelHeight,
      28,
      PANEL,
      STROKE,
    );
    ctx.fillStyle = MUTED;
    setFont(ctx, 32, 500);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.firstMessage, MARGIN + 32, cursor + 56);
    ctx.fillStyle = INK;
    setFont(ctx, 60, 700);
    ctx.fillText(first.day, MARGIN + 32, cursor + 122);
    if (first.authorId !== null) {
      ctx.fillStyle = palette.accent;
      setFont(ctx, 34, 600);
      ctx.textAlign = "right";
      ctx.fillText(
        personLabel(first.authorId),
        width - MARGIN - 32,
        cursor + 122,
      );
      ctx.textAlign = "left";
    }
    cursor += panelHeight + 24;
  }

  const balance = data.balance;
  if (balance !== null && balance.length > 0) {
    const entries = balance.slice(0, 2);
    const rowHeight = 110;
    const panelHeight = 76 + entries.length * rowHeight + 12;
    if (cursor + panelHeight <= height - 150) {
      fillPanel(
        ctx,
        MARGIN,
        cursor,
        width - MARGIN * 2,
        panelHeight,
        28,
        PANEL,
        STROKE,
      );
      ctx.fillStyle = MUTED;
      setFont(ctx, 32, 600);
      ctx.textAlign = "left";
      ctx.fillText(texts.slides.balance, MARGIN + 32, cursor + 52);
      let rowTop = cursor + 78;
      for (const entry of entries) {
        ctx.fillStyle = INK;
        setFont(ctx, 32, 700);
        ctx.textAlign = "left";
        ctx.fillText(
          personLabel(entry.participantId),
          MARGIN + 32,
          rowTop + 28,
        );
        ctx.fillStyle = MUTED;
        setFont(ctx, 26, 500);
        ctx.textAlign = "right";
        ctx.fillText(
          `${formatPercent(entry.msgShare)} ${texts.slides.messages} · ${formatPercent(entry.wordShare)} ${texts.slides.wordsShort}`,
          width - MARGIN - 32,
          rowTop + 28,
        );
        ctx.textAlign = "left";
        drawBar(
          ctx,
          MARGIN + 32,
          rowTop + 42,
          width - MARGIN * 2 - 64,
          10,
          entry.msgShare,
          palette.accent,
        );
        drawBar(
          ctx,
          MARGIN + 32,
          rowTop + 60,
          width - MARGIN * 2 - 64,
          10,
          entry.wordShare,
          SECONDARY,
        );
        rowTop += rowHeight;
      }
      cursor += panelHeight;
    }
  }
}

function renderChapter(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "chapter" }>,
  data: ChapterData,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  const romanIndex = Math.max(0, data.chapterIndex);
  const roman = texts.slides.roman[romanIndex] ?? String(data.chapterIndex + 1);
  const titleText = slide.title.trim() !== "" ? slide.title : data.name;
  const y0 = drawHeader(ctx, slide, width, {
    kicker: `${texts.slides.chapterKicker} ${roman}`,
    title: titleText,
    subtitle: `${data.period.from} — ${data.period.to}`,
  });

  drawFitted(ctx, String(data.msgCount), MARGIN, y0 + 170, width - MARGIN * 2, {
    size: 170,
    minSize: 72,
    weight: 800,
    maxLines: 1,
    color: INK,
  });
  ctx.fillStyle = MUTED;
  setFont(ctx, 42, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.messages, MARGIN, y0 + 232);

  if (data.topParticipantId !== null) {
    drawFitted(
      ctx,
      `${texts.slides.topParticipant}: ${personLabel(data.topParticipantId)}`,
      MARGIN,
      y0 + 296,
      width - MARGIN * 2,
      {
        size: 34,
        minSize: 24,
        weight: 600,
        maxLines: 1,
        color: palette.accent,
      },
    );
  }

  const wordsTop = y0 + (data.topParticipantId !== null ? 336 : 280);
  const wordsPanelHeight = 282;
  fillPanel(
    ctx,
    MARGIN,
    wordsTop,
    width - MARGIN * 2,
    wordsPanelHeight,
    28,
    PANEL,
    STROKE,
  );
  ctx.fillStyle = MUTED;
  setFont(ctx, 30, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.chapterWords, MARGIN + 32, wordsTop + 48);
  if (data.topWords.length === 0) {
    ctx.fillStyle = FAINT;
    setFont(ctx, 34, 500);
    ctx.fillText(texts.slides.noWords, MARGIN + 32, wordsTop + 122);
  } else {
    drawWordGrid(
      ctx,
      data.topWords,
      MARGIN + 32,
      wordsTop + 68,
      width - MARGIN * 2 - 64,
      8,
      palette.accent,
      { cols: 2, rowH: 50, size: 32 },
    );
  }

  const cardsTop = wordsTop + wordsPanelHeight + 30;
  const cardsHeight = Math.max(220, Math.min(330, height - 150 - cardsTop));
  const hasRecord = data.record !== null;
  const hasSpike = data.spikeMemory !== null;
  if (!hasRecord && !hasSpike) return;

  const gap = 24;
  const cardWidth =
    hasRecord && hasSpike ? (width - MARGIN * 2 - gap) / 2 : width - MARGIN * 2;

  if (data.record !== null) {
    const record = data.record;
    fillPanel(ctx, MARGIN, cardsTop, cardWidth, cardsHeight, 28, PANEL, STROKE);
    ctx.fillStyle = MUTED;
    setFont(ctx, 26, 600);
    ctx.textAlign = "left";
    ctx.fillText(
      texts.slides.recordKicker.toUpperCase(),
      MARGIN + 28,
      cardsTop + 46,
    );
    drawFitted(ctx, record.label, MARGIN + 28, cardsTop + 92, cardWidth - 56, {
      size: 34,
      minSize: 22,
      weight: 600,
      maxLines: 1,
      color: MUTED,
    });
    drawFitted(
      ctx,
      String(record.value),
      MARGIN + 28,
      cardsTop + cardsHeight - 92,
      cardWidth - 56,
      {
        size: 78,
        minSize: 40,
        weight: 800,
        maxLines: 1,
        color: palette.accent,
      },
    );
    if (record.participantId !== null) {
      drawFitted(
        ctx,
        personLabel(record.participantId),
        MARGIN + 28,
        cardsTop + cardsHeight - 34,
        cardWidth - 56,
        {
          size: 30,
          minSize: 20,
          weight: 500,
          maxLines: 1,
          color: INK,
        },
      );
    }
  }

  if (data.spikeMemory !== null) {
    const spike = data.spikeMemory;
    const x = hasRecord ? MARGIN + cardWidth + gap : MARGIN;
    fillPanel(ctx, x, cardsTop, cardWidth, cardsHeight, 28, PANEL, STROKE);
    ctx.fillStyle = palette.accent;
    setFont(ctx, 26, 600);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.spikeMemory.toUpperCase(), x + 28, cardsTop + 46);
    drawFitted(ctx, spike.day, x + 28, cardsTop + 114, cardWidth - 56, {
      size: 54,
      minSize: 30,
      weight: 800,
      maxLines: 1,
      color: INK,
    });
    drawFitted(
      ctx,
      `${spike.msgCount} ${texts.slides.messages}`,
      x + 28,
      cardsTop + 174,
      cardWidth - 56,
      {
        size: 34,
        minSize: 22,
        weight: 500,
        maxLines: 1,
        color: MUTED,
      },
    );
  }
}

function renderRiddle(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "riddle" }>,
  data: RiddleData,
  width: number,
  height: number,
  t: number,
): void {
  const kindLabel = riddleKindLabel(data.riddle);
  const kicker =
    kindLabel === ""
      ? texts.slides.riddleKicker
      : `${texts.slides.riddleKicker} · ${kindLabel}`;
  const y0 = drawHeader(ctx, slide, width, {
    kicker,
    title: slide.title.trim() !== "" ? slide.title : texts.slides.riddleKicker,
  });

  const revealAt = isNum(data.revealAfterSec)
    ? data.revealAfterSec / SEGMENT_SEC
    : 0;
  const revealed = t >= revealAt || t >= T_END;

  const options = data.options.slice(0, 4);
  const bottomLimit = height - 150;
  const optionCount = Math.max(1, options.length);
  const optionHeight = optionCount >= 4 ? 104 : 112;
  const optionGap = 18;
  const optionsHeight = options.length * (optionHeight + optionGap);
  const reserve = revealed ? 300 : 84;
  const questionTop = y0 + 18;
  const questionMaxHeight = Math.max(
    90,
    bottomLimit - questionTop - optionsHeight - reserve - 24,
  );
  const questionLayout = layoutFitted(ctx, data.question, width - MARGIN * 2, {
    maxSize: 54,
    minSize: 28,
    weight: 700,
    maxLines: 4,
    maxHeight: questionMaxHeight,
    lineHeightRatio: 1.18,
  });
  const questionBaseline = questionTop + questionLayout.size;
  paintLayout(
    ctx,
    questionLayout,
    MARGIN,
    questionBaseline,
    width - MARGIN * 2,
    700,
    INK,
    "left",
  );
  const optionsTop =
    questionBaseline +
    (Math.max(1, questionLayout.lines.length) - 1) * questionLayout.lineHeight +
    42;

  const letters: readonly string[] = texts.slides.optionLetters;
  let cardTop = optionsTop;
  for (let index = 0; index < options.length; index += 1) {
    const option: RiddleOption | undefined = options[index];
    if (!option) continue;
    const isCorrect = option.id === data.correctOptionId;
    const highlighted = revealed && isCorrect;
    if (highlighted) {
      fillPanel(
        ctx,
        MARGIN,
        cardTop + optionHeight - 10,
        140,
        6,
        3,
        ACCENT_FILL,
      );
    }
    const badgeSize = 52;
    const badgeX = MARGIN + 24;
    const badgeY = cardTop + (optionHeight - badgeSize) / 2;
    const letter = letters[index] ?? String(index + 1);
    ctx.fillStyle = highlighted ? ACCENT : INK;
    setFont(ctx, 28, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(letter, badgeX + badgeSize / 2, badgeY + 36);
    ctx.textAlign = "left";
    drawFitted(
      ctx,
      option.label,
      MARGIN + 98,
      cardTop + optionHeight / 2 + 12,
      width - MARGIN * 2 - 160,
      {
        size: 36,
        minSize: 22,
        weight: 600,
        maxLines: 1,
        color: highlighted ? INK : revealed ? "rgba(246,242,235,0.42)" : INK,
      },
    );
    if (highlighted) {
      drawCheck(
        ctx,
        width - MARGIN - 44,
        cardTop + optionHeight / 2,
        30,
        ACCENT,
      );
    }
    cardTop += optionHeight + optionGap;
  }

  if (revealed) {
    const panelTop = cardTop + 6;
    const available = bottomLimit - panelTop;
    if (available > 80) {
      const panelHeight = Math.min(330, available);
      fillPanel(
        ctx,
        MARGIN,
        panelTop,
        width - MARGIN * 2,
        panelHeight,
        28,
        "rgba(246,242,235,0.12)",
        STROKE,
      );
      const correct = options.find(
        (option) => option.id === data.correctOptionId,
      );
      let cursor = panelTop + 46;
      ctx.textAlign = "left";
      ctx.fillStyle = ACCENT;
      setFont(ctx, 28, 700);
      ctx.fillText(
        texts.slides.riddleAnswer.toUpperCase(),
        MARGIN + 32,
        cursor,
      );
      if (correct) {
        ctx.fillStyle = MUTED;
        setFont(ctx, 28, 500);
        ctx.textAlign = "right";
        ctx.fillText(
          `${texts.slides.riddleCorrect}: ${ellipsize(
            ctx,
            correct.label,
            width - MARGIN * 2 - 260,
          )}`,
          width - MARGIN - 32,
          cursor,
        );
        ctx.textAlign = "left";
      }
      cursor += 30;
      const detailEntries = Object.entries(data.detail ?? {})
        .filter(([, value]) => value !== null && value !== undefined)
        .slice(0, 3);
      const detailHeight = detailEntries.length * 30;
      const revealMaxHeight = Math.max(
        40,
        panelTop + panelHeight - 24 - detailHeight - cursor,
      );
      const revealLayout = layoutFitted(
        ctx,
        data.reveal,
        width - MARGIN * 2 - 64,
        {
          maxSize: 36,
          minSize: 22,
          weight: 600,
          maxLines: 3,
          maxHeight: revealMaxHeight,
          lineHeightRatio: 1.2,
        },
      );
      paintLayout(
        ctx,
        revealLayout,
        MARGIN + 32,
        cursor + revealLayout.size,
        width - MARGIN * 2 - 64,
        600,
        INK,
        "left",
      );
      let detailBase =
        cursor +
        revealLayout.size +
        Math.max(1, revealLayout.lines.length) * revealLayout.lineHeight +
        4;
      for (const [key, value] of detailEntries) {
        const line = `${key}: ${formatScalar(value)}`;
        drawFitted(
          ctx,
          line,
          MARGIN + 32,
          detailBase,
          width - MARGIN * 2 - 64,
          {
            size: 26,
            minSize: 18,
            weight: 500,
            maxLines: 1,
            color: MUTED,
          },
        );
        detailBase += 30;
      }
    }
  } else {
    const hintTop = cardTop + 6;
    const hintHeight = 78;
    if (hintTop + hintHeight <= bottomLimit) {
      fillPanel(
        ctx,
        MARGIN,
        hintTop,
        width - MARGIN * 2,
        hintHeight,
        24,
        PANEL_SOFT,
      );
      const elapsed = t * SEGMENT_SEC;
      const secondsLeft = Math.max(
        0,
        Math.ceil(
          (isNum(data.revealAfterSec) ? data.revealAfterSec : 0) - elapsed,
        ),
      );
      const hint = `${texts.slides.riddleChoose} · ${texts.slides.riddleRevealIn} ${secondsLeft} ${texts.slides.secShort}`;
      drawFitted(
        ctx,
        hint,
        MARGIN + 28,
        hintTop + 42,
        width - MARGIN * 2 - 56,
        {
          size: 28,
          minSize: 20,
          weight: 500,
          maxLines: 1,
          color: MUTED,
        },
      );
      const progress = revealAt > 0 ? Math.min(1, t / revealAt) : 1;
      drawBar(
        ctx,
        MARGIN + 28,
        hintTop + 54,
        width - MARGIN * 2 - 56,
        6,
        progress,
        ACCENT,
      );
    }
  }
}

function renderSpikeDay(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "spikeDay" }>,
  data: SpikeDayData,
  width: number,
  palette: RenderPalette,
): void {
  const kicker = data.isFallback
    ? texts.slides.spikeFallbackKicker
    : texts.slides.spikeKicker;
  const y0 = drawHeader(ctx, slide, width, {
    kicker,
    title: slide.title.trim() !== "" ? slide.title : kicker,
  });

  drawFitted(ctx, data.day, MARGIN, y0 + 104, width - MARGIN * 2, {
    size: 96,
    minSize: 48,
    weight: 800,
    maxLines: 1,
    color: palette.accent,
  });

  const numBase = y0 + 336;
  drawFitted(ctx, String(data.msgCount), MARGIN, numBase, width - MARGIN * 2, {
    size: 230,
    minSize: 96,
    weight: 800,
    maxLines: 1,
    color: INK,
  });
  ctx.fillStyle = MUTED;
  setFont(ctx, 48, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.messages, MARGIN, numBase + 66);
  let cursor = numBase + 112;

  if (data.isFallback) {
    const last = drawFitted(
      ctx,
      texts.slides.spikeFallbackNote,
      MARGIN,
      cursor + 22,
      width - MARGIN * 2,
      {
        size: 32,
        minSize: 22,
        weight: 500,
        maxLines: 2,
        color: MUTED,
      },
    );
    cursor = last + 36;
  }

  const panelTop = cursor + 10;
  const panelHeight = 196;
  fillPanel(
    ctx,
    MARGIN,
    panelTop,
    width - MARGIN * 2,
    panelHeight,
    28,
    PANEL,
    STROKE,
  );
  ctx.fillStyle = MUTED;
  setFont(ctx, 30, 600);
  ctx.textAlign = "left";
  ctx.fillText(
    `${texts.slides.spikeParticipants}: ${data.participantIds.length}`,
    MARGIN + 32,
    panelTop + 52,
  );
  const shownIds = data.participantIds.slice(0, 8);
  const moreCount = Math.max(0, data.participantIds.length - shownIds.length);
  const participantsText =
    data.participantIds.length === 0
      ? texts.slides.noData
      : `${shownIds.map((id) => personLabel(id)).join(", ")}${
          moreCount > 0 ? ` +${moreCount}` : ""
        }`;
  drawFitted(
    ctx,
    participantsText,
    MARGIN + 32,
    panelTop + 106,
    width - MARGIN * 2 - 64,
    {
      size: 34,
      minSize: 22,
      weight: 600,
      maxLines: 2,
      color: INK,
    },
  );

  const wordsTop = panelTop + panelHeight + 28;
  const words = data.unusualWords.slice(0, 6);
  const wordsGridHeight =
    words.length === 0 ? 56 : Math.ceil(words.length / 2) * 52;
  const wordsPanelHeight = 84 + wordsGridHeight + 22;
  fillPanel(
    ctx,
    MARGIN,
    wordsTop,
    width - MARGIN * 2,
    wordsPanelHeight,
    28,
    PANEL,
    STROKE,
  );
  ctx.fillStyle = MUTED;
  setFont(ctx, 30, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.unusualWords, MARGIN + 32, wordsTop + 52);
  if (words.length === 0) {
    ctx.fillStyle = FAINT;
    setFont(ctx, 34, 500);
    ctx.fillText(texts.slides.noWords, MARGIN + 32, wordsTop + 118);
  } else {
    drawWordGrid(
      ctx,
      words,
      MARGIN + 32,
      wordsTop + 74,
      width - MARGIN * 2 - 64,
      words.length,
      palette.accent,
      { cols: 2, rowH: 52, size: 34 },
    );
  }
}

function drawTiltPanel(
  ctx: Canvas2D,
  tilt: TiltSummary,
  x: number,
  y: number,
  width: number,
  palette: RenderPalette,
): void {
  const height = 160;
  fillPanel(ctx, x, y, width, height, 24, PANEL, STROKE);
  ctx.fillStyle = MUTED;
  setFont(ctx, 26, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.tilt, x + 28, y + 36);
  const shareText = formatPercent(tilt.share);
  ctx.fillStyle = palette.accent;
  setFont(ctx, 42, 800);
  ctx.textAlign = "right";
  ctx.fillText(shareText, x + width - 28, y + 86);
  ctx.textAlign = "left";
  drawFitted(ctx, tilt.label, x + 28, y + 86, width - 200, {
    size: 42,
    minSize: 24,
    weight: 800,
    maxLines: 1,
    color: INK,
  });
  const signs =
    tilt.signs.length > 0 ? tilt.signs.join(", ") : texts.slides.emptyValue;
  drawFitted(ctx, signs, x + 28, y + 122, width - 56, {
    size: 26,
    minSize: 18,
    weight: 500,
    maxLines: 1,
    color: MUTED,
  });
  drawFitted(ctx, tilt.confidenceNote, x + 28, y + 150, width - 56, {
    size: 24,
    minSize: 16,
    weight: 500,
    maxLines: 1,
    color: FAINT,
  });
}

function drawYoyPanel(
  ctx: Canvas2D,
  yoy: YoyData,
  x: number,
  y: number,
  width: number,
  palette: RenderPalette,
): number {
  const hasAnomaly =
    yoy.anomalyNote !== undefined && yoy.anomalyNote.trim() !== "";
  const height = hasAnomaly ? 292 : 268;
  fillPanel(ctx, x, y, width, height, 24, PANEL, STROKE);
  ctx.fillStyle = MUTED;
  setFont(ctx, 26, 600);
  ctx.textAlign = "left";
  drawFitted(
    ctx,
    `${texts.slides.yoy} · ${yoy.windowLabel}`,
    x + 28,
    y + 38,
    width - 56,
    {
      size: 28,
      minSize: 18,
      weight: 600,
      maxLines: 1,
      color: MUTED,
    },
  );

  const innerX = x + 28;
  const innerWidth = width - 56;
  const cards = yoy.cards.slice(0, 3);
  const cardsTop = y + 52;
  const cardsHeight = 168;
  if (cards.length === 0) {
    ctx.fillStyle = FAINT;
    setFont(ctx, 28, 500);
    ctx.fillText(texts.slides.noData, innerX, cardsTop + 44);
  } else {
    const gap = 14;
    const cardWidth = (innerWidth - gap * (cards.length - 1)) / cards.length;
    for (let index = 0; index < cards.length; index += 1) {
      const card = cards[index];
      if (!card) continue;
      drawYoyCard(
        ctx,
        card,
        innerX + index * (cardWidth + gap),
        cardsTop,
        cardWidth,
        cardsHeight,
        palette,
      );
    }
  }

  drawFitted(
    ctx,
    yoy.footnote,
    innerX,
    cardsTop + cardsHeight + 28,
    innerWidth,
    {
      size: 22,
      minSize: 15,
      weight: 500,
      maxLines: 1,
      color: MUTED,
    },
  );
  if (hasAnomaly && yoy.anomalyNote !== undefined) {
    drawFitted(
      ctx,
      yoy.anomalyNote,
      innerX,
      cardsTop + cardsHeight + 54,
      innerWidth,
      {
        size: 22,
        minSize: 15,
        weight: 500,
        maxLines: 1,
        color: palette.accent,
      },
    );
  }
  return height;
}

function drawYoyCard(
  ctx: Canvas2D,
  card: YoyCard,
  x: number,
  y: number,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  fillPanel(ctx, x, y, width, height, 18, PANEL_SOFT);
  drawFitted(ctx, card.title, x + 16, y + 30, width - 32, {
    size: 22,
    minSize: 15,
    weight: 700,
    maxLines: 1,
    color: INK,
  });
  const rows = card.rows.slice(0, 2);
  if (rows.length === 0) {
    ctx.fillStyle = FAINT;
    setFont(ctx, 20, 500);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.noData, x + 16, y + 70);
    return;
  }
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row) continue;
    const rowTop = y + 54 + index * 52;
    drawFitted(ctx, row.label, x + 16, rowTop, width - 32, {
      size: 18,
      minSize: 13,
      weight: 500,
      maxLines: 1,
      color: MUTED,
    });
    drawFitted(ctx, row.delta, x + 16, rowTop + 18, width - 32, {
      size: 18,
      minSize: 13,
      weight: 600,
      maxLines: 1,
      color: palette.accent,
      align: "right",
    });
    drawFitted(
      ctx,
      `${row.previous} → ${row.current}`,
      x + 16,
      rowTop + 38,
      width - 32,
      {
        size: 21,
        minSize: 15,
        weight: 600,
        maxLines: 1,
        color: INK,
      },
    );
  }
}

function renderWords(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "words" }>,
  data: WordsData,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  const y0 = drawHeader(ctx, slide, width, {
    kicker: texts.slides.wordsKicker,
    title: slide.title.trim() !== "" ? slide.title : texts.slides.wordsKicker,
  });
  let cursor = y0;
  const bottomLimit = height - 150;
  const panelWidth = width - MARGIN * 2;
  const innerWidth = panelWidth - 56;

  // Top words
  const topWords = data.topWords.slice(0, 6);
  const topRows = Math.max(1, Math.ceil(topWords.length / 2));
  const topPanelHeight = topWords.length === 0 ? 116 : 70 + topRows * 42 + 12;
  if (cursor + topPanelHeight <= bottomLimit) {
    fillPanel(
      ctx,
      MARGIN,
      cursor,
      panelWidth,
      topPanelHeight,
      24,
      PANEL,
      STROKE,
    );
    ctx.fillStyle = MUTED;
    setFont(ctx, 28, 600);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.topWords, MARGIN + 28, cursor + 40);
    if (topWords.length === 0) {
      ctx.fillStyle = FAINT;
      setFont(ctx, 32, 500);
      ctx.fillText(texts.slides.noWords, MARGIN + 28, cursor + 90);
    } else {
      drawWordGrid(
        ctx,
        topWords,
        MARGIN + 28,
        cursor + 54,
        innerWidth,
        6,
        palette.accent,
        { cols: 2, rowH: 42, size: 30 },
      );
    }
    cursor += topPanelHeight + 14;
  }

  // Born / died
  const bornDiedHeight = 152;
  if (cursor + bornDiedHeight <= bottomLimit) {
    const gap = 24;
    const cardWidth = (panelWidth - gap) / 2;
    const cards: Array<{ title: string; words: WordCount[] }> = [
      { title: texts.slides.born, words: data.born },
      { title: texts.slides.died, words: data.died },
    ];
    for (let index = 0; index < cards.length; index += 1) {
      const card = cards[index];
      if (!card) continue;
      const x = MARGIN + index * (cardWidth + gap);
      fillPanel(ctx, x, cursor, cardWidth, bornDiedHeight, 24, PANEL, STROKE);
      ctx.fillStyle = MUTED;
      setFont(ctx, 26, 600);
      ctx.textAlign = "left";
      ctx.fillText(card.title, x + 24, cursor + 38);
      if (card.words.length === 0) {
        ctx.fillStyle = FAINT;
        setFont(ctx, 28, 500);
        ctx.fillText(texts.slides.noWords, x + 24, cursor + 88);
      } else {
        drawWordRows(
          ctx,
          card.words,
          x + 24,
          cursor + 50,
          cardWidth - 48,
          3,
          index === 0 ? palette.accent : SECONDARY,
          30,
          28,
        );
      }
    }
    cursor += bornDiedHeight + 14;
  }

  // Then / now
  if (data.thenNow !== null && cursor + 200 <= bottomLimit) {
    const { before, after } = data.thenNow;
    const panelHeight = 200;
    fillPanel(ctx, MARGIN, cursor, panelWidth, panelHeight, 24, PANEL, STROKE);
    ctx.fillStyle = MUTED;
    setFont(ctx, 26, 600);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.thenNow, MARGIN + 28, cursor + 36);
    const gap = 24;
    const colWidth = (innerWidth - gap) / 2;
    const columns: Array<{ title: string; snap: WindowSnapshot }> = [
      { title: texts.slides.thenLabel, snap: before },
      { title: texts.slides.now, snap: after },
    ];
    for (let index = 0; index < columns.length; index += 1) {
      const column = columns[index];
      if (!column) continue;
      const x = MARGIN + 28 + index * (colWidth + gap);
      ctx.fillStyle = palette.accent;
      setFont(ctx, 26, 700);
      ctx.textAlign = "left";
      ctx.fillText(column.title, x, cursor + 68);
      const rows: Array<[string, string]> = [
        [texts.slides.peakHour, formatHour(column.snap.peakHour)],
        [
          texts.slides.medianLength,
          `${formatNumber(column.snap.medianLength)} ${texts.slides.charsShort}`,
        ],
        [
          texts.slides.topEmoji,
          column.snap.topEmoji
            .slice(0, 3)
            .map((item) => item.e)
            .join(" ") || texts.slides.emptyValue,
        ],
        [texts.slides.activePeople, String(column.snap.activePeople)],
      ];
      for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
        const row = rows[rowIndex];
        if (!row) continue;
        const base = cursor + 100 + rowIndex * 28;
        ctx.fillStyle = MUTED;
        setFont(ctx, 24, 500);
        ctx.textAlign = "left";
        ctx.fillText(row[0], x, base);
        drawFitted(ctx, row[1], x + colWidth, base, colWidth - 150, {
          size: 26,
          minSize: 16,
          weight: 600,
          maxLines: 1,
          color: INK,
          align: "right",
        });
      }
    }
    cursor += panelHeight + 14;
  }

  // Tilt
  if (data.tilt !== null && cursor + 160 <= bottomLimit) {
    drawTiltPanel(ctx, data.tilt, MARGIN, cursor, panelWidth, palette);
    cursor += 160 + 14;
  }

  // Pair words (DM)
  if (data.pairWords !== null && cursor + 156 <= bottomLimit) {
    const { shared, personal } = data.pairWords;
    const panelHeight = 156;
    fillPanel(ctx, MARGIN, cursor, panelWidth, panelHeight, 24, PANEL, STROKE);
    ctx.fillStyle = MUTED;
    setFont(ctx, 26, 600);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.pairWords, MARGIN + 28, cursor + 36);
    const sharedText = shared
      .slice(0, 4)
      .map((item) => item.w)
      .join(", ");
    drawFitted(
      ctx,
      `${texts.slides.pairShared}: ${sharedText === "" ? texts.slides.noWords : sharedText}`,
      MARGIN + 28,
      cursor + 72,
      innerWidth,
      {
        size: 28,
        minSize: 18,
        weight: 600,
        maxLines: 1,
        color: INK,
      },
    );
    const personalEntries = personal.slice(0, 2);
    for (let index = 0; index < personalEntries.length; index += 1) {
      const entry = personalEntries[index];
      if (!entry) continue;
      const wordsText = entry.words
        .slice(0, 3)
        .map((item) => item.w)
        .join(", ");
      drawFitted(
        ctx,
        `${texts.slides.pairPersonal} ${personLabel(entry.participantId)}: ${wordsText === "" ? texts.slides.noWords : wordsText}`,
        MARGIN + 28,
        cursor + 108 + index * 30,
        innerWidth,
        {
          size: 28,
          minSize: 18,
          weight: 500,
          maxLines: 1,
          color: MUTED,
        },
      );
    }
    cursor += panelHeight + 14;
  }

  // YoY (optional L5 block)
  if (data.yoy !== undefined) {
    const yoyHeight = (data.yoy.anomalyNote ?? "").trim() !== "" ? 292 : 268;
    if (cursor + yoyHeight <= bottomLimit) {
      drawYoyPanel(ctx, data.yoy, MARGIN, cursor, panelWidth, palette);
    }
  }
}

function formatMirrorWindow(window: MirrorWindow): string {
  const emoji = window.topEmoji
    .slice(0, 3)
    .map((item) => item.e)
    .join(" ");
  const parts = [
    `${texts.slides.medianLength} ${formatNumber(window.medianLength)}`,
    `${texts.slides.peakHour} ${formatHour(window.peakHour)}`,
    `${texts.slides.topEmoji} ${emoji === "" ? texts.slides.emptyValue : emoji}`,
  ];
  if (window.newWord !== null) {
    parts.push(`${texts.slides.newWord} ${window.newWord}`);
  }
  return parts.join(", ");
}

function drawFingerprintPanel(
  ctx: Canvas2D,
  fp: Fingerprint,
  x: number,
  y: number,
  width: number,
  palette: RenderPalette,
): void {
  const height = 224;
  fillPanel(ctx, x, y, width, height, 24, PANEL, STROKE);
  ctx.fillStyle = MUTED;
  setFont(ctx, 26, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.fingerprint, x + 28, y + 36);
  const emoji = fp.topEmoji
    .slice(0, 4)
    .map((item) => item.e)
    .join(" ");
  if (emoji !== "") {
    ctx.fillStyle = INK;
    setFont(ctx, 28, 500);
    ctx.textAlign = "right";
    ctx.fillText(emoji, x + width - 28, y + 36);
    ctx.textAlign = "left";
  }
  const bars: Array<{ label: string; value: number }> = [
    { label: texts.slides.fpParentheses, value: fp.parenthesesShare },
    { label: texts.slides.fpCaps, value: fp.capsShare },
    { label: texts.slides.fpQuestions, value: fp.questionShare },
    { label: texts.slides.fpVoice, value: fp.voiceShare },
    { label: texts.slides.fpStickers, value: fp.stickerShare },
    { label: texts.slides.fpNight, value: fp.nightShare },
  ];
  const gap = 24;
  const colWidth = (width - 56 - gap) / 2;
  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cx = x + 28 + col * (colWidth + gap);
    const rowTop = y + 52 + row * 42;
    ctx.fillStyle = MUTED;
    setFont(ctx, 22, 500);
    ctx.textAlign = "left";
    ctx.fillText(bar.label, cx, rowTop + 18);
    ctx.fillStyle = INK;
    setFont(ctx, 22, 600);
    ctx.textAlign = "right";
    ctx.fillText(formatPercent(bar.value), cx + colWidth, rowTop + 18);
    ctx.textAlign = "left";
    drawBar(
      ctx,
      cx,
      rowTop + 26,
      colWidth,
      6,
      isNum(bar.value) ? bar.value : 0,
      palette.accent,
    );
  }
  const summary = [
    `${texts.slides.fpEmojiPer100} ${formatNumber(fp.emojiPer100)}`,
    `${texts.slides.medianLength} ${formatNumber(fp.medianLength)}`,
    `${texts.slides.fpMedianReply} ${formatDuration(fp.medianReplySec)}`,
    `${texts.slides.fpInitiated} ${formatPercent(fp.initiatedShare)}`,
  ].join(" · ");
  drawFitted(ctx, summary, x + 28, y + 204, width - 56, {
    size: 22,
    minSize: 15,
    weight: 500,
    maxLines: 1,
    color: FAINT,
  });
}

function drawAxesPanel(
  ctx: Canvas2D,
  axes: MirrorAxis[],
  x: number,
  y: number,
  width: number,
  palette: RenderPalette,
): number {
  const items = axes.slice(0, 8);
  const rows = Math.max(1, Math.ceil(items.length / 2));
  const height = items.length === 0 ? 92 : 46 + rows * 38 + 14;
  fillPanel(ctx, x, y, width, height, 24, PANEL, STROKE);
  ctx.fillStyle = MUTED;
  setFont(ctx, 26, 600);
  ctx.textAlign = "left";
  ctx.fillText(texts.slides.axes, x + 28, y + 36);
  if (items.length === 0) {
    ctx.fillStyle = FAINT;
    setFont(ctx, 28, 500);
    ctx.fillText(texts.slides.noData, x + 28, y + 72);
    return height;
  }
  let maxAbs = 1;
  for (const axis of items) {
    if (isNum(axis.value) && Math.abs(axis.value) > maxAbs) {
      maxAbs = Math.abs(axis.value);
    }
  }
  const gap = 24;
  const colWidth = (width - 56 - gap) / 2;
  for (let index = 0; index < items.length; index += 1) {
    const axis = items[index];
    if (!axis) continue;
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cx = x + 28 + col * (colWidth + gap);
    const rowTop = y + 52 + row * 38;
    drawFitted(ctx, axisLabel(axis.code), cx, rowTop + 18, colWidth - 64, {
      size: 22,
      minSize: 15,
      weight: 500,
      maxLines: 1,
      color: MUTED,
    });
    ctx.fillStyle = INK;
    setFont(ctx, 22, 600);
    ctx.textAlign = "right";
    ctx.fillText(formatNumber(axis.value, 2), cx + colWidth, rowTop + 18);
    ctx.textAlign = "left";
    const fraction = isNum(axis.value)
      ? maxAbs <= 1
        ? Math.max(0, Math.min(1, axis.value))
        : Math.max(0, Math.min(1, axis.value / maxAbs))
      : 0;
    drawBar(ctx, cx, rowTop + 25, colWidth, 6, fraction, palette.accent);
  }
  return height;
}

function drawEmotionsBlock(
  ctx: Canvas2D,
  emotions: EmotionsData,
  x: number,
  y: number,
  width: number,
  palette: RenderPalette,
): number {
  const labels = emotions.labels.slice(0, 5);
  const gap = 10;
  const labelWidth =
    (width - gap * (labels.length - 1)) / Math.max(1, labels.length);
  ctx.fillStyle = MUTED;
  setFont(ctx, 26, 600);
  ctx.textAlign = "left";
  ctx.fillText(
    `${texts.slides.emotionsPrefix} ${emotions.sampleSize}`,
    x,
    y + 24,
  );
  for (let index = 0; index < labels.length; index += 1) {
    const item = labels[index];
    if (!item) continue;
    const cx = x + index * (labelWidth + gap);
    drawFitted(ctx, item.label, cx, y + 54, labelWidth, {
      size: 20,
      minSize: 13,
      weight: 500,
      maxLines: 1,
      color: MUTED,
    });
    ctx.fillStyle = INK;
    setFont(ctx, 20, 600);
    ctx.textAlign = "right";
    ctx.fillText(formatPercent(item.value), cx + labelWidth, y + 54);
    ctx.textAlign = "left";
    drawBar(ctx, cx, y + 62, labelWidth, 6, item.value, palette.accent);
  }
  drawFitted(ctx, emotions.note, x, y + 92, width, {
    size: 22,
    minSize: 15,
    weight: 500,
    maxLines: 1,
    color: FAINT,
  });
  return 100;
}

function renderMirror(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "mirror" }>,
  data: MirrorData,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  const y0 = drawHeader(ctx, slide, width, {
    kicker: texts.slides.mirrorKicker,
    title: slide.title.trim() !== "" ? slide.title : texts.slides.mirrorKicker,
  });
  let cursor = y0;
  const bottomLimit = height - 150;
  const panelWidth = width - MARGIN * 2;
  const innerWidth = panelWidth - 56;
  const names = participantNames(data.participants);

  if (data.selectable) {
    ctx.fillStyle = MUTED;
    setFont(ctx, 30, 600);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.chooseYourself, MARGIN, cursor + 26);
    const items: ChipItem[] = data.participants
      .slice(0, 9)
      .map((participant) => ({
        text: personLabel(participant.id, participant.name),
        sub: String(participant.msgCount),
      }));
    if (data.participants.length === 0) {
      items.push({ text: texts.slides.noData });
    }
    const chipsHeight = drawChips(ctx, items, MARGIN, cursor + 42, panelWidth, {
      size: 26,
      chipHeight: 48,
      maxRows: 2,
      fill: PANEL_STRONG,
    });
    cursor += 42 + Math.max(chipsHeight, 48) + 22;
  } else {
    drawFitted(ctx, texts.slides.noSelect, MARGIN, cursor + 24, panelWidth, {
      size: 26,
      minSize: 18,
      weight: 500,
      maxLines: 1,
      color: FAINT,
    });
    cursor += 46;
  }

  const card = data.cards[0];
  if (card === undefined) {
    const placeholderHeight = 160;
    fillPanel(
      ctx,
      MARGIN,
      cursor,
      panelWidth,
      placeholderHeight,
      28,
      PANEL,
      STROKE,
    );
    ctx.fillStyle = MUTED;
    setFont(ctx, 34, 500);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.noData, MARGIN + 32, cursor + 92);
    cursor += placeholderHeight + 14;
  } else {
    // Profile
    const profileHeight = 206;
    if (cursor + profileHeight <= bottomLimit) {
      fillPanel(
        ctx,
        MARGIN,
        cursor,
        panelWidth,
        profileHeight,
        28,
        PANEL,
        STROKE,
      );
      drawFitted(
        ctx,
        personLabel(card.participantId, names.get(card.participantId)),
        MARGIN + 28,
        cursor + 62,
        panelWidth - 56,
        { size: 54, minSize: 30, weight: 800, maxLines: 1, color: INK },
      );
      drawFitted(
        ctx,
        `${texts.slides.conditionalType}: ${card.type.label}`,
        MARGIN + 28,
        cursor + 112,
        innerWidth,
        {
          size: 34,
          minSize: 22,
          weight: 700,
          maxLines: 1,
          color: palette.accent,
        },
      );
      const superpowerText =
        card.superpower === null
          ? texts.slides.noSuperpower
          : `${card.superpower.label} · ${formatNumber(card.superpower.evidence, 2)}`;
      drawFitted(
        ctx,
        `${texts.slides.superpower}: ${superpowerText}`,
        MARGIN + 28,
        cursor + 158,
        innerWidth,
        { size: 32, minSize: 20, weight: 600, maxLines: 1, color: INK },
      );
      const fastest =
        card.fastestReplyToId === null
          ? texts.slides.emptyValue
          : personLabel(
              card.fastestReplyToId,
              names.get(card.fastestReplyToId),
            );
      const bottomLine =
        card.fastestReplyToId === null && card.twinId === null
          ? texts.slides.conditionalTypeNote
          : `${texts.slides.fastestReply}: ${fastest}`;
      drawFitted(ctx, bottomLine, MARGIN + 28, cursor + 192, innerWidth, {
        size: 26,
        minSize: 16,
        weight: 500,
        maxLines: 1,
        color: MUTED,
      });
      cursor += profileHeight + 14;
    }

    // Fingerprint
    if (cursor + 224 <= bottomLimit) {
      drawFingerprintPanel(
        ctx,
        card.fingerprint,
        MARGIN,
        cursor,
        panelWidth,
        palette,
      );
      cursor += 224 + 14;
    }

    // Axes
    const axesHeight =
      card.axes.length === 0
        ? 92
        : 46 +
          Math.max(1, Math.ceil(Math.min(8, card.axes.length) / 2)) * 38 +
          14;
    if (cursor + axesHeight <= bottomLimit) {
      cursor +=
        drawAxesPanel(ctx, card.axes, MARGIN, cursor, panelWidth, palette) + 14;
    }

    // Favorite words + became
    const favHeight = 144;
    if (cursor + favHeight <= bottomLimit) {
      fillPanel(ctx, MARGIN, cursor, panelWidth, favHeight, 24, PANEL, STROKE);
      ctx.fillStyle = MUTED;
      setFont(ctx, 26, 600);
      ctx.textAlign = "left";
      ctx.fillText(texts.slides.favoriteWords, MARGIN + 28, cursor + 36);
      const favItems: ChipItem[] = (card.favoriteWords ?? [])
        .slice(0, 5)
        .map((item) => ({
          text: item.w,
          sub: String(item.c),
        }));
      if (favItems.length === 0) {
        ctx.fillStyle = FAINT;
        setFont(ctx, 28, 500);
        ctx.fillText(texts.slides.noWords, MARGIN + 28, cursor + 76);
      } else {
        drawChips(ctx, favItems, MARGIN + 28, cursor + 48, innerWidth, {
          size: 24,
          chipHeight: 42,
          maxRows: 1,
          fill: PANEL_STRONG,
        });
      }
      if (card.became !== null) {
        drawFitted(
          ctx,
          `${texts.slides.became}: ${formatMirrorWindow(card.became.before)} → ${formatMirrorWindow(card.became.after)}`,
          MARGIN + 28,
          cursor + 124,
          innerWidth,
          { size: 23, minSize: 15, weight: 500, maxLines: 1, color: MUTED },
        );
      }
      cursor += favHeight + 14;
    }

    // Extras: twin, type evidence, twin/emotions
    const extraRows: string[] = [];
    if (card.twinId !== null) {
      const twinName = personLabel(card.twinId, names.get(card.twinId));
      extraRows.push(`${texts.slides.twin}: ${twinName}`);
    }
    if (card.type.evidence.length > 0) {
      extraRows.push(
        `${texts.slides.axes}: ${card.type.evidence
          .map(
            (axis) => `${axisLabel(axis.code)} ${formatNumber(axis.value, 2)}`,
          )
          .join(", ")}`,
      );
    }
    const extraEmotions = card.emotions;
    const rowsHeight = extraRows.length * 30;
    const emotionsHeight = extraEmotions === undefined ? 0 : 100;
    if (extraRows.length > 0 || extraEmotions !== undefined) {
      const extrasHeight = 26 + rowsHeight + emotionsHeight + 14;
      if (cursor + extrasHeight <= bottomLimit) {
        fillPanel(
          ctx,
          MARGIN,
          cursor,
          panelWidth,
          extrasHeight,
          24,
          PANEL_SOFT,
          STROKE,
        );
        let lineBase = cursor + 38;
        for (const row of extraRows) {
          drawFitted(ctx, row, MARGIN + 28, lineBase, innerWidth, {
            size: 26,
            minSize: 16,
            weight: 500,
            maxLines: 1,
            color: MUTED,
          });
          lineBase += 30;
        }
        if (extraEmotions !== undefined) {
          drawEmotionsBlock(
            ctx,
            extraEmotions,
            MARGIN + 28,
            lineBase - 12,
            innerWidth,
            palette,
          );
        }
        cursor += extrasHeight + 14;
      }
    }
  }

  // Slide-level emotions (L4)
  if (data.emotions !== undefined && cursor + 104 <= bottomLimit) {
    fillPanel(ctx, MARGIN, cursor, panelWidth, 100, 24, PANEL_SOFT, STROKE);
    drawEmotionsBlock(
      ctx,
      data.emotions,
      MARGIN + 28,
      cursor + 4,
      innerWidth,
      palette,
    );
    cursor += 100 + 14;
  }

  // Pair roles (DM)
  if (
    data.pairRoles !== null &&
    data.pairRoles.length > 0 &&
    cursor + 56 + data.pairRoles.length * 32 <= bottomLimit
  ) {
    const heightRoles = 48 + data.pairRoles.length * 32 + 10;
    fillPanel(ctx, MARGIN, cursor, panelWidth, heightRoles, 24, PANEL, STROKE);
    ctx.fillStyle = MUTED;
    setFont(ctx, 26, 600);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.pairRoles, MARGIN + 28, cursor + 36);
    for (let index = 0; index < data.pairRoles.length; index += 1) {
      const role = data.pairRoles[index];
      if (!role) continue;
      const label = personLabel(
        role.participantId,
        names.get(role.participantId),
      );
      drawFitted(
        ctx,
        `${label}: ${role.role} · ${role.evidence}`,
        MARGIN + 28,
        cursor + 68 + index * 32,
        innerWidth,
        { size: 26, minSize: 16, weight: 500, maxLines: 1, color: INK },
      );
    }
  }
}

function renderFinale(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "finale" }>,
  data: FinaleData,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  const y0 = drawHeader(ctx, slide, width, {
    kicker: texts.slides.finaleKicker,
    title: slide.title.trim() !== "" ? slide.title : texts.slides.finaleKicker,
  });
  const items = data.summary.slice(0, 10);
  const bottomLimit = height - 150;
  const gap = 16;
  const columns = 2;
  const rows = Math.max(1, Math.ceil(items.length / columns));
  const tracksHeight = 160;
  const tracksTop = bottomLimit - tracksHeight;
  const availableForGrid = tracksTop - 22 - y0;
  const cardHeight = Math.max(
    116,
    Math.min(235, Math.floor((availableForGrid - (rows - 1) * gap) / rows)),
  );
  const colWidth = (width - MARGIN * 2 - gap) / columns;

  if (items.length === 0) {
    fillPanel(ctx, MARGIN, y0, width - MARGIN * 2, 140, 28, PANEL, STROKE);
    ctx.fillStyle = MUTED;
    setFont(ctx, 34, 500);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.noData, MARGIN + 32, y0 + 84);
  } else {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!item) continue;
      const col = index % columns;
      const row = Math.floor(index / columns);
      const x = MARGIN + col * (colWidth + gap);
      const y = y0 + row * (cardHeight + gap);
      fillPanel(ctx, x, y, colWidth, cardHeight, 24, PANEL, STROKE);
      drawFitted(ctx, item.label, x + 24, y + 42, colWidth - 48, {
        size: 26,
        minSize: 16,
        weight: 500,
        maxLines: Math.max(1, Math.min(2, Math.floor((cardHeight - 80) / 32))),
        color: MUTED,
        maxHeight: cardHeight - 92,
      });
      drawFitted(
        ctx,
        String(item.value),
        x + 24,
        y + cardHeight - 28,
        colWidth - 48,
        {
          size: Math.min(76, Math.max(32, Math.floor(cardHeight * 0.36))),
          minSize: 24,
          weight: 800,
          maxLines: 1,
          color: INK,
        },
      );
    }
  }

  fillPanel(
    ctx,
    MARGIN,
    tracksTop,
    width - MARGIN * 2,
    tracksHeight,
    28,
    "rgba(246,242,235,0.12)",
    STROKE,
  );
  ctx.textAlign = "left";
  if (data.hasTracks) {
    ctx.fillStyle = palette.accent;
    setFont(ctx, 40, 700);
    ctx.fillText(texts.slides.finaleTracks, MARGIN + 32, tracksTop + 68);
    ctx.fillStyle = MUTED;
    setFont(ctx, 28, 500);
    ctx.fillText(texts.slides.finaleTracksNote, MARGIN + 32, tracksTop + 112);
    for (let index = 0; index < 4; index += 1) {
      const barHeight = 28 + ((index * 37) % 56);
      fillPanel(
        ctx,
        width - MARGIN - 32 - (4 - index) * 22,
        tracksTop + 132 - barHeight,
        12,
        barHeight,
        6,
        palette.accent,
      );
    }
  } else {
    ctx.fillStyle = MUTED;
    setFont(ctx, 32, 500);
    drawFitted(
      ctx,
      texts.slides.finaleNoTracks,
      MARGIN + 32,
      tracksTop + 92,
      width - MARGIN * 2 - 64,
      {
        size: 32,
        minSize: 22,
        weight: 500,
        maxLines: 2,
        color: MUTED,
      },
    );
  }
}

function renderRecord(
  ctx: Canvas2D,
  slide: Extract<DeckSlide, { kind: "record" }>,
  data: RecordData,
  width: number,
  height: number,
  palette: RenderPalette,
): void {
  const y0 = drawHeader(ctx, slide, width, {
    kicker: texts.slides.recordsKicker,
    title: slide.title.trim() !== "" ? slide.title : texts.slides.recordsKicker,
  });
  const records = data.records.slice(0, 3);
  const bottomLimit = height - 150;
  if (records.length === 0) {
    fillPanel(ctx, MARGIN, y0, width - MARGIN * 2, 140, 28, PANEL, STROKE);
    ctx.fillStyle = MUTED;
    setFont(ctx, 34, 500);
    ctx.textAlign = "left";
    ctx.fillText(texts.slides.noData, MARGIN + 32, y0 + 84);
    return;
  }
  const gap = 20;
  const available = bottomLimit - y0;
  const cardHeight = Math.min(
    330,
    Math.max(180, (available - gap * (records.length - 1)) / records.length),
  );
  for (let index = 0; index < records.length; index += 1) {
    const record: RecordFact | undefined = records[index];
    if (!record) continue;
    const top = y0 + index * (cardHeight + gap);
    fillPanel(
      ctx,
      MARGIN,
      top,
      width - MARGIN * 2,
      cardHeight,
      28,
      PANEL,
      STROKE,
    );
    fillPanel(ctx, MARGIN, top + 24, 8, cardHeight - 48, 4, palette.accent);
    drawFitted(
      ctx,
      record.label,
      MARGIN + 36,
      top + 64,
      width - MARGIN * 2 - 140,
      {
        size: 40,
        minSize: 24,
        weight: 600,
        maxLines: 2,
        maxHeight: 96,
        color: INK,
      },
    );
    ctx.fillStyle = "rgba(246,242,235,0.3)";
    setFont(ctx, 28, 600);
    ctx.textAlign = "right";
    ctx.fillText(
      String(index + 1).padStart(2, "0"),
      width - MARGIN - 32,
      top + 62,
    );
    ctx.textAlign = "left";
    drawFitted(
      ctx,
      String(record.value),
      MARGIN + 36,
      top + cardHeight - 86,
      width - MARGIN * 2 - 72,
      {
        size: 124,
        minSize: 44,
        weight: 800,
        maxLines: 1,
        color: palette.accent,
      },
    );
    if (record.participantId !== null) {
      drawFitted(
        ctx,
        personLabel(record.participantId),
        MARGIN + 36,
        top + cardHeight - 32,
        width - MARGIN * 2 - 72,
        {
          size: 32,
          minSize: 20,
          weight: 500,
          maxLines: 1,
          color: MUTED,
        },
      );
    }
  }
}

/** Single render source for preview and PNG export. */
export function renderSlide(
  ctx: Canvas2D,
  slide: DeckSlide,
  assets: RenderAssets,
  t: number,
): void {
  const width = assets.width > 0 ? assets.width : CANONICAL_WIDTH;
  const height = assets.height > 0 ? assets.height : CANONICAL_HEIGHT;
  const palette = PALETTE;
  const time = isNum(t) ? Math.min(1, Math.max(0, t)) : T_END;
  drawBackground(ctx, width, height);
  ctx.save();
  ctx.globalAlpha = 1;
  // Offline fallback panel heights are authored for 1920 px; scale uniformly
  // into shorter canvases (e.g. 4:5 1350 px) so no panel is clipped or dropped.
  const layoutHeight = height < 1600 ? 1920 : height;
  const layoutScale = height / layoutHeight;
  if (layoutScale < 1 && typeof ctx.scale === "function") {
    const reserve = 68;
    const fit = Math.min(layoutScale, (height - reserve) / (layoutHeight - 60));
    ctx.translate((width - width * fit) / 2, 0);
    ctx.scale(fit, fit);
  }
  switch (slide.kind) {
    case "prologue":
      renderPrologue(ctx, slide, slide.data, width, layoutHeight, palette);
      break;
    case "chapter":
      renderChapter(ctx, slide, slide.data, width, layoutHeight, palette);
      break;
    case "riddle":
      renderRiddle(ctx, slide, slide.data, width, layoutHeight, time);
      break;
    case "spikeDay":
      renderSpikeDay(ctx, slide, slide.data, width, palette);
      break;
    case "words":
      renderWords(ctx, slide, slide.data, width, layoutHeight, palette);
      break;
    case "mirror":
      renderMirror(ctx, slide, slide.data, width, layoutHeight, palette);
      break;
    case "finale":
      renderFinale(ctx, slide, slide.data, width, layoutHeight, palette);
      break;
    case "record":
      renderRecord(ctx, slide, slide.data, width, layoutHeight, palette);
      break;
  }
  ctx.restore();
  ctx.save();
  drawProgress(ctx, width, height, time);
  drawFooter(ctx, width, height);
  ctx.restore();
}

/* ---------- accessible text mirror ---------- */

function appendSentence(parts: string[], text: string): void {
  const trimmed = text.trim();
  if (trimmed === "") return;
  parts.push(/[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`);
}

function wordsToText(words: WordCount[]): string {
  return words.map((item) => `${item.w} — ${item.c}`).join(", ");
}

function emojiToText(emojis: EmojiCount[], limit: number): string {
  const text = emojis
    .slice(0, limit)
    .map((item) => `${item.e} ${item.c}`)
    .join(", ");
  return text === "" ? texts.slides.emptyValue : text;
}

function axesToText(axes: MirrorAxis[]): string {
  return axes
    .map((axis) => `${axisLabel(axis.code)} ${formatNumber(axis.value, 2)}`)
    .join(", ");
}

function windowToText(window: WindowSnapshot): string {
  const parts = [
    `${texts.slides.peakHour}: ${formatHour(window.peakHour)}`,
    `${texts.slides.medianLength}: ${formatNumber(window.medianLength)}`,
    `${texts.slides.topEmoji}: ${emojiToText(window.topEmoji, 3)}`,
    `${texts.slides.topWord}: ${wordsToText(window.topWords.slice(0, 3)) || texts.slides.noWords}`,
    `${texts.slides.activePeople}: ${window.activePeople}`,
  ];
  return parts.join(", ");
}

function mirrorWindowToText(window: MirrorWindow): string {
  const parts = [
    `${texts.slides.medianLength} ${formatNumber(window.medianLength)}`,
    `${texts.slides.peakHour} ${formatHour(window.peakHour)}`,
    `${texts.slides.topEmoji} ${emojiToText(window.topEmoji, 3)}`,
    `${texts.slides.newWord} ${window.newWord ?? texts.slides.emptyValue}`,
  ];
  return parts.join(", ");
}

function emotionsToText(emotions: EmotionsData): string {
  const labels = emotions.labels
    .map((item) => `${item.label} ${formatPercent(item.value)}`)
    .join(", ");
  return `${texts.slides.emotionsPrefix} ${emotions.sampleSize}: ${labels}. ${emotions.note}`;
}

function mirrorCardToText(
  card: MirrorCard,
  names: Map<string, string | null>,
): string {
  const parts: string[] = [];
  appendSentence(
    parts,
    personLabel(card.participantId, names.get(card.participantId)),
  );
  appendSentence(
    parts,
    card.superpower === null
      ? texts.slides.noSuperpower
      : `${texts.slides.superpower}: ${card.superpower.label} (${formatNumber(card.superpower.evidence, 2)})`,
  );
  appendSentence(
    parts,
    `${texts.slides.conditionalType}: ${card.type.label} (${texts.slides.conditionalTypeNote})`,
  );
  if (card.type.evidence.length > 0) {
    appendSentence(
      parts,
      `${texts.slides.axes}: ${axesToText(card.type.evidence)}`,
    );
  }
  if (card.fastestReplyToId !== null) {
    appendSentence(
      parts,
      `${texts.slides.fastestReply}: ${personLabel(
        card.fastestReplyToId,
        names.get(card.fastestReplyToId),
      )}`,
    );
  }
  if (card.became !== null) {
    appendSentence(
      parts,
      `${texts.slides.became}: ${mirrorWindowToText(card.became.before)} → ${mirrorWindowToText(card.became.after)}`,
    );
  }
  appendSentence(
    parts,
    `${texts.slides.favoriteWords}: ${
      card.favoriteWords === null
        ? texts.slides.noWords
        : wordsToText(card.favoriteWords.slice(0, 5)) || texts.slides.noWords
    }`,
  );
  const fp = card.fingerprint;
  const fpParts = [
    `${texts.slides.fpEmojiPer100} ${formatNumber(fp.emojiPer100)}`,
    `${texts.slides.topEmoji} ${emojiToText(fp.topEmoji, 4)}`,
    `${texts.slides.medianLength} ${formatNumber(fp.medianLength)}`,
    `${texts.slides.fpParentheses} ${formatPercent(fp.parenthesesShare)}`,
    `${texts.slides.fpCaps} ${formatPercent(fp.capsShare)}`,
    `${texts.slides.fpQuestions} ${formatPercent(fp.questionShare)}`,
    `${texts.slides.fpVoice} ${formatPercent(fp.voiceShare)}`,
    `${texts.slides.fpStickers} ${formatPercent(fp.stickerShare)}`,
    `${texts.slides.fpNight} ${formatPercent(fp.nightShare)}`,
    `${texts.slides.fpMedianReply} ${formatDuration(fp.medianReplySec)}`,
    `${texts.slides.fpInitiated} ${formatPercent(fp.initiatedShare)}`,
  ];
  appendSentence(parts, `${texts.slides.fingerprint}: ${fpParts.join(", ")}`);
  if (card.axes.length > 0) {
    appendSentence(parts, `${texts.slides.axes}: ${axesToText(card.axes)}`);
  }
  if (card.twinId !== null) {
    appendSentence(
      parts,
      `${texts.slides.twin}: ${personLabel(card.twinId, names.get(card.twinId))}`,
    );
  }
  if (card.emotions !== undefined) {
    appendSentence(parts, emotionsToText(card.emotions));
  }
  return parts.join(" ");
}

function tiltToText(tilt: TiltSummary): string {
  const signs =
    tilt.signs.length > 0 ? tilt.signs.join(", ") : texts.slides.emptyValue;
  return `${texts.slides.tilt}: ${tilt.label}, ${formatPercent(tilt.share)}. ${signs}. ${tilt.confidenceNote}`;
}

function yoyToText(yoy: YoyData): string {
  const cards = yoy.cards
    .map((card) => {
      const rows = card.rows
        .map(
          (row) =>
            `${row.label}: ${row.current}, ${texts.slides.yoyPrevious} ${row.previous}, ${row.delta}`,
        )
        .join("; ");
      return `${card.title} — ${rows}`;
    })
    .join(". ");
  const parts = [`${texts.slides.yoy} (${yoy.windowLabel})`];
  if (cards !== "") parts.push(cards);
  parts.push(yoy.footnote);
  if (yoy.anomalyNote !== undefined && yoy.anomalyNote.trim() !== "") {
    parts.push(yoy.anomalyNote);
  }
  return parts.join(". ");
}

function slideToText(slide: DeckSlide): string {
  const parts: string[] = [];
  appendSentence(parts, slide.title);
  if (slide.subtitle !== undefined && slide.subtitle.trim() !== "") {
    appendSentence(parts, slide.subtitle);
  }

  switch (slide.kind) {
    case "prologue": {
      const data = slide.data;
      appendSentence(
        parts,
        `${data.msgCount} ${texts.slides.messages}, ${data.activeDays} ${texts.slides.activeDays}, ${data.participantCount} ${texts.slides.participants}`,
      );
      if (data.firstMessage !== null) {
        const author =
          data.firstMessage.authorId === null
            ? ""
            : `, ${personLabel(data.firstMessage.authorId)}`;
        appendSentence(
          parts,
          `${texts.slides.firstMessage}: ${data.firstMessage.day}${author}`,
        );
      }
      if (data.balance !== null && data.balance.length > 0) {
        const rows = data.balance
          .map(
            (entry) =>
              `${personLabel(entry.participantId)}: ${formatPercent(entry.msgShare)} ${texts.slides.messages}, ${formatPercent(entry.wordShare)} ${texts.slides.wordsShort}`,
          )
          .join("; ");
        appendSentence(parts, `${texts.slides.balance}: ${rows}`);
      }
      break;
    }
    case "chapter": {
      const data = slide.data;
      const roman =
        texts.slides.roman[Math.max(0, data.chapterIndex)] ??
        String(data.chapterIndex + 1);
      appendSentence(
        parts,
        `${texts.slides.chapterKicker} ${roman}, ${data.period.from} — ${data.period.to}`,
      );
      appendSentence(parts, `${data.msgCount} ${texts.slides.messages}`);
      if (data.topParticipantId !== null) {
        appendSentence(
          parts,
          `${texts.slides.topParticipant}: ${personLabel(data.topParticipantId)}`,
        );
      }
      appendSentence(
        parts,
        `${texts.slides.chapterWords}: ${wordsToText(data.topWords) || texts.slides.noWords}`,
      );
      if (data.record !== null) {
        const who =
          data.record.participantId === null
            ? ""
            : ` (${personLabel(data.record.participantId)})`;
        appendSentence(
          parts,
          `${texts.slides.recordKicker}: ${data.record.label} — ${data.record.value}${who}`,
        );
      }
      if (data.spikeMemory !== null) {
        appendSentence(
          parts,
          `${texts.slides.spikeMemory} ${data.spikeMemory.day}: ${data.spikeMemory.msgCount} ${texts.slides.messages}`,
        );
      }
      break;
    }
    case "riddle": {
      const data = slide.data;
      const kindLabel = riddleKindLabel(data.riddle);
      if (kindLabel !== "") appendSentence(parts, kindLabel);
      appendSentence(parts, data.question);
      appendSentence(
        parts,
        `${texts.slides.riddleChoose}: ${data.options.map((option) => option.label).join("; ")}`,
      );
      const correct = data.options.find(
        (option) => option.id === data.correctOptionId,
      );
      if (correct) {
        appendSentence(
          parts,
          `${texts.slides.riddleCorrect}: ${correct.label}`,
        );
      }
      appendSentence(parts, `${texts.slides.riddleAnswer}: ${data.reveal}`);
      const details = Object.entries(data.detail ?? {})
        .filter(([, value]) => value !== null && value !== undefined)
        .map(([key, value]) => `${key}: ${formatScalar(value)}`);
      if (details.length > 0) {
        appendSentence(parts, details.join("; "));
      }
      appendSentence(
        parts,
        `${texts.slides.riddleRevealIn} ${data.revealAfterSec} ${texts.slides.secShort}`,
      );
      break;
    }
    case "spikeDay": {
      const data = slide.data;
      appendSentence(
        parts,
        data.isFallback
          ? texts.slides.spikeFallbackKicker
          : texts.slides.spikeKicker,
      );
      appendSentence(
        parts,
        `${data.day}, ${data.msgCount} ${texts.slides.messages}`,
      );
      if (data.isFallback)
        appendSentence(parts, texts.slides.spikeFallbackNote);
      if (data.participantIds.length > 0) {
        appendSentence(
          parts,
          `${texts.slides.spikeParticipants} (${data.participantIds.length}): ${data.participantIds
            .map((id) => personLabel(id))
            .join(", ")}`,
        );
      }
      appendSentence(
        parts,
        `${texts.slides.unusualWords}: ${wordsToText(data.unusualWords) || texts.slides.noWords}`,
      );
      break;
    }
    case "words": {
      const data = slide.data;
      appendSentence(
        parts,
        `${texts.slides.topWords}: ${wordsToText(data.topWords) || texts.slides.noWords}`,
      );
      appendSentence(
        parts,
        `${texts.slides.born}: ${wordsToText(data.born) || texts.slides.noWords}`,
      );
      appendSentence(
        parts,
        `${texts.slides.died}: ${wordsToText(data.died) || texts.slides.noWords}`,
      );
      if (data.thenNow !== null) {
        appendSentence(
          parts,
          `${texts.slides.thenNow}. ${texts.slides.thenLabel}: ${windowToText(data.thenNow.before)}`,
        );
        appendSentence(
          parts,
          `${texts.slides.now}: ${windowToText(data.thenNow.after)}`,
        );
      }
      if (data.tilt !== null) {
        appendSentence(parts, tiltToText(data.tilt));
      }
      if (data.pairWords !== null) {
        const shared =
          wordsToText(data.pairWords.shared) || texts.slides.noWords;
        appendSentence(
          parts,
          `${texts.slides.pairWords}. ${texts.slides.pairShared}: ${shared}`,
        );
        for (const entry of data.pairWords.personal) {
          appendSentence(
            parts,
            `${texts.slides.pairPersonal} ${personLabel(entry.participantId)}: ${
              wordsToText(entry.words) || texts.slides.noWords
            }`,
          );
        }
      }
      if (data.yoy !== undefined) {
        appendSentence(parts, yoyToText(data.yoy));
      }
      break;
    }
    case "mirror": {
      const data = slide.data;
      const names = participantNames(data.participants);
      if (data.selectable) {
        const people = data.participants
          .map(
            (participant) =>
              `${personLabel(participant.id, participant.name)} (${participant.msgCount} ${texts.slides.messages})`,
          )
          .join(", ");
        appendSentence(
          parts,
          `${texts.slides.chooseYourself}: ${people || texts.slides.noData}`,
        );
      } else {
        appendSentence(parts, texts.slides.noSelect);
      }
      const card = data.cards[0];
      if (card !== undefined) {
        appendSentence(parts, mirrorCardToText(card, names));
      } else {
        appendSentence(parts, texts.slides.noData);
      }
      if (data.emotions !== undefined) {
        appendSentence(parts, emotionsToText(data.emotions));
      }
      if (data.pairRoles !== null) {
        for (const role of data.pairRoles) {
          appendSentence(
            parts,
            `${texts.slides.pairRoles} — ${personLabel(role.participantId, names.get(role.participantId))}: ${role.role}, ${role.evidence}`,
          );
        }
      }
      break;
    }
    case "finale": {
      const data = slide.data;
      if (data.summary.length > 0) {
        appendSentence(
          parts,
          data.summary.map((item) => `${item.label}: ${item.value}`).join("; "),
        );
      } else {
        appendSentence(parts, texts.slides.noData);
      }
      appendSentence(
        parts,
        data.hasTracks
          ? `${texts.slides.finaleTracks}. ${texts.slides.finaleTracksNote}`
          : texts.slides.finaleNoTracks,
      );
      break;
    }
    case "record": {
      const data = slide.data;
      if (data.records.length > 0) {
        const rows = data.records
          .map((record) => {
            const who =
              record.participantId === null
                ? ""
                : ` (${personLabel(record.participantId)})`;
            return `${record.label} — ${record.value}${who}`;
          })
          .join("; ");
        appendSentence(parts, rows);
      } else {
        appendSentence(parts, texts.slides.noData);
      }
      break;
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export { slideToText };
