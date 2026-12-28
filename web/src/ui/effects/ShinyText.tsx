/**
 * Shiny Text — React Bits concept adapted without `background-clip: text`.
 * Original concept: https://reactbits.dev (MIT + Commons Clause, David Haz).
 *
 * Base text stays a solid high-contrast DOM text color. A brighter solid-color
 * duplicate is revealed by a narrow moving clip-path band, so text is never
 * transparent and never uses gradient text fill (Impeccable gradient-text ban).
 */

import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef } from "react";
import "./ShinyText.css";

export interface ShinyTextProps {
  text?: string;
  children?: ReactNode;
  color?: string;
  shineColor?: string;
  speed?: number;
  delay?: number;
  shineWidth?: number;
  trigger?: "loop" | "hover" | "view";
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

export default function ShinyText({
  text,
  children,
  color = "#D8CEC0",
  shineColor = "#FFF2D6",
  speed = 1.8,
  delay = 0.5,
  shineWidth = 22,
  trigger = "view",
  disabled = false,
  className = "",
  style,
}: ShinyTextProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const sweepRef = useRef<HTMLSpanElement>(null);
  const content = children ?? text ?? "";

  useEffect(() => {
    const root = rootRef.current;
    const band = sweepRef.current;
    if (!root || !band || disabled) return;

    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduce || speed <= 0) return;

    let raf = 0;
    let timer = 0;
    let alive = true;
    let running = false;
    let start = 0;

    const paint = (pos: number) => {
      // pos is center of the band in %, sweeping from negative to >100.
      const half = shineWidth / 2;
      const left = Math.max(0, pos - half);
      const right = Math.min(100, pos + half);
      if (right <= 0 || left >= 100 || pos - half > 100 || pos + half < 0) {
        band.style.clipPath = "polygon(0 0, 0 0, 0 100%, 0 100%)";
        return;
      }
      band.style.clipPath = `polygon(${left}% 0, ${right}% 0, ${right}% 100%, ${left}% 100%)`;
    };

    paint(-shineWidth);

    const tick = (now: number) => {
      raf = 0;
      if (!alive) return;
      if (!start) start = now;
      const t = (now - start) / 1000;
      const duration = Math.max(0.3, speed);
      const u = t / duration;
      if (u >= 1) {
        paint(-shineWidth);
        running = false;
        if (trigger === "loop") {
          timer = window.setTimeout(
            () => {
              if (alive && !document.hidden) {
                start = 0;
                running = true;
                raf = requestAnimationFrame(tick);
              }
            },
            Math.max(300, delay * 1000),
          );
        }
        return;
      }
      // Smooth ease-in-out for the sweep
      const eased = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      paint(-shineWidth - 10 + eased * (120 + shineWidth * 2));
      raf = requestAnimationFrame(tick);
    };

    const begin = () => {
      if (!alive || running || document.hidden) return;
      running = true;
      start = 0;
      raf = requestAnimationFrame(tick);
    };

    let observer: IntersectionObserver | null = null;
    if (trigger === "hover") {
      root.addEventListener("pointerenter", begin);
    } else if (
      trigger === "view" &&
      typeof IntersectionObserver !== "undefined"
    ) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            begin();
            observer?.disconnect();
          }
        },
        { threshold: 0.2 },
      );
      observer.observe(root);
    } else {
      begin();
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      observer?.disconnect();
      root.removeEventListener("pointerenter", begin);
    };
  }, [disabled, speed, delay, shineWidth, trigger]);

  return (
    <span
      ref={rootRef}
      className={`shiny-text${className ? ` ${className}` : ""}`}
      style={{ ...style, color }}
    >
      {content}
      <span
        ref={sweepRef}
        className="shiny-text__sweep"
        style={{ color: shineColor }}
        aria-hidden="true"
      >
        {content}
      </span>
    </span>
  );
}
