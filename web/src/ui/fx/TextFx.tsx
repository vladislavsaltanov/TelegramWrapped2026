import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LazyBit } from "./LazyBit.tsx";
import { useReducedMotion } from "./useReducedMotion.ts";

const loadCurvedLoop = () => import("../reactbits/CurvedLoop/CurvedLoop.tsx");
const loadShinyText = () => import("../reactbits/ShinyText/ShinyText.tsx");

export interface CountUpProps {
  value: number;
  durationMs?: number;
  format?: (n: number) => string;
  class?: string;
}

const defaultFormat = (n: number) => Math.round(n).toLocaleString("ru-RU");

/** Exponential ease-out tabular counter (pure-Node-safe for VNode unit tests). */
export function CountUp({
  value,
  durationMs = 780,
  format = defaultFormat,
  class: cls,
}: CountUpProps) {
  if (typeof window === "undefined") {
    return (
      <span class={cls ? `tabular-nums ${cls}` : "tabular-nums"}>
        {format(value)}
      </span>
    );
  }
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(reduced ? value : 0);

  useEffect(() => {
    if (reduced || !Number.isFinite(value)) {
      setDisplay(value);
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / Math.max(1, durationMs));
      const eased = t === 1 ? 1 : 1 - 2 ** (-10 * t);
      setDisplay(value * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs, reduced]);

  return (
    <span class={cls ? `tabular-nums ${cls}` : "tabular-nums"}>
      {format(display)}
    </span>
  );
}

export interface ShinyTextProps {
  children: ComponentChildren;
  class?: string;
}

/** Official React Bits ShinyText (lazy-loaded with crisp CSS fallback). */
export function ShinyText({ children, class: cls }: ShinyTextProps) {
  const fallback = (
    <span class={cls ? `shiny-text ${cls}` : "shiny-text"}>{children}</span>
  );
  return (
    <LazyBit
      loader={loadShinyText}
      fallback={fallback}
      props={{
        color: "#d4cdc0",
        shineColor: "#f3a664",
        speed: 3.4,
        shineWidth: 28,
        className: cls ?? "",
        children,
      }}
    />
  );
}

export interface NeonTextProps {
  children: ComponentChildren;
  class?: string;
}

/** Analog thermal print halation (same-hue warm bloom like Spotify Wrapped 2026 numerals). */
export function NeonText({ children, class: cls }: NeonTextProps) {
  return (
    <span class={cls ? `neon-halation ${cls}` : "neon-halation"}>
      {children}
    </span>
  );
}

export interface CurvedLoopProps {
  text: string;
  class?: string;
}

/** Official React Bits interactive draggable CurvedLoop (lazy-loaded). */
export function CurvedLoop({ text, class: cls }: CurvedLoopProps) {
  return (
    <div
      class={cls ? `curved-loop-host ${cls}` : "curved-loop-host"}
      aria-hidden="true"
    >
      <LazyBit
        loader={loadCurvedLoop}
        props={{
          marqueeText: text,
          speed: 1.15,
          curveAmount: 140,
          shape: "wave",
          interactive: true,
          pauseOnHover: true,
          edgeFade: 0.16,
          color: "rgba(246, 242, 235, 0.56)",
          separator: "✦",
          separatorColor: "#e57b76",
          fontSize: 18,
          fontWeight: 700,
          letterSpacing: 3,
        }}
      />
    </div>
  );
}

export interface TextLoopProps {
  items: readonly string[];
  intervalMs?: number;
  class?: string;
}

/** Smooth vertical phrase cycler for queue/loading states. */
export function TextLoop({
  items,
  intervalMs = 2600,
  class: cls,
}: TextLoopProps) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduced || items.length <= 1) return;
    const id = setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, intervalMs);
    return () => clearInterval(id);
  }, [items.length, intervalMs, reduced]);

  const current = items[index % Math.max(1, items.length)] ?? "";
  return (
    <span class={cls ? `text-loop ${cls}` : "text-loop"}>
      <span key={`${index}-${current}`} class="text-loop__item">
        {current}
      </span>
    </span>
  );
}

export interface ThoughtLineProps {
  /** Normalized progress 0..1 */
  progress: number;
  steps?: number;
  class?: string;
}

/** Kinetic SVG narrative thread across steps & chapters. */
export function ThoughtLine({
  progress,
  steps = 5,
  class: cls,
}: ThoughtLineProps) {
  const clamped = Math.max(0, Math.min(1, progress));
  const width = 420;
  const count = Math.max(2, steps);

  return (
    <svg
      class={cls ? `thought-line ${cls}` : "thought-line"}
      viewBox={`0 0 ${width} 28`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={`M 12 14 Q ${width * 0.28} 4, ${width * 0.5} 14 T ${width - 12} 14`}
        fill="none"
        stroke="rgba(244, 241, 234, 0.16)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d={`M 12 14 Q ${width * 0.28} 4, ${width * 0.5} 14 T ${width - 12} 14`}
        fill="none"
        stroke="var(--scene-accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray="100"
        strokeDashoffset={100 - clamped * 100}
      />
      {Array.from({ length: count }).map((_, i) => {
        const ratio = i / (count - 1);
        const x = 12 + ratio * (width - 24);
        const active = ratio <= clamped + 0.02;
        return (
          <circle
            key={i}
            cx={x}
            cy={14}
            r={active ? 4.2 : 2.8}
            fill={active ? "var(--scene-accent)" : "rgba(244, 241, 234, 0.28)"}
          />
        );
      })}
    </svg>
  );
}
