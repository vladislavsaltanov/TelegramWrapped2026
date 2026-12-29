import type { ComponentChildren, Ref } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { texts } from "../texts.ts";

export interface ScratchRevealViewProps {
  revealKey: string;
  label?: string;
  revealed: boolean;
  onReveal: (revealKey: string) => void;
  children: ComponentChildren;
  canvasRef?: Ref<HTMLCanvasElement>;
  onCanvasPointerDown?: (event: PointerEvent) => void;
  onCanvasPointerMove?: (event: PointerEvent) => void;
  onCanvasPointerUp?: (event: PointerEvent) => void;
  onCanvasPointerCancel?: (event: PointerEvent) => void;
}

/** Pure presentational part of ScratchReveal (unit-testable without DOM/canvas). */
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
        {label ? <span class="scratch-label">{label}: </span> : null}
        {children}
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
      <div class="scratch-stage">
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
      <button
        type="button"
        class="scratch-open-btn"
        data-nav-ignore="true"
        aria-label={texts.slides.scratchOpenAria}
        onClick={() => onReveal(revealKey)}
      >
        {texts.slides.scratchOpen}
      </button>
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
    // Sample every 4th pixel (alpha channel every 16 bytes).
    for (let i = 3; i < data.length; i += 16) {
      total += 1;
      if ((data[i] ?? 0) < 40) transparent += 1;
    }
    return total > 0 ? transparent / total : 0;
  } catch {
    return 0;
  }
}

export function ScratchReveal(props: ScratchRevealProps) {
  const { revealKey, revealed, onReveal } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastCheckRef = useRef(0);
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;
  const [reduced] = useState(prefersReducedMotion);

  // Reduced motion: open immediately without animation.
  useEffect(() => {
    if (reduced && !revealed) onRevealRef.current(revealKey);
  }, [reduced, revealed, revealKey]);

  // Autoplay: epic/fair auto-reveal without pausing music or slide timer.
  useEffect(() => {
    if (revealed || reduced || !props.autoReveal) return;
    const delay = props.autoRevealMs ?? 4_000;
    const timer = setTimeout(() => onRevealRef.current(revealKey), delay);
    return () => clearTimeout(timer);
  }, [revealed, reduced, props.autoReveal, props.autoRevealMs, revealKey]);

  // Paint cover onto canvas and keep it sized to its container.
  useEffect(() => {
    if (revealed || reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const paintCover = () => {
      const parent = canvas.parentElement;
      const rect = (parent ?? canvas).getBoundingClientRect();
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const width = Math.max(1, Math.round((rect.width || 320) * dpr));
      const height = Math.max(1, Math.round((rect.height || 90) * dpr));
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.globalCompositeOperation = "source-over";
      // Gift wrap: flat violet field + periwinkle diagonal stripes + sparkles.
      ctx.fillStyle = "#A33420";
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      const stripe = Math.max(10, Math.round(18 * dpr));
      ctx.fillStyle = "#F2B84B";
      for (let x = -height; x < width + height; x += stripe * 3) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + stripe, 0);
        ctx.lineTo(x + stripe + height, height);
        ctx.lineTo(x + height, height);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = "rgba(36, 21, 5, 0.18)";
      ctx.fillRect(0, 0, width, height);

      // Four-point sparkles.
      const star = (x: number, y: number, r: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.quadraticCurveTo(x, y, x, y + r);
        ctx.quadraticCurveTo(x, y, x - r, y);
        ctx.quadraticCurveTo(x, y, x, y - r);
        ctx.closePath();
        ctx.fill();
      };
      star(width * 0.12, height * 0.2, 7 * dpr, "#F7EFE1");
      star(width * 0.88, height * 0.72, 6 * dpr, "#FFA98C");
      star(width * 0.78, height * 0.16, 4 * dpr, "#F2B84B");

      // Crisp cream label chip with dark text.
      ctx.font = `700 ${Math.round(14 * dpr)}px Rubik, Onest, sans-serif`;
      const labelText = texts.slides.scratchLabel;
      const textWidth = ctx.measureText(labelText).width;
      const padX = 16 * dpr;
      const pillW = Math.min(width - 16 * dpr, textWidth + padX * 2);
      const pillH = Math.min(height - 14 * dpr, 34 * dpr);
      const px = (width - pillW) / 2;
      const py = (height - pillH) / 2;
      ctx.fillStyle = "rgba(247, 239, 225, 0.94)";
      ctx.fillRect(px, py, pillW, pillH);
      ctx.strokeStyle = "rgba(36, 21, 5, 0.32)";
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeRect(px, py, pillW, pillH);
      ctx.fillStyle = "#241505";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, width / 2, height / 2 + 0.5 * dpr);
    };

    paintCover();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => paintCover());
      if (canvas.parentElement) observer.observe(canvas.parentElement);
      return () => observer.disconnect();
    }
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
    ctx.lineWidth = Math.max(28, canvas.width * 0.08);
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
    if (clearedFraction(canvas) >= 0.4) {
      drawingRef.current = false;
      onRevealRef.current(revealKey);
    }
  };

  return (
    <ScratchRevealView
      revealKey={revealKey}
      {...(props.label !== undefined ? { label: props.label } : {})}
      revealed={revealed || reduced}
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
        if (!drawingRef.current) return;
        event.stopPropagation();
        const point = pointFromEvent(event);
        if (point) strokeTo(point, false);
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
