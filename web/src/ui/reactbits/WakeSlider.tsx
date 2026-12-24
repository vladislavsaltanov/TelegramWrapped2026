import { useEffect, useRef } from "react";

export interface WakeSliderProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  bars?: number;
  height?: number;
  restHeight?: number;
  fillColor?: string;
  trackColor?: string;
  crestColor?: string;
  ariaLabel: string;
  formatValue?: (value: number) => string;
  disabled?: boolean;
  className?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function WakeSlider({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  bars = 26,
  height = 36,
  restHeight = 9,
  fillColor = "#B9B4FF",
  trackColor = "rgba(242,240,255,0.14)",
  crestColor = "#A9E4F0",
  ariaLabel,
  formatValue,
  disabled = false,
  className,
}: WakeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const valueRef = useRef(value);
  const settingsRef = useRef({
    min,
    max,
    step,
    bars,
    height,
    restHeight,
    fillColor,
    trackColor,
    crestColor,
  });
  valueRef.current = value;
  settingsRef.current = {
    min,
    max,
    step,
    bars,
    height,
    restHeight,
    fillColor,
    trackColor,
    crestColor,
  };

  const fraction = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;
    let wake = 0;
    let lastX = 0;
    let lastT = 0;
    let dragging = false;
    let velocity = 0;

    const apply = () => {
      const s = settingsRef.current;
      const count = Math.max(4, s.bars);
      const frac = (valueRef.current - s.min) / Math.max(1e-9, s.max - s.min);
      const handle = clamp(frac, 0, 1) * (count - 1);
      for (let i = 0; i < count; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;
        const dist = i - handle;
        const behind = dist < 0 ? 1 : 0.45;
        const reach = 4.5;
        const lift =
          wake > 0.005 && Math.abs(dist) < reach
            ? Math.exp(-(dist * dist) / 3.2) *
              wake *
              (dist < 0 ? 1 : 1 - behind * 0.55)
            : 0;
        const lit = i / Math.max(1, count - 1) <= frac;
        const h = s.restHeight + lift * Math.max(0, s.height - s.restHeight);
        el.style.height = `${h.toFixed(2)}px`;
        el.style.background = lit
          ? lift > 0.2 && s.crestColor
            ? `color-mix(in oklab, ${s.fillColor} 55%, ${s.crestColor})`
            : s.fillColor
          : s.trackColor;
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 1 / 60;
      lastT = now;
      wake *= Math.exp(-dt * (dragging ? 2.6 : 5));
      if (wake < 0.004) wake = 0;
      apply();
      if (!reduce && wake > 0.004) raf = requestAnimationFrame(frame);
    };
    const wakeUp = () => {
      if (!raf && !reduce) {
        lastT = 0;
        raf = requestAnimationFrame(frame);
      } else apply();
    };

    const setFromClientX = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      const ratio = clamp(
        (clientX - rect.left) / Math.max(1, rect.width),
        0,
        1,
      );
      const s = settingsRef.current;
      const raw = s.min + ratio * (s.max - s.min);
      const snapped = Math.round((raw - s.min) / s.step) * s.step + s.min;
      const next = clamp(Number(snapped.toFixed(6)), s.min, s.max);
      if (next !== valueRef.current) {
        valueRef.current = next;
        onChange(next);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (disabled) return;
      event.preventDefault();
      event.stopPropagation();
      dragging = true;
      lastX = event.clientX;
      lastT = performance.now();
      track.setPointerCapture?.(event.pointerId);
      setFromClientX(event.clientX);
      wakeUp();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging || disabled) return;
      const now = performance.now();
      const dt = Math.max(0.008, (now - lastT) / 1000);
      velocity = Math.abs(event.clientX - lastX) / dt;
      wake = clamp(Math.max(wake, Math.min(1, velocity / 900 + 0.15)), 0, 1);
      lastX = event.clientX;
      lastT = now;
      setFromClientX(event.clientX);
      wakeUp();
    };
    const endDrag = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try {
        track.releasePointerCapture?.(event.pointerId);
      } catch {
        // capture release is best-effort
      }
      wakeUp();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;
      const s = settingsRef.current;
      const span = s.max - s.min;
      const big = Math.max(s.step, span / 10);
      let next: number | null = null;
      if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
        next = valueRef.current - s.step;
      } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
        next = valueRef.current + s.step;
      } else if (event.key === "PageDown") next = valueRef.current - big;
      else if (event.key === "PageUp") next = valueRef.current + big;
      else if (event.key === "Home") next = s.min;
      else if (event.key === "End") next = s.max;
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      const clamped = clamp(
        Number(
          (Math.round((next - s.min) / s.step) * s.step + s.min).toFixed(6),
        ),
        s.min,
        s.max,
      );
      if (clamped !== valueRef.current) {
        valueRef.current = clamped;
        onChange(clamped);
      }
      wake = 0.7;
      wakeUp();
    };

    track.addEventListener("pointerdown", onPointerDown);
    track.addEventListener("pointermove", onPointerMove);
    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);
    track.addEventListener("keydown", onKeyDown);
    apply();
    return () => {
      cancelAnimationFrame(raf);
      track.removeEventListener("pointerdown", onPointerDown);
      track.removeEventListener("pointermove", onPointerMove);
      track.removeEventListener("pointerup", endDrag);
      track.removeEventListener("pointercancel", endDrag);
      track.removeEventListener("keydown", onKeyDown);
    };
  }, [disabled, onChange]);

  const display = formatValue ? formatValue(value) : String(value);
  const count = Math.max(4, bars);
  return (
    <div
      className={`wake-slider ${disabled ? "is-disabled" : ""} ${className ?? ""}`.trim()}
      data-nav-ignore="true"
    >
      <div
        ref={trackRef}
        className="wake-slider__track"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
        aria-disabled={disabled || undefined}
        style={{ height: `${height}px` }}
      >
        {Array.from({ length: count }, (_, index) => (
          <span
            key={index}
            ref={(el) => {
              barRefs.current[index] = el;
            }}
            className={`wake-slider__bar ${
              index / Math.max(1, count - 1) <= fraction ? "is-lit" : ""
            }`}
            style={{ height: `${restHeight}px`, background: trackColor }}
          />
        ))}
      </div>
    </div>
  );
}
