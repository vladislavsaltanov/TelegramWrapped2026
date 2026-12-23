import { useEffect, useRef, useState } from "react";

export interface CounterProps {
  value: number;
  duration?: number;
  locale?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function formatNumber(value: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
      Math.round(value),
    );
  } catch {
    return String(Math.round(value));
  }
}

export function Counter({
  value,
  duration = 1.25,
  locale = "ru-RU",
  prefix = "",
  suffix = "",
  className,
}: CounterProps) {
  const target = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState(target);
  const [counting, setCounting] = useState(false);
  const fromRef = useRef(0);

  useEffect(() => {
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduce || duration <= 0) {
      setDisplay(target);
      setCounting(false);
      return;
    }
    const from = fromRef.current;
    fromRef.current = target;
    let raf = 0;
    let start = 0;
    const total = Math.max(0.05, duration) * 1000;
    setCounting(true);
    const tick = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / total);
      const eased = 1 - (1 - t) ** 3;
      setDisplay(from + (target - from) * eased);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setDisplay(target);
        setCounting(false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  const formatted = formatNumber(target, locale);
  const current = formatNumber(display, locale);
  return (
    <span
      className={`counter ${counting ? "counter--counting" : ""} ${className ?? ""}`.trim()}
    >
      <span aria-hidden="true">
        {prefix}
        {current}
        {suffix}
      </span>
      <span class="sr-only">
        {prefix}
        {formatted}
        {suffix}
      </span>
    </span>
  );
}
