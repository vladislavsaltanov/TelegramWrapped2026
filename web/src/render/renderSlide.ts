import type { DeckSlide, PrologueData } from "@tgwrapped/contracts";
import { texts } from "../ui/texts.ts";
import { FONT_FAMILY } from "./fonts.ts";

export interface RenderAssets {
  width: number;
  height: number;
}

export const CANONICAL_WIDTH = 1080;
export const CANONICAL_HEIGHT = 1920;
export const T_END = 1;

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function setFont(ctx: Canvas2D, size: number, weight = 700): void {
  ctx.font = `${weight} ${size}px "${FONT_FAMILY}", system-ui, -apple-system, "Segoe UI", sans-serif`;
}

function fitFont(
  ctx: Canvas2D,
  text: string,
  maxWidth: number,
  startSize: number,
  weight = 800,
): void {
  let size = startSize;
  while (size > 32) {
    setFont(ctx, size, weight);
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 4;
  }
  setFont(ctx, size, weight);
}

function drawBackground(ctx: Canvas2D, width: number, height: number): void {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#0f1b3d");
  gradient.addColorStop(0.55, "#3b1d5e");
  gradient.addColorStop(1, "#0b1220");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#60a5fa";
  ctx.beginPath();
  ctx.arc(width * 0.82, height * 0.16, width * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f472b6";
  ctx.beginPath();
  ctx.arc(width * 0.12, height * 0.84, width * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawFooter(ctx: Canvas2D, width: number, height: number): void {
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  setFont(ctx, 30, 500);
  ctx.fillText(texts.slides.footer, width / 2, height - 72);
}

function renderPrologue(
  ctx: Canvas2D,
  data: PrologueData,
  width: number,
  height: number,
): void {
  const margin = 88;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  setFont(ctx, 34, 600);
  ctx.fillText(texts.slides.prologueKicker.toUpperCase(), margin, 190);

  ctx.fillStyle = "#ffffff";
  fitFont(ctx, texts.slides.prologueTitle, width - margin * 2, 92, 800);
  ctx.fillText(texts.slides.prologueTitle, margin, 330);

  const countText = String(data.msgCount);
  ctx.fillStyle = "#ffffff";
  fitFont(ctx, countText, width - margin * 2, 280, 800);
  ctx.fillText(countText, margin, 760);

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  setFont(ctx, 52, 600);
  ctx.fillText(texts.slides.messages, margin, 840);

  const columnWidth = (width - margin * 2) / 2;
  ctx.fillStyle = "#ffffff";
  fitFont(ctx, String(data.activeDays), columnWidth - 32, 140, 800);
  ctx.fillText(String(data.activeDays), margin, 1110);
  fitFont(ctx, String(data.participantCount), columnWidth - 32, 140, 800);
  ctx.fillText(String(data.participantCount), margin + columnWidth, 1110);

  ctx.fillStyle = "rgba(255,255,255,0.7)";
  setFont(ctx, 38, 500);
  ctx.fillText(texts.slides.activeDays, margin, 1170);
  ctx.fillText(texts.slides.participants, margin + columnWidth, 1170);

  if (data.firstMessage !== null) {
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    setFont(ctx, 34, 500);
    ctx.fillText(texts.slides.firstMessage, margin, 1430);
    ctx.fillStyle = "#ffffff";
    setFont(ctx, 56, 700);
    ctx.fillText(data.firstMessage.day, margin, 1508);
  }

  drawFooter(ctx, width, height);
}

function renderGeneric(
  ctx: Canvas2D,
  slide: DeckSlide,
  width: number,
  height: number,
): void {
  const margin = 88;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff";
  fitFont(ctx, slide.title, width - margin * 2, 96, 800);
  ctx.fillText(slide.title, margin, 360);
  if (slide.subtitle) {
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    setFont(ctx, 44, 500);
    ctx.fillText(slide.subtitle, margin, 440);
  }
  drawFooter(ctx, width, height);
}

/** Single render source for preview and PNG export. */
export function renderSlide(
  ctx: Canvas2D,
  slide: DeckSlide,
  assets: RenderAssets,
  _t: number,
): void {
  drawBackground(ctx, assets.width, assets.height);
  if (slide.kind === "prologue") {
    renderPrologue(ctx, slide.data, assets.width, assets.height);
  } else {
    renderGeneric(ctx, slide, assets.width, assets.height);
  }
}

export function slideToText(slide: DeckSlide): string {
  if (slide.kind === "prologue") {
    const { data } = slide;
    const first =
      data.firstMessage === null
        ? ""
        : ` ${texts.slides.firstMessage}: ${data.firstMessage.day}.`;
    return `${slide.title}. ${data.msgCount} ${texts.slides.messages}, ${data.activeDays} ${texts.slides.activeDays}, ${data.participantCount} ${texts.slides.participants}.${first}`;
  }
  return `${slide.title}. ${slide.subtitle ?? ""}`.trim();
}
