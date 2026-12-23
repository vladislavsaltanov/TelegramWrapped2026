import { useEffect, useRef } from "react";

export interface LightTunnelProps {
  colors?: readonly string[];
  cableCount?: number;
  speed?: number;
  opacity?: number;
  className?: string;
}

export function LightTunnel({
  colors = ["#9D8CFF", "#7CC8F2", "#8FE3C8"],
  cableCount = 46,
  speed = 0.14,
  opacity = 0.9,
  className,
}: LightTunnelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef({ colors, cableCount, speed, opacity });
  settingsRef.current = { colors, cableCount, speed, opacity };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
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
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const fibers = Array.from({ length: Math.max(8, cableCount) }, (_, i) => ({
      angle:
        (i / Math.max(8, cableCount)) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.06,
      phase: Math.random() * Math.PI * 2,
      speed: 0.6 + Math.random() * 0.9,
      color: colors[i % colors.length] ?? "#9D8CFF",
      pulse: Math.random(),
      pulseSpeed: 0.1 + Math.random() * 0.14,
    }));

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
      const cx = width / 2 + pointer.x * width * 0.04;
      const cy = height / 2 + pointer.y * height * 0.04;
      const maxR = Math.hypot(width, height) * 0.62;
      ctx.globalCompositeOperation = "lighter";
      for (const fiber of fibers) {
        const wobble =
          Math.sin(time * 0.35 * fiber.speed + fiber.phase) * 0.09 +
          Math.sin(time * 0.17 + fiber.phase * 2.1) * 0.05;
        const a = fiber.angle + wobble + time * 0.025;
        const nearX = cx + Math.cos(a) * 14;
        const nearY = cy + Math.sin(a) * 20;
        const farX =
          cx + Math.cos(a + 0.25 * Math.sin(time * 0.2 + fiber.phase)) * maxR;
        const farY = cy + Math.sin(a) * maxR;
        const grad = ctx.createLinearGradient(nearX, nearY, farX, farY);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(0.18, `${fiber.color}30`);
        grad.addColorStop(0.62, `${fiber.color}7a`);
        grad.addColorStop(1, `${fiber.color}0c`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(nearX, nearY);
        ctx.quadraticCurveTo(
          cx + Math.cos(a + 0.35) * maxR * 0.42,
          cy + Math.sin(a + 0.2) * maxR * 0.42,
          farX,
          farY,
        );
        ctx.stroke();

        fiber.pulse =
          (fiber.pulse + fiber.pulseSpeed * 0.016 + s.speed * 0.004) % 1;
        const t = fiber.pulse;
        const px =
          (1 - t) * (1 - t) * nearX +
          2 * (1 - t) * t * (cx + Math.cos(a + 0.35) * maxR * 0.42) +
          t * t * farX;
        const py =
          (1 - t) * (1 - t) * nearY +
          2 * (1 - t) * t * (cy + Math.sin(a + 0.2) * maxR * 0.42) +
          t * t * farY;
        const size = 1.5 + t * 4.5;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, size * 5);
        glow.addColorStop(0, fiber.color);
        glow.addColorStop(0.25, `${fiber.color}99`);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.globalAlpha = (0.35 + t * 0.55) * s.opacity;
        ctx.beginPath();
        ctx.arc(px, py, size * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      const vignette = ctx.createRadialGradient(
        cx,
        cy,
        0,
        cx,
        cy,
        Math.max(width, height) * 0.72,
      );
      vignette.addColorStop(0, "rgba(21,26,54,0.0)");
      vignette.addColorStop(0.55, "rgba(11,13,31,0.18)");
      vignette.addColorStop(1, "rgba(11,13,31,0.86)");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      time += dt * Math.max(0, settingsRef.current.speed) * 6;
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 4);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 4);
      draw();
      if (!reduce && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      pointer.tx =
        ((event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
      pointer.ty =
        ((event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;
      if (reduce) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
        draw();
      } else wake();
    };
    const onVisibility = () => {
      if (!document.hidden && !reduce) wake();
    };
    const observer = new ResizeObserver(() => {
      resize();
      draw();
      if (!reduce) wake();
    });
    observer.observe(wrap);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    resize();
    draw();
    if (!reduce) wake();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [cableCount, colors]);

  return (
    <div
      ref={wrapRef}
      className={`light-tunnel ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="light-tunnel-canvas" />
    </div>
  );
}
