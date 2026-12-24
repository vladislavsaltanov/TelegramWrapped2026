import { useEffect, useRef } from "react";

export interface CurvedLoopProps {
  marqueeText: string;
  curveAmount?: number;
  speed?: number;
  color?: string;
  fontSize?: number;
  className?: string;
}

export function CurvedLoop({
  marqueeText,
  curveAmount = 28,
  speed = 1,
  color = "#FFF4E2",
  fontSize = 28,
  className,
}: CurvedLoopProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({
    marqueeText,
    curveAmount,
    speed,
    color,
    fontSize,
  });
  settingsRef.current = { marqueeText, curveAmount, speed, color, fontSize };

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
    let offset = 0;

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
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const text = `${s.marqueeText}   `;
      if (text.trim() === "") return;
      const font = 700;
      ctx.font = `${font} ${Math.round(s.fontSize)}px "Unbounded", system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.fillStyle = s.color;
      const fullWidth = Math.max(1, ctx.measureText(text).width);
      const amplitude = Math.max(0, Math.min(height * 0.32, s.curveAmount));
      const centerY = height / 2;
      const startX = -((offset % fullWidth) + fullWidth) % fullWidth;
      let cursorX = startX;
      while (cursorX < width + fullWidth) {
        const chars = Array.from(text);
        for (const char of chars) {
          const charWidth = ctx.measureText(char).width;
          const px = cursorX + charWidth / 2;
          const phase = (px / Math.max(width, 1)) * Math.PI * 2 + time * 0.7;
          const py = centerY + Math.sin(phase) * amplitude;
          const slope =
            (Math.cos(phase) * amplitude * (Math.PI * 2)) / Math.max(width, 1);
          const angle = Math.atan(slope);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(angle);
          ctx.fillText(char, 0, 0);
          ctx.restore();
          cursorX += charWidth;
        }
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      time += dt;
      offset += dt * 76 * Math.max(0, settingsRef.current.speed);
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
      className={`curved-loop ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
