import { useEffect, useRef } from "react";

export interface HeatwaveProps {
  colors?: readonly string[];
  opacity?: number;
  speed?: number;
  /** 0.4–1.2: амплитуда волн от громкости дня (например msgCount/500). */
  intensity?: number;
  /** 0–1: горизонт теплового свечения = позиция дня в году. */
  focusX?: number;
  className?: string;
}

export function Heatwave({
  colors = ["#3B2942", "#B9B4FF", "#FFC7A0", "#F7A6C1", "#FFD48A"],
  opacity = 0.85,
  speed = 1,
  intensity = 1,
  focusX = 0.72,
  className,
}: HeatwaveProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({ colors, opacity, speed, intensity, focusX });
  settingsRef.current = { colors, opacity, speed, intensity, focusX };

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

    const resize = () => {
      ratio = Math.min(window.devicePixelRatio || 1, 1.4);
      width = Math.max(1, wrap.clientWidth);
      height = Math.max(1, wrap.clientHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    const draw = () => {
      const s = settingsRef.current;
      const palette = s.colors.length >= 2 ? s.colors : ["#3B2942", "#FFC7A0"];
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = s.opacity;
      const base = ctx.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, palette[0] ?? "#3B2942");
      base.addColorStop(1, palette[palette.length - 1] ?? "#FFC7A0");
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = "screen";
      const layers = 5;
      const gain = 0.55 + 0.65 * Math.max(0.3, Math.min(1.3, s.intensity));
      for (let layer = 0; layer < layers; layer += 1) {
        const color = palette[(layer + 1) % palette.length] ?? "#FFC7A0";
        const amp = height * (0.06 + layer * 0.018) * gain;
        const yBase = height * (0.24 + layer * 0.115);
        const freq = 0.006 + layer * 0.0013;
        const phase = time * (0.18 + layer * 0.07) * s.speed + layer * 1.4;
        const grad = ctx.createLinearGradient(
          0,
          yBase - amp * 2,
          0,
          yBase + amp * 3,
        );
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(0.45, color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.globalAlpha = (0.12 + (layer % 2) * 0.08) * s.opacity;
        ctx.beginPath();
        ctx.moveTo(0, height);
        const steps = 44;
        for (let i = 0; i <= steps; i += 1) {
          const x = (i / steps) * width;
          const y =
            yBase +
            Math.sin(x * freq * Math.PI * 2 + phase) * amp +
            Math.sin(x * freq * 2.7 - phase * 0.7) * amp * 0.38;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fill();
      }
      // Soft thermal bloom near the top.
      const bloom = ctx.createRadialGradient(
        width * Math.max(0.1, Math.min(0.9, s.focusX)),
        height * 0.12,
        0,
        width * Math.max(0.1, Math.min(0.9, s.focusX)),
        height * 0.12,
        width * 0.8,
      );
      bloom.addColorStop(0, "rgba(255,212,138,0.32)");
      bloom.addColorStop(0.45, "rgba(247,166,193,0.15)");
      bloom.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = s.opacity;
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      const scrim = ctx.createLinearGradient(0, height * 0.28, 0, height);
      scrim.addColorStop(0, "rgba(18,13,22,0)");
      scrim.addColorStop(0.58, "rgba(18,13,22,0.35)");
      scrim.addColorStop(1, "rgba(18,13,22,0.74)");
      ctx.fillStyle = scrim;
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
      className={`heatwave ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
