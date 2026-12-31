import type { NavAction, NavMode } from "./machine.ts";

export const DEFAULT_SWIPE_THRESHOLD_PX = 48;
export const DEFAULT_SWIPE_DOMINANCE = 1.2;
export const DEFAULT_TAP_SLOP_PX = 10;
export const DEFAULT_WHEEL_THRESHOLD_PX = 80;
export const DEFAULT_WHEEL_COOLDOWN_MS = 700;
export const DEFAULT_TICK_MS = 250;

export type TapZone = "prev" | "center" | "next";

export interface SwipeOptions {
  thresholdPx?: number | undefined;
  dominance?: number | undefined;
}

export interface PointerOptions extends SwipeOptions {
  tapSlopPx?: number | undefined;
}

export interface PointerSample {
  pointerId: number;
  x: number;
  y: number;
}

export type PointerOutcome =
  | {
      kind: "swipe";
      direction: "prev" | "next";
      action: { type: "prev" } | { type: "next" };
    }
  | { kind: "tap"; zone: TapZone; action: NavAction }
  | { kind: "none" };

export function tapZoneAt(x: number, width: number): TapZone | null {
  if (!(width > 0) || !Number.isFinite(x) || !Number.isFinite(width)) {
    return null;
  }
  if (x < width / 3) return "prev";
  if (x > (width * 2) / 3) return "next";
  return "center";
}

export function swipeDirection(
  dx: number,
  dy: number,
  options: SwipeOptions = {},
): "prev" | "next" | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const threshold = options.thresholdPx ?? DEFAULT_SWIPE_THRESHOLD_PX;
  const dominance = options.dominance ?? DEFAULT_SWIPE_DOMINANCE;
  if (Math.abs(dx) < threshold) return null;
  if (Math.abs(dx) <= Math.abs(dy) * dominance) return null;
  return dx < 0 ? "next" : "prev";
}

export function resolvePointer(
  start: PointerSample,
  end: PointerSample,
  width: number,
  options: PointerOptions = {},
): PointerOutcome {
  if (start.pointerId !== end.pointerId) return { kind: "none" };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const direction = swipeDirection(dx, dy, options);
  if (direction) {
    return { kind: "swipe", direction, action: { type: direction } };
  }
  const slop = options.tapSlopPx ?? DEFAULT_TAP_SLOP_PX;
  if (Math.hypot(dx, dy) > slop) return { kind: "none" };
  const zone = tapZoneAt(end.x, width);
  if (!zone) return { kind: "none" };
  if (zone === "prev") return { kind: "tap", zone, action: { type: "prev" } };
  if (zone === "next") return { kind: "tap", zone, action: { type: "next" } };
  return { kind: "tap", zone, action: { type: "togglePause" } };
}

export interface WheelState {
  accumulated: number;
  cooldownUntil: number;
}

export interface WheelOptions {
  thresholdPx?: number | undefined;
  cooldownMs?: number | undefined;
}

export interface WheelResult {
  state: WheelState;
  action: "next" | "prev" | null;
}

export const INITIAL_WHEEL_STATE: WheelState = {
  accumulated: 0,
  cooldownUntil: 0,
};

export function normalizeWheelDelta(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY)) return 0;
  if (deltaMode === 1) return deltaY * 16;
  if (deltaMode === 2) return deltaY * 800;
  return deltaY;
}

export function pushWheel(
  state: WheelState,
  delta: number,
  now: number,
  options: WheelOptions = {},
): WheelResult {
  if (!Number.isFinite(delta) || delta === 0 || !Number.isFinite(now)) {
    return { state, action: null };
  }
  if (now < state.cooldownUntil) return { state, action: null };
  const threshold = options.thresholdPx ?? DEFAULT_WHEEL_THRESHOLD_PX;
  const cooldown = options.cooldownMs ?? DEFAULT_WHEEL_COOLDOWN_MS;
  let accumulated = state.accumulated;
  if (accumulated !== 0 && Math.sign(accumulated) !== Math.sign(delta)) {
    accumulated = 0;
  }
  accumulated += delta;
  if (Math.abs(accumulated) >= threshold) {
    return {
      state: { accumulated: 0, cooldownUntil: now + cooldown },
      action: accumulated > 0 ? "next" : "prev",
    };
  }
  return {
    state: { accumulated, cooldownUntil: state.cooldownUntil },
    action: null,
  };
}

export type KeyIntent =
  | { kind: "action"; action: NavAction }
  | { kind: "explore" }
  | { kind: "exit" };

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export function isEditableTarget(
  tagName: string | null | undefined,
  isContentEditable = false,
): boolean {
  if (isContentEditable) return true;
  return tagName ? EDITABLE_TAGS.has(tagName.toUpperCase()) : false;
}

export function resolveKey(key: string, mode: NavMode): KeyIntent | null {
  switch (key) {
    case "ArrowLeft":
    case "PageUp":
      return { kind: "action", action: { type: "prev" } };
    case "ArrowRight":
    case "PageDown":
      return { kind: "action", action: { type: "next" } };
    case " ":
    case "Spacebar":
      return { kind: "action", action: { type: "togglePause" } };
    case "Home":
      return { kind: "action", action: { type: "first" } };
    case "End":
      return { kind: "action", action: { type: "last" } };
    case "Escape":
    case "Esc":
      // Escape only leaves explore mode; in autoplay it does nothing — a stray
      // Esc must not pop a menu over the story (owner rule from the 31.12 QA).
      return mode === "autoplay" ? null : { kind: "exit" };
    default:
      return null;
  }
}
