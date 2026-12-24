import { useEffect, useRef } from "react";

export interface LineSpiralProps {
  colors?: readonly string[];
  opacity?: number;
  speed?: number;
  lines?: number;
  className?: string;
}

export function LineSpiral({
  colors = ["#B9B4FF", "#A9E4F0", "#F7A6C1"],
  opacity = 0.75,
  speed = 1,
  lines = 34,
  className,
}: LineSpiralProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({ colors, opacity, speed, lines });
  settingsRef.current = { colors, opacity, speed, lines };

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
    let pointerX = 0;
    let pointerY = 0;

    const resize = () => {
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, wrap.clientWidth);
      height = Math.max(1, wrap.clientHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    const draw = () => {
      const s = settingsRef.current;
      const colorList = s.colors.length > 0 ? s.colors : ["#B9B4FF"];
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const cx = width * (0.5 + pointerX * 0.06);
      const cy = height * (0.48 + pointerY * 0.05);
      const maxR = Math.hypot(width, height) * 0.68;
      const count = Math.max(8, s.lines);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (let i = 0; i < count; i += 1) {
        const t = i / count;
        const color = colorList[i % colorList.length] ?? "#B9B4FF";
        const twist = 1.5 + t * 3.4 + Math.sin(time * 0.22 + t * 5) * 0.22;
        const phase = time * (0.35 + t * 0.5) * s.speed + i * 0.55;
        ctx.strokeStyle = color;
        ctx.globalAlpha = (0.08 + (1 - t) * 0.26) * s.opacity;
        ctx.lineWidth = i % 5 === 0 ? 1.6 : 0.9;
        ctx.beginPath();
        const steps = 90;
        for (let step = 0; step <= steps; step += 1) {
          const u = step / steps;
          const r = 8 + u ** 1.55 * maxR;
          const angle =
            phase + u * twist * Math.PI * 2 + Math.sin(time * 0.18 + i) * 0.12;
          const x = cx + Math.cos(angle) * r * 0.78;
          const y = cy + Math.sin(angle) * r;
          if (step === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        // Bright pulse bead travelling along the spiral.
        const bead = (time * (0.09 + t * 0.05) * s.speed + i * 0.13) % 1;
        const br = 8 + bead ** 1.55 * maxR;
        const ba = phase + bead * twist * Math.PI * 2;
        const bx = cx + Math.cos(ba) * br * 0.78;
        const by = cy + Math.sin(ba) * br;
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, 12);
        g.addColorStop(0, color);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = 0.55 * s.opacity;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, 12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      const vignette = ctx.createRadialGradient(
        width / 2,
        height / 2,
        0,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72,
      );
      vignette.addColorStop(0, "rgba(18,13,22,0)");
      vignette.addColorStop(0.62, "rgba(18,13,22,0.14)");
      vignette.addColorStop(1, "rgba(18,13,22,0.72)");
      ctx.fillStyle = vignette;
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
    const onMove = (event: PointerEvent) => {
      pointerX = (event.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      pointerY = (event.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
      if (reduce) draw();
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
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    resize();
    draw();
    wake();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      className={`line-spiral ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
