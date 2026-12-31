import type { ComponentChildren, Ref } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { FoilCard } from "../fx/HoloCard.tsx";
import { IconSparkle } from "../fx/icons.tsx";
import { SpecularButton } from "../fx/SpecularButton.tsx";
import { texts } from "../texts.ts";

export interface ScratchRevealViewProps {
  revealKey: string;
  label?: string;
  revealed: boolean;
  /** Small confetti salute right after the cover is scratched away. */
  confetti?: boolean;
  onReveal: (revealKey: string) => void;
  children: ComponentChildren;
  canvasRef?: Ref<HTMLCanvasElement>;
  onCanvasPointerDown?: (event: PointerEvent) => void;
  onCanvasPointerMove?: (event: PointerEvent) => void;
  onCanvasPointerUp?: (event: PointerEvent) => void;
  onCanvasPointerCancel?: (event: PointerEvent) => void;
}

const CONFETTI_COLORS = [
  "#79c98f",
  "#f3a664",
  "#93d3f4",
  "#e57b76",
  "#f6f2eb",
  "#ffd166",
] as const;

/** Deterministic lightweight confetti burst (no canvas, no timers). */
function ScratchConfetti() {
  const pieces = Array.from({ length: 26 }, (_, index) => {
    const angle = (index / 26) * Math.PI * 2 + (index % 3) * 0.37;
    const distance = 92 + ((index * 41) % 86);
    const dx = Math.round(Math.cos(angle) * distance);
    const dy = Math.round(Math.sin(angle) * distance * 0.72 - 30);
    const rot = ((index * 53) % 360) - 180;
    const delay = (index % 4) * 28;
    const color = CONFETTI_COLORS[index % CONFETTI_COLORS.length];
    const shape = index % 3 === 0 ? "circle" : "rect";
    return (
      <span
        key={index}
        class={`scratch-confetti__piece scratch-confetti__piece--${shape}`}
        style={{
          "--dx": `${dx}px`,
          "--dy": `${dy}px`,
          "--rot": `${rot}deg`,
          "--delay": `${delay}ms`,
          backgroundColor: color,
        }}
      />
    );
  });
  return (
    <span class="scratch-confetti" aria-hidden="true" data-export-hide="true">
      {pieces}
    </span>
  );
}

/**
 * Pure presentational part of ScratchReveal (unit-testable without DOM/canvas).
 * The covered state stays flat (no 3D tilt) with a dark high-contrast reveal
 * stage beneath the opaque foil canvas so every stroke visibly uncovers text.
 */
export function ScratchRevealView(props: ScratchRevealViewProps) {
  const {
    revealKey,
    label,
    revealed,
    onReveal,
    children,
    canvasRef,
    onCanvasPointerDown,
    onCanvasPointerMove,
    onCanvasPointerUp,
    onCanvasPointerCancel,
  } = props;

  if (revealed) {
    return (
      <div
        class="scratch-revealed"
        data-scratch-key={revealKey}
        data-revealed="true"
      >
        {props.confetti ? <ScratchConfetti /> : null}
        <FoilCard variant="dark" spine="2026 WRAPPED" serial="#01">
          {label ? <span class="scratch-label">{label}: </span> : null}
          <div class="scratch-revealed__value">{children}</div>
        </FoilCard>
      </div>
    );
  }

  return (
    <div
      class="scratch-wrap"
      data-scratch-key={revealKey}
      data-revealed="false"
      data-nav-ignore="true"
    >
      <div class="scratch-card-frame" data-nav-ignore="true">
        <div class="scratch-stage" data-nav-ignore="true">
          <div class="scratch-under" aria-hidden="true">
            {label ? <span class="scratch-label">{label}: </span> : null}
            {children}
          </div>
          <canvas
            {...(canvasRef ? { ref: canvasRef } : {})}
            class="scratch-canvas"
            data-nav-ignore="true"
            aria-label={texts.slides.scratchLabel}
            {...(onCanvasPointerDown
              ? { onPointerDown: onCanvasPointerDown }
              : {})}
            {...(onCanvasPointerMove
              ? { onPointerMove: onCanvasPointerMove }
              : {})}
            {...(onCanvasPointerUp ? { onPointerUp: onCanvasPointerUp } : {})}
            {...(onCanvasPointerCancel
              ? { onPointerCancel: onCanvasPointerCancel }
              : {})}
          />
        </div>
        <div class="scratch-card-spine" aria-hidden="true">
          <span>2026 WRAPPED</span>
          <span>PACK</span>
        </div>
      </div>
      <SpecularButton
        variant="ghost"
        class="scratch-open-btn"
        data-nav-ignore="true"
        aria-label={texts.slides.scratchOpenAria}
        onClick={() => onReveal(revealKey)}
      >
        <IconSparkle size={15} />
        <span>{texts.slides.scratchOpen}</span>
      </SpecularButton>
    </div>
  );
}

export interface ScratchRevealProps {
  revealKey: string;
  label?: string;
  revealed: boolean;
  onReveal: (revealKey: string) => void;
  autoReveal?: boolean;
  autoRevealMs?: number;
  children: ComponentChildren;
}

function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function clearedFraction(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width === 0 || canvas.height === 0) return 0;
  try {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let transparent = 0;
    let total = 0;
    for (let i = 3; i < data.length; i += 16) {
      total += 1;
      if ((data[i] ?? 0) < 40) transparent += 1;
    }
    return total > 0 ? transparent / total : 0;
  } catch {
    return 0;
  }
}

/** Paint opaque iridescent foil cover on the scratch canvas. */
function paintFoilPack(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
) {
  ctx.globalCompositeOperation = "source-over";
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#f5caa0");
  grad.addColorStop(0.28, "#f0b9b5");
  grad.addColorStop(0.56, "#c6e9fb");
  grad.addColorStop(0.8, "#b7e4c7");
  grad.addColorStop(1, "#f6d4a8");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
  ctx.lineWidth = Math.max(1, 2 * dpr);
  const step = Math.round(22 * dpr);
  for (let x = -height; x < width + height; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + height * 0.45, height);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = "rgba(20, 19, 24, 0.14)";
  const ridge = Math.max(3, Math.round(5 * dpr));
  ctx.fillRect(0, ridge, width, Math.max(1, dpr));
  ctx.fillRect(0, ridge * 2.2, width, Math.max(1, dpr));
  ctx.fillRect(0, height - ridge, width, Math.max(1, dpr));
  ctx.fillRect(0, height - ridge * 2.2, width, Math.max(1, dpr));

  ctx.fillStyle = "#141318";
  const fontSize = Math.max(11, Math.min(15, width / (dpr * 24)));
  ctx.font = `700 ${Math.round(fontSize * dpr)}px "Unbounded", "Onest", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    texts.slides.scratchLabel,
    width / 2,
    height / 2,
    Math.max(40, width - 36 * dpr),
  );
}

/** Interactive foil scratch reveal; [Command] erases cover on pointer drag. */
export function ScratchReveal(props: ScratchRevealProps) {
  const { revealKey, revealed, onReveal } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastCheckRef = useRef(0);
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;
  const [reduced] = useState(prefersReducedMotion);
  const [confetti, setConfetti] = useState(false);
  const wasRevealedRef = useRef(revealed);

  // Salute only on the actual reveal transition of this mounted card.
  useEffect(() => {
    const was = wasRevealedRef.current;
    wasRevealedRef.current = revealed;
    if (!revealed || was || reduced) return undefined;
    setConfetti(true);
    const timer = window.setTimeout(() => setConfetti(false), 1150);
    return () => window.clearTimeout(timer);
  }, [revealed, reduced]);

  useEffect(() => {
    if (reduced && !revealed) onRevealRef.current(revealKey);
  }, [reduced, revealed, revealKey]);

  useEffect(() => {
    if (revealed || reduced || !props.autoReveal) return;
    const delay = props.autoRevealMs ?? 16_000;
    const timer = setTimeout(() => onRevealRef.current(revealKey), delay);
    return () => clearTimeout(timer);
  }, [revealed, reduced, props.autoReveal, props.autoRevealMs, revealKey]);

  // Repaint only on real size changes (> 4 px) so subpixel jitter never wipes scratches.
  useEffect(() => {
    if (revealed || reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let lastWidth = 0;
    let lastHeight = 0;

    const paintCover = () => {
      const parent = canvas.parentElement;
      const rect = (parent ?? canvas).getBoundingClientRect();
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const cssWidth = rect.width || 320;
      const cssHeight = rect.height || 164;
      const width = Math.max(1, Math.round(cssWidth * dpr));
      const height = Math.max(1, Math.round(cssHeight * dpr));
      if (
        lastWidth > 0 &&
        Math.abs(width - lastWidth) <= 4 &&
        Math.abs(height - lastHeight) <= 4
      ) {
        return;
      }
      lastWidth = width;
      lastHeight = height;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      paintFoilPack(ctx, width, height, dpr);
    };

    paintCover();
    const raf = window.requestAnimationFrame(paintCover);
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => paintCover());
      if (canvas.parentElement) observer.observe(canvas.parentElement);
      return () => {
        window.cancelAnimationFrame(raf);
        observer.disconnect();
      };
    }
    return () => window.cancelAnimationFrame(raf);
  }, [revealed, reduced]);

  const pointFromEvent = (event: PointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const strokeTo = (point: { x: number; y: number }, fromStart: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(32, canvas.width * 0.095);
    ctx.strokeStyle = "rgba(0,0,0,1)";
    const prev = fromStart ? point : (lastPointRef.current ?? point);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(point.x + 0.01, point.y + 0.01);
    ctx.stroke();
    ctx.restore();
    lastPointRef.current = point;
  };

  const checkThreshold = (force: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const now = Date.now();
    if (!force && now - lastCheckRef.current < 50) return;
    lastCheckRef.current = now;
    if (clearedFraction(canvas) >= 0.35) {
      drawingRef.current = false;
      onRevealRef.current(revealKey);
    }
  };

  return (
    <ScratchRevealView
      revealKey={revealKey}
      {...(props.label !== undefined ? { label: props.label } : {})}
      revealed={revealed || reduced}
      confetti={confetti}
      onReveal={onReveal}
      canvasRef={canvasRef}
      onCanvasPointerDown={(event) => {
        event.stopPropagation();
        drawingRef.current = true;
        try {
          (event.currentTarget as HTMLCanvasElement | null)?.setPointerCapture(
            event.pointerId,
          );
        } catch {
          // pointer capture is best-effort
        }
        const point = pointFromEvent(event);
        if (point) strokeTo(point, true);
        checkThreshold(false);
      }}
      onCanvasPointerMove={(event) => {
        // Fallback when pointerdown started outside or capture was dropped during drag.
        const dragging =
          drawingRef.current ||
          (event.pointerType === "mouse" && (event.buttons & 1) === 1);
        if (!dragging) return;
        event.stopPropagation();
        const isFirst = !drawingRef.current;
        drawingRef.current = true;
        const point = pointFromEvent(event);
        if (point) strokeTo(point, isFirst);
        checkThreshold(false);
      }}
      onCanvasPointerUp={(event) => {
        event.stopPropagation();
        if (drawingRef.current) {
          drawingRef.current = false;
          checkThreshold(true);
        }
        lastPointRef.current = null;
      }}
      onCanvasPointerCancel={() => {
        drawingRef.current = false;
        lastPointRef.current = null;
      }}
    >
      {props.children}
    </ScratchRevealView>
  );
}
