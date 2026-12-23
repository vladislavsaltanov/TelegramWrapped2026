import { useEffect, useRef, useState } from "react";

export interface TextPressureProps {
  text: string;
  fontFamily?: string;
  fontUrl?: string;
  minFontSize?: number;
  maxFontSize?: number;
  radius?: number;
  smoothing?: number;
  idle?: "none" | "wave" | "pulse";
  idleSpeed?: number;
  textColor?: string;
  pressureColor?: string;
  className?: string;
}

interface SpanInfo {
  element: HTMLSpanElement;
  x: number;
  y: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function TextPressure({
  text,
  fontFamily = "Roboto Flex",
  fontUrl = "/fonts/fonts.css",
  minFontSize = 30,
  maxFontSize,
  radius = 0.55,
  smoothing = 0.45,
  idle = "wave",
  idleSpeed = 1,
  textColor = "#F2F0FF",
  pressureColor = "#7CC8F2",
  className,
}: TextPressureProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const spanRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [fontSize, setFontSize] = useState(minFontSize);
  const chars = Array.from(text);

  useEffect(() => {
    if (!fontUrl) return;
    if (document.querySelector('link[data-text-pressure-font="true"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = fontUrl;
    link.dataset.textPressureFont = "true";
    document.head.appendChild(link);
  }, [fontUrl]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const resize = () => {
      const width = container.clientWidth;
      const raw = width / Math.max(chars.length * 0.58, 1);
      setFontSize(Math.max(minFontSize, Math.min(maxFontSize ?? 220, raw)));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [chars.length, minFontSize, maxFontSize]);

  useEffect(() => {
    const title = titleRef.current;
    if (!title) return;
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const pointer = { x: -9999, y: -9999, seen: false };
    const smooth = { x: -9999, y: -9999 };
    let raf = 0;
    let last = 0;
    let clock = 0;
    let spans: SpanInfo[] = [];

    const measure = () => {
      spans = spanRefs.current
        .filter((el): el is HTMLSpanElement => el !== null)
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            element,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
        });
    };

    const apply = () => {
      if (!spans.length) measure();
      const titleRect = title.getBoundingClientRect();
      const maxDist = Math.max(titleRect.width * radius, 1);
      const spread = Math.max(chars.length, 1);
      for (let index = 0; index < spans.length; index += 1) {
        const span = spans[index];
        if (!span) continue;
        let pressure = pointer.seen
          ? clamp01(
              1 - Math.hypot(smooth.x - span.x, smooth.y - span.y) / maxDist,
            )
          : 0;
        if (!reduce && idle !== "none") {
          const crest =
            0.5 +
            0.5 *
              Math.sin(
                Math.PI * 2 * (index / spread - (clock * idleSpeed) / 3.4),
              );
          const idlePressure =
            idle === "pulse" ? crest * crest * 0.42 : crest * crest;
          pressure = Math.max(pressure, idlePressure);
        }
        const wght = Math.round(260 + 700 * pressure);
        const wdth = Math.round(74 + 78 * pressure);
        span.element.style.fontVariationSettings = `'wght' ${wght}, 'wdth' ${wdth}`;
        if (pressureColor) {
          const tint = Math.round(Math.min(1, pressure * pressure) * 100);
          span.element.style.color = `color-mix(in oklab, ${pressureColor} ${tint}%, ${textColor})`;
        }
        span.element.style.transform = `translateY(${(-2.4 * pressure).toFixed(2)}px)`;
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      clock += dt;
      const factor =
        1 - Math.exp(-dt * (smoothing > 0.01 ? 1 / (smoothing * 0.6) : 40));
      smooth.x += (pointer.x - smooth.x) * factor;
      smooth.y += (pointer.y - smooth.y) * factor;
      apply();
      const converging =
        Math.abs(pointer.x - smooth.x) > 0.5 ||
        Math.abs(pointer.y - smooth.y) > 0.5;
      if (!reduce && (idle !== "none" || converging)) {
        raf = requestAnimationFrame(frame);
      }
    };

    const wake = () => {
      if (!reduce && !raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      } else if (reduce) {
        apply();
      }
    };
    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.seen = true;
      if (reduce) {
        smooth.x = pointer.x;
        smooth.y = pointer.y;
        apply();
      } else wake();
    };
    const onLeave = () => {
      pointer.seen = false;
      wake();
    };
    const resize = () => {
      measure();
      smooth.x = pointer.x;
      smooth.y = pointer.y;
      apply();
      wake();
    };

    measure();
    apply();
    wake();
    const observer = new ResizeObserver(resize);
    observer.observe(title);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [
    idle,
    idleSpeed,
    radius,
    smoothing,
    pressureColor,
    textColor,
    fontSize,
    chars.length,
  ]);

  return (
    <div
      ref={containerRef}
      className={`text-pressure ${className ?? ""}`.trim()}
      style={{ fontFamily }}
      aria-hidden="true"
    >
      <div
        ref={titleRef}
        className="text-pressure-title"
        style={{ fontSize: `${fontSize}px` }}
      >
        {chars.map((char, index) => (
          <span
            key={`${char}-${index}`}
            ref={(el) => {
              spanRefs.current[index] = el;
            }}
            style={{ color: textColor }}
          >
            {char === " " ? "\u00A0" : char}
          </span>
        ))}
      </div>
    </div>
  );
}
