/**
 * Minimal local replacement for the tiny subset of "motion/react" APIs used by
 * React Bits CountUp and WakeSlider. Keeps those components dependency-free
 * (no `motion` npm package) with spring integration on requestAnimationFrame.
 */
import { useEffect, useRef, useState } from "react";

type AnyRef<T> = { current: T };

export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const dx = sampleDX(t);
      if (Math.abs(dx) < 1e-6) break;
      t -= err / dx;
    }
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 20; i += 1) {
      const mid = (lo + hi) / 2;
      if (sampleX(mid) < x) lo = mid;
      else hi = mid;
    }
    return sampleY((lo + hi) / 2);
  };
}

export interface AnimateOptions {
  duration?: number;
  delay?: number;
  ease?: "linear" | "easeOut" | ((t: number) => number);
  onUpdate?: (value: number) => void;
  onComplete?: () => void;
}

export function animate(
  from: number,
  to: number,
  options: AnimateOptions = {},
): { stop: () => void } {
  const durationSec = Math.max(0, options.duration ?? 1);
  const delaySec = Math.max(0, options.delay ?? 0);
  const ease =
    typeof options.ease === "function"
      ? options.ease
      : options.ease === "easeOut"
        ? cubicBezier(0.16, 1, 0.3, 1)
        : (t: number) => t;
  let raf = 0;
  let stopped = false;
  let start = 0;

  const step = (now: number) => {
    if (stopped) return;
    if (!start) start = now;
    const elapsed = (now - start) / 1000 - delaySec;
    if (elapsed < 0) {
      options.onUpdate?.(from);
      raf = requestAnimationFrame(step);
      return;
    }
    const u = durationSec > 0 ? Math.min(1, elapsed / durationSec) : 1;
    options.onUpdate?.(from + (to - from) * ease(u));
    if (u < 1) {
      raf = requestAnimationFrame(step);
    } else {
      options.onComplete?.();
    }
  };

  raf = requestAnimationFrame(step);
  return {
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
    },
  };
}

export function useInView<T extends Element>(
  ref: AnyRef<T | null>,
  options: { once?: boolean; margin?: string } = {},
): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          setInView(true);
          if (options.once !== false) observer.disconnect();
        } else if (options.once === false) {
          setInView(false);
        }
      },
      { rootMargin: options.margin ?? "0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, options.once, options.margin]);
  return inView;
}

export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduce(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduce;
}

export const frame = {
  render(callback: () => void): void {
    requestAnimationFrame(callback);
  },
};

type Listener = () => void;

class MotionValue {
  private value: number;
  private listeners = new Set<Listener>();
  private raf = 0;
  private lastTime = 0;
  private velocity = 0;
  private springCfg: {
    stiffness: number;
    damping: number;
    mass: number;
  } | null = null;
  private target = 0;

  constructor(initial: number) {
    this.value = initial;
    this.target = initial;
  }

  get(): number {
    return this.value;
  }

  set(next: number): void {
    if (this.springCfg) {
      this.target = next;
      this.startLoop();
      return;
    }
    this.assign(next);
  }

  jump(next: number): void {
    this.target = next;
    this.velocity = 0;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.assign(next);
  }

  configureSpring(cfg: {
    stiffness: number;
    damping: number;
    mass: number;
  }): void {
    this.springCfg = cfg;
  }

  readVelocity(): number {
    return this.velocity;
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private assign(next: number): void {
    if (next === this.value) return;
    this.value = next;
    for (const fn of this.listeners) fn();
  }

  private startLoop(): void {
    if (this.raf) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const cfg = this.springCfg;
      if (!cfg) {
        this.raf = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      const displacement = this.target - this.value;
      const force = cfg.stiffness * displacement - cfg.damping * this.velocity;
      this.velocity += (force / cfg.mass) * dt;
      const next = this.value + this.velocity * dt;
      if (
        Math.abs(this.target - next) < 0.005 &&
        Math.abs(this.velocity) < 0.05
      ) {
        this.raf = 0;
        this.velocity = 0;
        this.assign(this.target);
        return;
      }
      this.assign(next);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
}

export function useMotionValue(initial: number): MotionValue {
  const ref = useRef<MotionValue | null>(null);
  if (!ref.current) ref.current = new MotionValue(initial);
  return ref.current;
}

export function useSpring(
  source: MotionValue,
  config: { stiffness: number; damping: number; mass: number },
): MotionValue {
  const ref = useRef<MotionValue | null>(null);
  if (!ref.current) {
    const mv = new MotionValue(source.get());
    mv.configureSpring(config);
    ref.current = mv;
  }
  useEffect(() => {
    const mv = ref.current;
    if (!mv) return;
    mv.configureSpring(config);
    return source.onChange(() => mv.set(source.get()));
  }, [source, config.stiffness, config.damping, config.mass]);
  return ref.current;
}

export function useVelocity(source: MotionValue): MotionValue {
  const ref = useRef<MotionValue | null>(null);
  if (!ref.current) ref.current = new MotionValue(0);
  useEffect(() => {
    const out = ref.current;
    if (!out) return;
    let prev = source.get();
    let prevTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.max(0.008, (now - prevTime) / 1000);
      const curr = source.get();
      const v = (curr - prev) / dt;
      prev = curr;
      prevTime = now;
      out.set(v * 0.016);
      if (Math.abs(v) > 0.001) raf = requestAnimationFrame(tick);
      else out.set(0);
    };
    const unsub = source.onChange(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    });
    return () => {
      unsub();
      cancelAnimationFrame(raf);
    };
  }, [source]);
  return ref.current;
}

export function useMotionValueEvent(
  value: MotionValue,
  event: "change",
  callback: () => void,
): void {
  const cbRef = useRef(callback);
  cbRef.current = callback;
  useEffect(() => {
    if (event !== "change") return;
    return value.onChange(() => cbRef.current());
  }, [value, event]);
}
