import { useEffect, useRef } from "react";

export interface GradientASCIIProps {
  colors?: readonly string[];
  opacity?: number;
  speed?: number;
  fontSize?: number;
  /** Поток глифов из данных чата (слова, значения); пусто — служебные символы. */
  characters?: string;
  className?: string;
}

const GLYPHS = "·+×✦∙•~01/\\<>=";

export function GradientASCII({
  colors = ["#B9B4FF", "#FFC7A0", "#A9E4F0", "#F7A6C1"],
  opacity = 0.7,
  speed = 1,
  fontSize = 20,
  characters = "",
  className,
}: GradientASCIIProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({ colors, opacity, speed, fontSize, characters });
  settingsRef.current = { colors, opacity, speed, fontSize, characters };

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
    let seed = 1337;
    const cells: Array<{
      x: number;
      y: number;
      phase: number;
      rate: number;
      color: number;
      glyph: number;
    }> = [];

    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const build = () => {
      const s = settingsRef.current;
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, wrap.clientWidth);
      height = Math.max(1, wrap.clientHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      cells.length = 0;
      const step = Math.max(14, s.fontSize * 1.55);
      const glyphList = s.characters.trim() !== "" ? s.characters : GLYPHS;
      seed = 1337;
      for (let y = step * 0.6; y < height + step; y += step) {
        for (let x = step * 0.5; x < width + step; x += step) {
          if (rand() < 0.52) continue;
          cells.push({
            x,
            y,
            phase: rand() * Math.PI * 2,
            rate: 0.5 + rand() * 1.6,
            color: Math.floor(rand() * 4),
            glyph: Math.floor(rand() * Math.max(1, glyphList.length)),
          });
        }
      }
    };

    const draw = () => {
      const s = settingsRef.current;
      const glyphList = Array.from(
        s.characters.trim() !== "" ? s.characters : GLYPHS,
      );
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const fontPx = Math.max(10, Math.round(s.fontSize));
      ctx.font = `600 ${fontPx}px "Onest", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const colorList = s.colors.length > 0 ? s.colors : ["#FFC7A0"];
      for (const cell of cells) {
        const wave =
          0.5 + 0.5 * Math.sin(cell.phase + time * cell.rate * s.speed);
        const flow =
          0.55 +
          0.45 *
            Math.sin(
              (cell.y / height) * 6.2 +
                time * 0.35 -
                (cell.x / Math.max(width, 1)) * 2.2,
            );
        const alpha = (0.05 + wave * flow * 0.4) * s.opacity;
        if (alpha < 0.015) continue;
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillStyle = colorList[cell.color % colorList.length] ?? "#FFC7A0";
        const glyph =
          glyphList[
            (cell.glyph + Math.floor(time * 0.25 + cell.phase)) %
              glyphList.length
          ] ?? "·";
        ctx.fillText(
          glyph,
          cell.x,
          cell.y + Math.sin(time * 0.6 + cell.phase) * 4,
        );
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
    const observer = new ResizeObserver(() => {
      build();
      draw();
      wake();
    });
    observer.observe(wrap);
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
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      className={`gradient-ascii ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
