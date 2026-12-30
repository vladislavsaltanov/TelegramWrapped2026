import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "../../fx/useReducedMotion.ts";
import "./WakeSlider.css";

const SETTLE = 9.23;
const FULL_SPEED = 320;
const MIN_REACH = 1.5;
const FLAT = 0.002;

export interface WakeSliderProps {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  bars?: number;
  height?: number;
  restHeight?: number;
  gap?: number;
  fillColor?: string;
  trackColor?: string;
  crestColor?: string;
  sensitivity?: number;
  reach?: number;
  skew?: number;
  glide?: number;
  smoothing?: number;
  showValue?: boolean;
  formatValue?: (value: number) => string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const smoothstep = (s: number) => s * s * (3 - 2 * s);
const toPct = (v: number, min: number, max: number) =>
  max > min ? ((v - min) / (max - min)) * 100 : 0;
const snap = (v: number, min: number, max: number, step: number) => {
  if (!(max > min)) return min;
  if (!(step > 0)) return clamp(v, min, max);
  const lastWhole = min + Math.floor(+((max - min) / step).toFixed(6)) * step;
  const grid = clamp(Math.round((v - min) / step) * step + min, min, lastWhole);
  return +(
    lastWhole < max && Math.abs(v - max) <= Math.abs(v - grid) ? max : grid
  ).toFixed(6);
};

/**
 * Official React Bits WakeSlider physics & visuals ported to zero-dependency
 * critically-damped rAF springs (exact SETTLE/FULL_SPEED/cos^2 wake math).
 */
export default function WakeSlider({
  value: valueProp,
  defaultValue = 50,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  bars = 26,
  height = 34,
  restHeight = 10,
  gap = 3,
  fillColor = "#d4f073",
  trackColor = "rgba(244, 241, 234, 0.2)",
  crestColor = "#f4f1ea",
  sensitivity = 1,
  reach = 6,
  skew = 0.6,
  glide = 0.28,
  smoothing = 100,
  showValue = false,
  formatValue,
  disabled = false,
  ariaLabel = "Value",
  className = "",
}: WakeSliderProps) {
  const [inner, setInner] = useState(defaultValue);
  const value = clamp(valueProp ?? inner, min, max);
  const pct = toPct(value, min, max);
  const reduce = useReducedMotion();
  const format = formatValue ?? String;
  const rest = clamp(restHeight, 1, height);

  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const barEls = useRef<Array<HTMLSpanElement | null>>([]);
  const crestEls = useRef<Array<HTMLSpanElement | null>>([]);
  const pointerId = useRef<number | null>(null);
  const latest = useRef(value);
  latest.current = value;

  // Critically damped spring state for head position & smoothed velocity.
  const simRef = useRef({
    targetPct: pct,
    headPos: pct,
    headVel: 0,
    speedPos: 0,
    speedVel: 0,
    lastAmp: 0,
    rafId: 0,
    lastTs: 0,
  });

  const paint = (force = false) => {
    const sim = simRef.current;
    const h = ((reduce ? pct : sim.headPos) / 100) * bars - 0.5;
    const v = reduce ? 0 : sim.speedPos;
    const amp = smoothstep(
      clamp((Math.abs(v) * sensitivity) / FULL_SPEED, 0, 1),
    );
    const dir = Math.sign(v) || 1;
    const r = MIN_REACH + (reach - MIN_REACH) * amp;
    const behind = r * (1 + skew);
    const ahead = r * (1 - 0.5 * skew);
    const lit = Math.round(h + 0.5) - 1;
    const flat = !force && amp < FLAT && sim.lastAmp < FLAT;
    for (let i = 0; i < bars; i += 1) {
      const el = barEls.current[i];
      if (!el) continue;
      const on = i <= lit ? "true" : "false";
      if (el.dataset.on !== on) el.dataset.on = on;
      if (flat) continue;
      const d = i - h;
      const R = d * dir < 0 ? behind : ahead;
      const lift =
        Math.abs(d) < R ? amp * Math.cos((Math.PI * d) / (2 * R)) ** 2 : 0;
      el.style.height = `${rest + lift * (height - rest)}px`;
      const crest = crestEls.current[i];
      if (crest) crest.style.opacity = String(lift);
    }
    sim.lastAmp = amp;
  };

  const paintRef = useRef(paint);
  paintRef.current = paint;

  const startLoop = () => {
    const sim = simRef.current;
    if (sim.rafId || reduce) return;
    sim.lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - sim.lastTs) / 1000));
      sim.lastTs = now;

      const w0 = SETTLE / Math.max(glide, 0.01);
      const kHead = w0 * w0;
      const cHead = 2 * w0;
      const accHead =
        kHead * (sim.targetPct - sim.headPos) - cHead * sim.headVel;
      sim.headVel += accHead * dt;
      sim.headPos += sim.headVel * dt;

      const wv = 2000 / Math.max(1, smoothing);
      const kSpd = wv * wv;
      const cSpd = 2.5 * wv;
      const accSpd = kSpd * (sim.headVel - sim.speedPos) - cSpd * sim.speedVel;
      sim.speedVel += accSpd * dt;
      sim.speedPos += sim.speedVel * dt;

      paintRef.current();

      const settled =
        Math.abs(sim.targetPct - sim.headPos) < 0.05 &&
        Math.abs(sim.headVel) < 0.1 &&
        Math.abs(sim.speedPos) < 0.1;
      if (settled) {
        sim.headPos = sim.targetPct;
        sim.headVel = 0;
        sim.speedPos = 0;
        sim.speedVel = 0;
        paintRef.current(true);
        sim.rafId = 0;
      } else {
        sim.rafId = requestAnimationFrame(tick);
      }
    };
    sim.rafId = requestAnimationFrame(tick);
  };

  useEffect(() => {
    simRef.current.targetPct = pct;
    if (reduce) {
      simRef.current.headPos = pct;
      simRef.current.headVel = 0;
      simRef.current.speedPos = 0;
      paintRef.current(true);
    } else {
      startLoop();
    }
  }, [pct, reduce]);

  useEffect(() => {
    return () => {
      if (simRef.current.rafId) cancelAnimationFrame(simRef.current.rafId);
    };
  }, []);

  useLayoutEffect(() => {
    paintRef.current(true);
  });

  const commit = (next: number) => {
    const clean = snap(next, min, max, step);
    if (clean === latest.current) return;
    latest.current = clean;
    if (valueProp === undefined) setInner(clean);
    onChange?.(clean);
  };

  const commitFromX = (x: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (!rect.width) return;
    let ratio = clamp((x - rect.left) / rect.width, 0, 1);
    if (getComputedStyle(track).direction === "rtl") ratio = 1 - ratio;
    commit(min + ratio * (max - min));
  };

  const onPointerDown = (e: PointerEvent) => {
    if (disabled || e.button !== 0 || pointerId.current !== null) return;
    pointerId.current = e.pointerId;
    try {
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    rootRef.current?.removeAttribute("data-instant");
    handleRef.current?.focus({ preventScroll: true });
    commitFromX(e.clientX);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerId === pointerId.current) commitFromX(e.clientX);
  };

  const endDrag = (e: PointerEvent) => {
    if (e.pointerId !== pointerId.current) return;
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    pointerId.current = null;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled) return;
    const targetEl = e.currentTarget as HTMLButtonElement;
    const direction = getComputedStyle(targetEl).direction === "rtl" ? -1 : 1;
    const jumps: Record<string, number> = {
      ArrowRight: value + step * direction,
      ArrowUp: value + step,
      ArrowLeft: value - step * direction,
      ArrowDown: value - step,
      PageUp: value + step * 10,
      PageDown: value - step * 10,
      Home: min,
      End: max,
    };
    const nextVal = jumps[e.key];
    if (nextVal === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const clean = snap(nextVal, min, max, step);
    const p = toPct(clean, min, max);
    rootRef.current?.setAttribute("data-instant", "true");
    simRef.current.targetPct = p;
    simRef.current.headPos = p;
    simRef.current.headVel = 0;
    simRef.current.speedPos = 0;
    simRef.current.speedVel = 0;
    paintRef.current(true);
    commit(clean);
  };

  const barNodes = useMemo(() => {
    barEls.current.length = bars;
    crestEls.current.length = bars;
    return Array.from({ length: bars }, (_, i) => (
      <span
        key={i}
        ref={(el) => {
          barEls.current[i] = el;
        }}
        class="wake-slider__bar"
      >
        {crestColor ? (
          <span
            ref={(el) => {
              crestEls.current[i] = el;
            }}
            class="wake-slider__crest"
          />
        ) : null}
      </span>
    ));
  }, [bars, crestColor]);

  return (
    <div
      ref={rootRef}
      class={`wake-slider${className ? ` ${className}` : ""}`}
      data-nav-ignore="true"
      aria-disabled={disabled || undefined}
      style={
        {
          "--ws-fill": fillColor,
          "--ws-track": trackColor,
          "--ws-crest": crestColor || fillColor,
          "--ws-height": `${height}px`,
          "--ws-gap": `min(${gap}px, ${65 / bars}%)`,
          "--ws-rest": `${rest}px`,
        } as CSSProperties
      }
    >
      <div
        ref={trackRef}
        class="wake-slider__track"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {barNodes}
        <button
          ref={handleRef}
          type="button"
          role="slider"
          class="wake-slider__handle"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={format(value)}
          aria-disabled={disabled || undefined}
          onKeyDown={onKeyDown}
        />
      </div>
      {showValue ? (
        <span class="wake-slider__value" aria-hidden="true">
          {format(value)}
        </span>
      ) : null}
    </div>
  );
}
