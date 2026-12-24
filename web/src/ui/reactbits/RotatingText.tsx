import type { CSSProperties } from "react";
import { useEffect, useState } from "react";

export interface RotatingTextProps {
  texts: readonly string[];
  rotationInterval?: number;
  className?: string;
  style?: CSSProperties;
}

export function RotatingText({
  texts,
  rotationInterval = 2400,
  className,
  style,
}: RotatingTextProps) {
  const items = texts.filter((text) => text.trim() !== "");
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (items.length <= 1) return;
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduce) return;
    const timer = setInterval(
      () => setIndex((value) => (value + 1) % items.length),
      Math.max(800, rotationInterval),
    );
    return () => clearInterval(timer);
  }, [items.length, rotationInterval]);
  const current = items[index % Math.max(items.length, 1)] ?? "";
  return (
    <span
      className={`rotating-text ${className ?? ""}`.trim()}
      style={style}
      aria-live="polite"
      aria-atomic="true"
    >
      <span key={current} className="rotating-text__item">
        {current}
      </span>
    </span>
  );
}
