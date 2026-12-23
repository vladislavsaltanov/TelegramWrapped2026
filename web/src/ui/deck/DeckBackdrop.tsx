import { useEffect, useRef } from "react";

const GRADIENT =
  "radial-gradient(120% 90% at 12% 4%, rgba(157, 140, 255, 0.22), transparent 56%), radial-gradient(100% 80% at 88% 92%, rgba(124, 200, 242, 0.18), transparent 58%), radial-gradient(80% 60% at 50% 50%, rgba(143, 227, 200, 0.07), transparent 65%), linear-gradient(160deg, #151A36 0%, #0B0D1F 55%, #0B0D1F 100%)";

export function DeckBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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
    const stars = Array.from({ length: 42 }, (_, i) => ({
      x: ((i * 73.31) % 100) / 100,
      y: ((i * 39.77) % 100) / 100,
      r: 0.6 + ((i * 13) % 7) * 0.18,
      phase: i * 1.37,
    }));

    const resize = () => {
      ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, canvas.clientWidth || window.innerWidth);
      height = Math.max(1, canvas.clientHeight || window.innerHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
    };

    const draw = () => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const minSide = Math.min(width, height);

      // Twinkling star dust.
      for (const star of stars) {
        const alpha =
          0.16 + 0.24 * (0.5 + 0.5 * Math.sin(time * 0.7 + star.phase));
        ctx.fillStyle = `rgba(242, 240, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(star.x * width, star.y * height, star.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Flowing contour bands.
      ctx.globalCompositeOperation = "lighter";
      const bands = 22;
      for (let i = 0; i < bands; i += 1) {
        const t = i / bands;
        const yBase = height * (0.2 + t * 0.78);
        const amp = (18 + 42 * Math.sin(t * Math.PI)) * (height / 900 + 0.55);
        const color =
          i % 3 === 0
            ? "157, 140, 255"
            : i % 3 === 1
              ? "124, 200, 242"
              : "231, 161, 196";
        const alpha = 0.05 + 0.07 * (1 - Math.abs(t - 0.5) * 1.4);
        ctx.strokeStyle = `rgba(${color}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = i % 5 === 0 ? 1.4 : 1;
        ctx.beginPath();
        const step = Math.max(16, width / 48);
        for (let x = -step; x <= width + step; x += step) {
          const nx = x / width;
          const wave =
            Math.sin(nx * 4.2 + time * 0.22 + i * 0.34) * amp +
            Math.sin(nx * 9.1 - time * 0.16 + i * 0.12) * amp * 0.35;
          const y = yBase + wave;
          if (x === -step) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";

      // Soft vignette so the central slide pops.
      const vignette = ctx.createRadialGradient(
        width / 2,
        height / 2,
        minSide * 0.16,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72,
      );
      vignette.addColorStop(0, "rgba(11, 13, 31, 0)");
      vignette.addColorStop(0.62, "rgba(11, 13, 31, 0.22)");
      vignette.addColorStop(1, "rgba(7, 8, 22, 0.78)");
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
      } else if (reduce) draw();
    };
    const observer = new ResizeObserver(() => {
      resize();
      draw();
      wake();
    });
    observer.observe(canvas);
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
    <canvas
      ref={canvasRef}
      class="background-canvas"
      style={{ background: GRADIENT }}
    />
  );
}
