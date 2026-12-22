import type { DeckSlide } from "@tgwrapped/contracts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  type RenderAssets,
  renderSlide,
  T_END,
} from "./renderSlide.ts";

const ASSETS: RenderAssets = {
  width: CANONICAL_WIDTH,
  height: CANONICAL_HEIGHT,
};

export async function slideToPng(
  slide: DeckSlide,
  assets: RenderAssets = ASSETS,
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
