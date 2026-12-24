import { useEffect, useRef } from "react";

export interface NeonGlyphsProps {
  colors?: readonly string[];
  characters?: string;
  cellSize?: number;
  depth?: number;
  opacity?: number;
  /** Фиксированный seed: одинаковый мозаичный узор при каждом рендере. */
  seed?: number;
  className?: string;
}

const DEFAULT_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+=<>?!АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ";

export function NeonGlyphs({
  colors = ["#B9B4FF", "#A9E4F0", "#BDEFC7", "#F7A6C1"],
  characters = DEFAULT_CHARS,
  cellSize = 22,
  depth = 5,
  opacity = 0.55,
  seed,
  className,
}: NeonGlyphsProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({
    colors,
    characters,
    cellSize,
    depth,
    opacity,
    seed,
  });
  settingsRef.current = {
    colors,
    characters,
    cellSize,
    depth,
    opacity,
    seed,
  };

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
    let raf = 0;
    let time = 0;
    let last = 0;
    let seeds: Float32Array = new Float32Array(0);
    let cols = 0;
    let rows = 0;

    const resize = () => {
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, wrap.clientWidth);
      height = Math.max(1, wrap.clientHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const s = settingsRef.current;
      cols = Math.ceil(width / (s.cellSize * 1.5)) + 2;
      rows = Math.ceil(height / s.cellSize) + 2;
      seeds = new Float32Array(cols * rows);
      if (s.seed === undefined) {
        for (let i = 0; i < seeds.length; i += 1) seeds[i] = Math.random();
      } else {
        // mulberry32: детерминированный, с нормальным распределением.
        let state = s.seed >>> 0 || 1;
        for (let i = 0; i < seeds.length; i += 1) {
          state = (state + 0x6d2b79f5) >>> 0;
          let t = state;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          seeds[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        }
      }
    };

    const draw = () => {
      const s = settingsRef.current;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const chars = Array.from(s.characters);
      const cell = s.cellSize;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 ${Math.round(cell * 0.82)}px "Unbounded", system-ui, sans-serif`;
      for (let layer = 0; layer < s.depth; layer += 1) {
        const z = (layer + 1) / s.depth;
        const layerAlpha = (0.2 + (1 - z) * 0.7) * s.opacity;
        const sway = Math.sin(time * 0.22 + layer * 0.7) * 8 * z;
        const driftX = ((time * (6 + layer * 5)) % (cell * 1.5)) - cell * 1.5;
        ctx.globalAlpha = layerAlpha;
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            const idx = (row * cols + col + layer * 13) % seeds.length;
            const seed = seeds[idx] ?? 0.5;
            if (seed < 0.72) continue;
            const flicker =
              0.55 + 0.45 * Math.sin(time * (1.2 + seed * 2) + seed * 31 + row);
            const scramble = Math.floor(
              (time * 0.8 + seed * 10) % chars.length,
            );
            const char = chars[scramble] ?? "?";
            const x =
              col * cell * 1.5 + driftX + sway * (seed - 0.5) + layer * 6;
            const y =
              row * cell + Math.sin(time * 0.25 + col * 0.4 + layer) * 4;
            const color =
              s.colors[(col + row + layer) % s.colors.length] ?? "#B9B4FF";
            ctx.fillStyle = color;
            ctx.shadowColor = color;
            ctx.shadowBlur = 10 * flicker * (0.6 + z * 0.5);
            ctx.globalAlpha = layerAlpha * flicker;
            ctx.fillText(char, x, y);
          }
        }
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      const fade = ctx.createLinearGradient(0, 0, 0, height);
      fade.addColorStop(0, "rgba(18,13,22,0.68)");
      fade.addColorStop(0.45, "rgba(18,13,22,0.2)");
      fade.addColorStop(1, "rgba(18,13,22,0.82)");
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, width, height);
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
    const observer = new ResizeObserver(() => {
      resize();
      draw();
      wake();
    });
    observer.observe(wrap);
    const onVisibility = () => {
      if (!document.hidden) wake();
    };
    document.addEventListener("visibilitychange", onVisibility);
    resize();
    draw();
    wake();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      className={`neon-glyphs ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
