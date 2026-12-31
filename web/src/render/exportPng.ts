import type { DeckSlide } from "@tgwrapped/contracts";
import { texts } from "../ui/texts.ts";
import { ensureFontsLoaded, FONT_CONDENSED } from "./fonts.ts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  drawBackground,
  type RenderAssets,
  renderSlide,
  T_END,
} from "./renderSlide.ts";

const ASSETS: RenderAssets = {
  width: CANONICAL_WIDTH,
  height: CANONICAL_HEIGHT,
};

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";

/** Copy resolved styles so the standalone SVG never depends on page CSS. */
function inlineStyles(source: Element, target: Element): void {
  const els = [source, ...Array.from(source.querySelectorAll("*"))];
  const clones = [target, ...Array.from(target.querySelectorAll("*"))];
  for (let i = 0; i < els.length; i += 1) {
    const from = els[i] as HTMLElement | undefined;
    const to = clones[i] as HTMLElement | undefined;
    if (!from || !to || !from.style) continue;
    const cs = getComputedStyle(from);
    to.removeAttribute("style");
    for (const prop of cs) {
      // Animations must not restart inside the exported SVG document.
      if (prop.startsWith("animation") || prop.startsWith("transition"))
        continue;
      to.style.setProperty(prop, cs.getPropertyValue(prop));
    }
    to.style.setProperty("animation", "none");
    to.style.setProperty("transition", "none");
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

/** Inline every @font-face of the deck fonts as data: URLs for the SVG. */
async function inlineFontCss(): Promise<string> {
  const faces: Array<{ cssText: string; urls: string[] }> = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheets are not readable and not ours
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
          // A font that fails to inline falls back to a system face.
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

/**
 * Photograph the live slide DOM (whatever act / choice / scratch state is on
 * screen right now) into a PNG over the deck's thermal backdrop with the
 * "Telegram Wrapped 2026" signature along the bottom.
 */
async function captureLiveSlidePng(): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const live = document.querySelector(
    ".deck-shell .deck-slide-host > .deck-slide",
  );
  if (!(live instanceof HTMLElement)) return null;
  const vw = Math.max(320, document.documentElement.clientWidth);
  const vh = Math.max(320, document.documentElement.clientHeight);

  await ensureFontsLoaded();
  {
    // Freeze nothing on the page: computed styles already carry the finished
    // (fill: forwards) values, and the clone gets animation: none inline.

    const clone = live.cloneNode(true) as HTMLElement;
    inlineStyles(live, clone);

    // Decorative full-screen backdrops and WebGL canvases cannot travel into
    // an <img> SVG: the thermal base background stands in for them.
    for (const node of clone.querySelectorAll(
      ".slide-fx-canvas, .slide-fx-layer, canvas, .sr-only, .deck-exit-ghost",
    )) {
      node.remove();
    }

    clone.style.height = "100%";
    clone.style.maxHeight = "100%";
    // If the live slide is taller than the viewport (scrollable), shrink the
    // snapshot slightly so nothing is cut off and nothing runs under the
    // "Telegram Wrapped 2026" line along the bottom.
    const reserve = 84; // keep the bottom band clear for the signature line
    const k = Math.min(1, (vh - reserve) / live.scrollHeight);
    if (k < 1) {
      clone.style.transform = `scale(${k})`;
      clone.style.transformOrigin = "center top";
      clone.style.height = `${vh / k}px`;
    }

    const wrapper = document.createElement("div");
    wrapper.setAttribute("xmlns", XHTML_NS);
    wrapper.style.width = `${vw}px`;
    wrapper.style.height = `${vh}px`;
    wrapper.style.overflow = "hidden";
    wrapper.style.position = "relative";
    wrapper.appendChild(clone);

    const fontCss = await inlineFontCss();

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("xmlns", SVG_NS);
    svg.setAttribute("width", String(vw));
    svg.setAttribute("height", String(vh));
    svg.setAttribute("viewBox", `0 0 ${vw} ${vh}`);
    const style = document.createElementNS(SVG_NS, "style");
    style.setAttribute("type", "text/css");
    style.textContent = fontCss;
    svg.appendChild(style);
    const fo = document.createElementNS(SVG_NS, "foreignObject");
    fo.setAttribute("x", "0");
    fo.setAttribute("y", "0");
    fo.setAttribute("width", String(vw));
    fo.setAttribute("height", String(vh));
    fo.appendChild(wrapper);
    svg.appendChild(fo);

    const serialized = new XMLSerializer().serializeToString(svg);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
    const img = await loadImage(dataUrl);

    const width = CANONICAL_WIDTH;
    const height = Math.round((CANONICAL_WIDTH * vh) / vw);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D_CONTEXT_UNAVAILABLE");
    drawBackground(ctx, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    ctx.fillStyle = "rgba(246,242,235,0.55)";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 ${Math.max(16, Math.round(height * 0.04))}px "${FONT_CONDENSED}", sans-serif`;
    ctx.fillText(
      texts.slides.footer.toUpperCase(),
      width / 2,
      height - Math.max(14, Math.round(height * 0.025)),
    );

    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG_ENCODE_FAILED"));
      }, "image/png");
    });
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
 * Download the slide the way it looks on screen. Falls back to the
 * offline canvas renderer only when there is no live slide DOM to photograph.
 */
export async function slideToPng(
  slide: DeckSlide,
  assets: RenderAssets = ASSETS,
): Promise<Blob> {
  try {
    const live = await captureLiveSlidePng();
    if (live) return live;
  } catch {
    // Fall through to the deterministic canvas renderer.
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
