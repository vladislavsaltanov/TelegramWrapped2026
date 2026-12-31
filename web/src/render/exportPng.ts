import type { DeckSlide } from "@tgwrapped/contracts";
import { ensureFontsLoaded } from "./fonts.ts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  drawBackground,
  drawFooter,
  drawThermalOverlay,
  type RenderAssets,
  renderSlide,
  T_END,
} from "./renderSlide.ts";

const EXPORT_WIDTH = CANONICAL_WIDTH; // 1080
const EXPORT_HEIGHT = CANONICAL_HEIGHT; // 1350 (exact 4:5 vertical)
// Layout stage matches exact 4:5 aspect ratio at 2× pixel density.
const STAGE_W = 540;
const STAGE_H = 675;
const FOOTER_RESERVE_PX = 42; // 84px reserved bottom band at 1080×1350

const ASSETS: RenderAssets = {
  width: EXPORT_WIDTH,
  height: EXPORT_HEIGHT,
};

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";

const FALLBACK_ACCENTS: Readonly<Record<string, string>> = {
  "pine-champagne": "#79c98f",
  "hearth-coral": "#e57b76",
  "winter-twilight": "#93d3f4",
  "holo-foil": "#f3a664",
};

/**
 * Copy resolved styles from live laid-out DOM into SVG clone.
 * Resolves properties that break inside isolated SVG foreignObject
 * (background-clip: text, backdrop-filter, running animations, opacity: 0 beats).
 */
function inlineStyles(
  source: Element,
  target: Element,
  paletteName: string,
): void {
  const accent = FALLBACK_ACCENTS[paletteName] ?? "#79c98f";
  const els = [source, ...Array.from(source.querySelectorAll("*"))];
  const clones = [target, ...Array.from(target.querySelectorAll("*"))];
  for (let i = 0; i < els.length; i += 1) {
    const from = els[i] as HTMLElement | undefined;
    const to = clones[i] as HTMLElement | undefined;
    if (!from || !to || !from.style) continue;
    const cs = getComputedStyle(from);
    to.removeAttribute("style");
    for (const prop of cs) {
      if (
        prop.startsWith("animation") ||
        prop.startsWith("transition") ||
        prop === "backdrop-filter" ||
        prop === "-webkit-backdrop-filter" ||
        prop === "will-change" ||
        prop === "filter"
      ) {
        continue;
      }
      to.style.setProperty(prop, cs.getPropertyValue(prop));
    }
    // Newly cloned DOM nodes restart entrance keyframes at t=0 (opacity: 0);
    // force every animated slide element to its settled visible end-state.
    if (
      from.classList.contains("deck-slide") ||
      from.classList.contains("slide-header") ||
      from.classList.contains("slide-content") ||
      from.classList.contains("fx-beat") ||
      from.classList.contains("fx-blur-text__word") ||
      from.classList.contains("editorial-rank-row") ||
      from.classList.contains("thermal-vbar__fill") ||
      from.parentElement?.classList.contains("editorial-stack") ||
      from.parentElement?.classList.contains("riddle-stage")
    ) {
      to.style.setProperty("opacity", "1");
      to.style.setProperty("transform", "none");
      to.style.setProperty("filter", "none");
    }
    // SVG foreignObject drops or blanks background-clip:text gradients.
    const bgClip =
      cs.getPropertyValue("-webkit-background-clip") ||
      cs.getPropertyValue("background-clip");
    if (bgClip.includes("text") && cs.color === "rgba(0, 0, 0, 0)") {
      to.style.setProperty("color", accent);
      to.style.setProperty("background", "none");
      to.style.setProperty("background-image", "none");
      to.style.setProperty("-webkit-background-clip", "border-box");
      to.style.setProperty("background-clip", "border-box");
    }
    to.style.setProperty("animation", "none");
    to.style.setProperty("transition", "none");
    to.style.setProperty("filter", "none");
    to.style.setProperty("backdrop-filter", "none");
    to.style.setProperty("-webkit-backdrop-filter", "none");
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("FONT_READ_FAILED"));
    reader.readAsDataURL(blob);
  });
}

const urlCache = new Map<string, Promise<string>>();

function fontUrlData(url: string): Promise<string> {
  const abs = new URL(url, location.href).href;
  const cached = urlCache.get(abs);
  if (cached) return cached;
  const task = fetch(abs)
    .then((res) =>
      res.ok ? res.blob() : Promise.reject(new Error("FONT_HTTP")),
    )
    .then(blobToDataUrl);
  urlCache.set(abs, task);
  return task;
}

/** Inline every @font-face rule as data: URLs so the exported SVG keeps exact typography. */
async function inlineFontCss(): Promise<string> {
  const faces: Array<{ cssText: string; urls: string[] }> = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const urls = Array.from(
        rule.style
          .getPropertyValue("src")
          .matchAll(/url\((['"]?)([^)'"]+)\1\)/g),
      )
        .map((m) => m[2])
        .filter((u): u is string => Boolean(u));
      if (urls.length === 0) continue;
      faces.push({ cssText: rule.cssText, urls });
    }
  }
  const blocks = await Promise.all(
    faces.map(async ({ cssText, urls }) => {
      let text = cssText;
      for (const url of urls) {
        try {
          const dataUrl = await fontUrlData(url);
          text = text.split(url).join(dataUrl);
        } catch {
          // Font fallback stays usable.
        }
      }
      return text;
    }),
  );
  return blocks.join("\n");
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(
      () => reject(new Error("SVG_IMAGE_TIMEOUT")),
      8000,
    );
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("SVG_IMAGE_FAILED"));
    };
    img.src = src;
  });
}

/** Draw the live WebGL GrainGradient canvas cropped with cover-fit into 4:5 bounds. */
function drawLiveBackdrop(
  ctx: CanvasRenderingContext2D,
  shell: Element,
  width: number,
  height: number,
  paletteName: string,
): void {
  drawBackground(ctx, width, height, paletteName);
  const grainCanvas = shell.querySelector(
    ".grain-gradient__shader canvas",
  ) as HTMLCanvasElement | null;
  if (grainCanvas && grainCanvas.width > 0 && grainCanvas.height > 0) {
    try {
      const srcRatio = grainCanvas.width / grainCanvas.height;
      const dstRatio = width / height;
      let sx = 0;
      let sy = 0;
      let sw = grainCanvas.width;
      let sh = grainCanvas.height;
      if (srcRatio > dstRatio) {
        sw = grainCanvas.height * dstRatio;
        sx = (grainCanvas.width - sw) / 2;
      } else {
        sh = grainCanvas.width / dstRatio;
        sy = (grainCanvas.height - sh) / 2;
      }
      ctx.save();
      // Match .grain-gradient__shader { opacity: 0.42 } in fx.css exactly.
      ctx.globalAlpha = 0.42;
      ctx.drawImage(grainCanvas, sx, sy, sw, sh, 0, 0, width, height);
      ctx.restore();
      drawThermalOverlay(ctx, width, height, paletteName);
    } catch {
      // Fallback gradient already drawn underneath.
    }
  }
}

function drawBackdropLayer(
  ctx: CanvasRenderingContext2D,
  shell: Element,
  live: Element,
  width: number,
  height: number,
  paletteName: string,
): void {
  drawLiveBackdrop(ctx, shell, width, height, paletteName);
  // Composite optional slide FX canvas (LineSpiral / Heatwave / GlyphField)
  // if mounted inside the live slide with preserve-able pixels.
  const fxCanvas = live.querySelector(
    ".slide-fx-layer canvas",
  ) as HTMLCanvasElement | null;
  if (fxCanvas && fxCanvas.width > 0 && fxCanvas.height > 0) {
    try {
      const srcRatio = fxCanvas.width / fxCanvas.height;
      const dstRatio = width / height;
      let sx = 0;
      let sy = 0;
      let sw = fxCanvas.width;
      let sh = fxCanvas.height;
      if (srcRatio > dstRatio) {
        sw = fxCanvas.height * dstRatio;
        sx = (fxCanvas.width - sw) / 2;
      } else {
        sh = fxCanvas.width / dstRatio;
        sy = (fxCanvas.height - sh) / 2;
      }
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.drawImage(fxCanvas, sx, sy, sw, sh, 0, 0, width, height);
      ctx.restore();
    } catch {
      // Optional WebGL FX layer may not preserve its buffer.
    }
  }
}

/**
 * Snapshot the live slide laid out inside a hidden 4:5 (540×675 → 1080×1350)
 * container sharing .deck-shell's exact CSS variables and active palette.
 */
async function captureLiveSlidePng(): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const shell = document.querySelector(".deck-shell");
  const live = shell?.querySelector(".deck-slide-host > .deck-slide");
  if (!(shell instanceof HTMLElement) || !(live instanceof HTMLElement)) {
    return null;
  }

  const paletteName = shell.getAttribute("data-palette") ?? "pine-champagne";
  await ensureFontsLoaded();

  // Stage an invisible 4:5 portrait copy inside .deck-shell so computed styles
  // match the active palette tokens and portrait spacing/word-wrap naturally.
  const stageHost = document.createElement("div");
  stageHost.setAttribute("aria-hidden", "true");
  stageHost.style.position = "fixed";
  stageHost.style.left = "-10000px";
  stageHost.style.top = "0";
  stageHost.style.width = `${STAGE_W}px`;
  stageHost.style.height = `${STAGE_H}px`;
  stageHost.style.overflow = "hidden";
  stageHost.style.pointerEvents = "none";
  // Keep visibility: visible so descendants inherit visible computed styles.
  stageHost.style.visibility = "visible";
  stageHost.style.display = "flex";
  stageHost.style.flexDirection = "column";

  const staged = live.cloneNode(true) as HTMLElement;
  // Remove decorative full-screen canvases/layers before layout measurement.
  for (const node of staged.querySelectorAll(
    ".slide-fx-canvas, .slide-fx-layer, canvas, .sr-only, .deck-exit-ghost",
  )) {
    node.remove();
  }
  staged.classList.remove("deck-slide--leaving");
  staged.style.width = `${STAGE_W}px`;
  staged.style.maxWidth = `${STAGE_W}px`;
  staged.style.height = `${STAGE_H - FOOTER_RESERVE_PX}px`;
  staged.style.maxHeight = `${STAGE_H - FOOTER_RESERVE_PX}px`;
  staged.style.padding = "34px 28px 18px";
  staged.style.margin = "0";
  staged.style.overflow = "hidden";
  staged.style.animation = "none";
  staged.style.opacity = "1";
  // Disable animations across cloned descendants so layout reads settled styles.
  for (const el of staged.querySelectorAll("*")) {
    const html = el as HTMLElement;
    if (html.style) {
      html.style.animation = "none";
      html.style.transition = "none";
      if (
        !html.classList.contains("riddle-option") ||
        !html.classList.contains("is-wrong")
      ) {
        html.style.opacity = "";
      }
    }
  }
  stageHost.appendChild(staged);
  shell.appendChild(stageHost);

  try {
    // Force layout flush inside the 4:5 box before sampling computed styles.
    const measuredH = staged.scrollHeight;
    const targetH = STAGE_H - FOOTER_RESERVE_PX;

    const exportClone = staged.cloneNode(true) as HTMLElement;
    inlineStyles(staged, exportClone, paletteName);
    exportClone.style.visibility = "visible";
    exportClone.style.background = "transparent";
    exportClone.style.width = `${STAGE_W}px`;
    exportClone.style.maxWidth = `${STAGE_W}px`;
    exportClone.style.height = `${targetH}px`;
    exportClone.style.maxHeight = `${targetH}px`;

    // Gentle shrink only if content genuinely exceeds 4:5 content band.
    const k = measuredH > targetH + 2 ? Math.min(1, targetH / measuredH) : 1;
    if (k < 1) {
      exportClone.style.height = `${measuredH}px`;
      exportClone.style.maxHeight = "none";
      exportClone.style.transform = `scale(${k})`;
      exportClone.style.transformOrigin = "center top";
    }

    const wrapper = document.createElement("div");
    wrapper.setAttribute("xmlns", XHTML_NS);
    wrapper.style.width = `${STAGE_W}px`;
    wrapper.style.height = `${STAGE_H}px`;
    wrapper.style.overflow = "hidden";
    wrapper.style.position = "relative";
    wrapper.style.background = "transparent";
    wrapper.appendChild(exportClone);

    const fontCss = await inlineFontCss();

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("xmlns", SVG_NS);
    svg.setAttribute("width", String(STAGE_W));
    svg.setAttribute("height", String(STAGE_H));
    svg.setAttribute("viewBox", `0 0 ${STAGE_W} ${STAGE_H}`);
    const style = document.createElementNS(SVG_NS, "style");
    style.setAttribute("type", "text/css");
    style.textContent = fontCss;
    svg.appendChild(style);
    const fo = document.createElementNS(SVG_NS, "foreignObject");
    fo.setAttribute("x", "0");
    fo.setAttribute("y", "0");
    fo.setAttribute("width", String(STAGE_W));
    fo.setAttribute("height", String(STAGE_H));
    fo.appendChild(wrapper);
    svg.appendChild(fo);

    const serialized = new XMLSerializer().serializeToString(svg);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
    const img = await loadImage(dataUrl);

    const canvas = document.createElement("canvas");
    canvas.width = EXPORT_WIDTH;
    canvas.height = EXPORT_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D_CONTEXT_UNAVAILABLE");

    drawBackdropLayer(
      ctx,
      shell,
      live,
      EXPORT_WIDTH,
      EXPORT_HEIGHT,
      paletteName,
    );
    ctx.drawImage(img, 0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);
    drawFooter(ctx, EXPORT_WIDTH, EXPORT_HEIGHT);

    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG_ENCODE_FAILED"));
      }, "image/png");
    });
  } finally {
    stageHost.remove();
  }
}

async function slideToPngCanvas(
  slide: DeckSlide,
  assets: RenderAssets,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(assets.width, assets.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D_CONTEXT_UNAVAILABLE");
    renderSlide(ctx, slide, assets, T_END);
    return canvas.convertToBlob({ type: "image/png" });
  }

  const canvas = document.createElement("canvas");
  canvas.width = assets.width;
  canvas.height = assets.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D_CONTEXT_UNAVAILABLE");
  renderSlide(ctx, slide, assets, T_END);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG_ENCODE_FAILED"));
    }, "image/png");
  });
}

/**
 * Download the active slide as a vertical 4:5 (1080×1350) PNG matching the
 * live palette, typography, and layout, with reserved bottom signature.
 */
export async function slideToPng(
  slide: DeckSlide,
  assets: RenderAssets = ASSETS,
): Promise<Blob> {
  try {
    const live = await captureLiveSlidePng();
    if (live) return live;
  } catch {
    // Fall through to the deterministic offline canvas renderer.
  }
  return slideToPngCanvas(slide, assets);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
