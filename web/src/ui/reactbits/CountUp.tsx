import { useEffect, useRef, useState } from "react";

export interface CountUpProps {
  to: number;
  from?: number;
  duration?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  separator?: string;
  className?: string;
}

export function CountUp({
  to,
  from = 0,
  duration = 1.5,
  decimals = 0,
  prefix = "",
  suffix = "",
  separator = "",
  className,
}: CountUpProps) {
  const target = Number.isFinite(to) ? to : 0;
  const startValue = Number.isFinite(from) ? from : 0;
  const fixed = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const [value, setValue] = useState(target);
  const previousRef = useRef(startValue);

  useEffect(() => {
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduce || duration <= 0) {
      setValue(target);
      previousRef.current = target;
      return;
    }
    const previous = previousRef.current;
    previousRef.current = target;
    let raf = 0;
    let start = 0;
    const total = Math.max(0.05, duration) * 1000;
    const tick = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / total);
      const eased = 1 - (1 - t) ** 4;
      setValue(previous + (target - previous) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else setValue(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  const formatted = value.toFixed(fixed);
  const [whole, fraction] = formatted.split(".");
  const grouped = separator
    ? (whole ?? "").replace(/\B(?=(\d{3})+(?!\d))/g, separator)
    : (whole ?? "");
  const shown = `${prefix}${grouped}${fraction !== undefined ? `.${fraction}` : ""}${suffix}`;
  return <span className={`count-up ${className ?? ""}`.trim()}>{shown}</span>;
}
