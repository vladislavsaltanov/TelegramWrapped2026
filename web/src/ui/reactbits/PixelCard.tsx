import { type ReactNode, useEffect, useRef } from "react";

export interface PixelCardProps {
  colors?: readonly string[];
  gap?: number;
  speed?: number;
  pixelSize?: number;
  opacity?: number;
  className?: string;
  children?: ReactNode;
}

interface Pixel {
  x: number;
  y: number;
  phase: number;
  rate: number;
  size: number;
  color: string;
  threshold: number;
}

export function PixelCard({
  colors = ["#9D8CFF", "#7CC8F2", "#E7A1C4"],
  gap = 9,
  speed = 1,
  pixelSize = 2.2,
  opacity = 0.75,
  className,
  children,
}: PixelCardProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({ colors, gap, speed, pixelSize, opacity });
  settingsRef.current = { colors, gap, speed, pixelSize, opacity };

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let width = 1;
    let height = 1;
    let ratio = 1;
    let pixels: Pixel[] = [];
    let raf = 0;
    let time = 0;
    let last = 0;
    const pointer = { x: -9999, y: -9999 };

    const build = () => {
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, wrap.clientWidth);
      height = Math.max(1, wrap.clientHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const s = settingsRef.current;
      const step = Math.max(4, s.gap);
      const next: Pixel[] = [];
      for (let y = step / 2; y < height; y += step) {
        for (let x = step / 2; x < width; x += step) {
          const edge = Math.min(x, width - x, y, height - y);
          const edgeFactor =
            1 - Math.min(1, edge / Math.min(width, height) / 0.34);
          const threshold = 0.35 + edgeFactor * 0.45;
          if (Math.random() > 0.55 + edgeFactor * 0.35) continue;
          next.push({
            x,
            y,
            phase: Math.random() * Math.PI * 2,
            rate: 0.5 + Math.random() * 1.8,
            size: s.pixelSize * (0.55 + Math.random() * 0.9),
            color:
              s.colors[Math.floor(Math.random() * s.colors.length)] ??
              "#9D8CFF",
            threshold,
          });
        }
      }
      pixels = next;
    };

    const draw = () => {
      const s = settingsRef.current;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (const p of pixels) {
        const wave = 0.5 + 0.5 * Math.sin(p.phase + time * p.rate * s.speed);
        const dist = Math.hypot(p.x - pointer.x, p.y - pointer.y);
        const near = Math.max(0, 1 - dist / 120);
        const alpha = Math.min(
          1,
          (0.08 + wave * 0.35 + near * 0.55) * s.opacity,
        );
        if (alpha <= 0.02) continue;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        const size = p.size * (0.85 + wave * 0.5 + near * 0.9);
        ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      time += dt;
      draw();
      if (!reduce && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (!reduce && !raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    const onMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      if (reduce) draw();
      else wake();
    };
    const onLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };
    const observer = new ResizeObserver(() => {
      build();
      draw();
      wake();
    });
    observer.observe(wrap);
    wrap.addEventListener("pointermove", onMove, { passive: true });
    wrap.addEventListener("pointerleave", onLeave);
    const onVisibility = () => {
      if (!document.hidden) wake();
    };
    document.addEventListener("visibilitychange", onVisibility);
    build();
    draw();
    wake();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div ref={wrapRef} className={`pixel-card ${className ?? ""}`.trim()}>
      <canvas ref={canvasRef} className="pixel-card__canvas" />
      <div className="pixel-card__content">{children}</div>
    </div>
  );
}
