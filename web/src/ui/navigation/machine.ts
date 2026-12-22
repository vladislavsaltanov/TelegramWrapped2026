export const DEFAULT_COUNT = 10;
export const DEFAULT_SEGMENT_MS = 30_000;
export const DEFAULT_RIDDLE_REVEAL_MS = 15_000;

export type NavMode = "autoplay" | "explore";
export type RiddlePhase = "none" | "hidden" | "revealed";

export interface NavState {
  index: number;
  count: number;
  mode: NavMode;
  paused: boolean;
  autoplayEnabled: boolean;
  finished: boolean;
  riddlePhase: RiddlePhase;
  riddleRemainingMs: number | null;
  elapsedMs: number;
  durationMs: number;
  riddleRevealMs: number;
  riddleIndices: readonly number[];
}

export type NavAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "goTo"; index: number }
  | { type: "first" }
  | { type: "last" }
  | { type: "togglePause" }
  | { type: "setPaused"; paused: boolean }
  | { type: "revealRiddle" }
  | { type: "enterExplore" }
  | { type: "tick"; deltaMs: number };

export interface NavConfig {
  count?: number;
  durationMs?: number;
  riddleRevealMs?: number;
  riddleIndices?: readonly number[];
  index?: number;
  mode?: NavMode;
  paused?: boolean;
  autoplayEnabled?: boolean;
}

function clampIndex(index: number, count: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.min(count - 1, Math.max(0, Math.trunc(index)));
}

function normalizeCount(count: number | undefined): number {
  if (count === undefined || !Number.isFinite(count)) return DEFAULT_COUNT;
  return Math.max(1, Math.trunc(count));
}

function normalizePositive(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return value;
}

function normalizeNonNegative(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return value;
}

function normalizeRiddleIndices(
  indices: readonly number[] | undefined,
  count: number,
): readonly number[] {
  if (!indices) return [];
  const valid = new Set<number>();
  for (const index of indices) {
    if (Number.isInteger(index) && index >= 0 && index < count) {
      valid.add(index);
    }
  }
  return [...valid].sort((a, b) => a - b);
}

export function createNavState(config: NavConfig = {}): NavState {
  const count = normalizeCount(config.count);
  const riddleIndices = normalizeRiddleIndices(config.riddleIndices, count);
  const index = clampIndex(config.index ?? 0, count);
  const riddleRevealMs = normalizeNonNegative(
    config.riddleRevealMs,
    DEFAULT_RIDDLE_REVEAL_MS,
  );
  const isRiddle = riddleIndices.includes(index);
  return {
    index,
    count,
    mode: config.mode === "explore" ? "explore" : "autoplay",
    paused: config.paused ?? false,
    autoplayEnabled: config.autoplayEnabled ?? true,
    finished: false,
    riddlePhase: isRiddle ? "hidden" : "none",
    riddleRemainingMs: isRiddle ? riddleRevealMs : null,
    elapsedMs: 0,
    durationMs: normalizePositive(config.durationMs, DEFAULT_SEGMENT_MS),
    riddleRevealMs,
    riddleIndices,
  };
}

function enterSlide(state: NavState, index: number): NavState {
  const isRiddle = state.riddleIndices.includes(index);
  return {
    ...state,
    index,
    elapsedMs: 0,
    riddlePhase: isRiddle ? "hidden" : "none",
    riddleRemainingMs: isRiddle ? state.riddleRevealMs : null,
  };
}

function moveTo(state: NavState, rawIndex: number): NavState {
  if (!Number.isFinite(rawIndex)) return state;
  const index = clampIndex(rawIndex, state.count);
  if (index === state.index) return state;
  return enterSlide(state, index);
}

function tick(state: NavState, deltaMs: number): NavState {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return state;
  if (
    state.mode !== "autoplay" ||
    !state.autoplayEnabled ||
    state.paused ||
    state.finished
  ) {
    return state;
  }
  if (state.riddlePhase === "hidden") {
    const remaining = (state.riddleRemainingMs ?? 0) - deltaMs;
    if (remaining <= 0) {
      return { ...state, riddlePhase: "revealed", riddleRemainingMs: null };
    }
    return { ...state, riddleRemainingMs: remaining };
  }
  const elapsed = state.elapsedMs + deltaMs;
  if (elapsed < state.durationMs) {
    return { ...state, elapsedMs: elapsed };
  }
  if (state.index >= state.count - 1) {
    return {
      ...state,
      elapsedMs: state.durationMs,
      finished: true,
      mode: "explore",
    };
  }
  // One slide per tick at most: overshoot is dropped so a large delta (or a
  // backgrounded tab) never skips a riddle pause.
  return enterSlide(state, state.index + 1);
}

export function navReducer(state: NavState, action: NavAction): NavState {
  switch (action.type) {
    case "next":
      return moveTo(state, state.index + 1);
    case "prev":
      return moveTo(state, state.index - 1);
    case "goTo":
      return moveTo(state, action.index);
    case "first":
      return moveTo(state, 0);
    case "last":
      return moveTo(state, state.count - 1);
    case "togglePause":
      return { ...state, paused: !state.paused };
    case "setPaused":
      return state.paused === action.paused
        ? state
        : { ...state, paused: action.paused };
    case "revealRiddle":
      if (state.riddlePhase !== "hidden") return state;
      return { ...state, riddlePhase: "revealed", riddleRemainingMs: null };
    case "enterExplore":
      return state.mode === "explore" ? state : { ...state, mode: "explore" };
    case "tick":
      return tick(state, action.deltaMs);
    default:
      return state;
  }
}

export function canGoNext(state: NavState): boolean {
  return state.index < state.count - 1;
}

export function canGoPrev(state: NavState): boolean {
  return state.index > 0;
}

export function isRiddlePaused(state: NavState): boolean {
  return state.mode === "autoplay" && state.riddlePhase === "hidden";
}

export function isAutoplayRunning(state: NavState): boolean {
  return (
    state.mode === "autoplay" &&
    state.autoplayEnabled &&
    !state.paused &&
    !state.finished &&
    state.riddlePhase !== "hidden"
  );
}

/** Pause intent for audio/slides: user pause, riddle pause, finale, or explore. */
export function isFrozen(state: NavState): boolean {
  return (
    state.paused ||
    state.finished ||
    state.mode === "explore" ||
    isRiddlePaused(state)
  );
}

export function isAutoplayAllowed(options: {
  reducedMotion?: boolean | undefined;
  autoplayWithReducedMotion?: boolean | undefined;
}): boolean {
  return (
    options.reducedMotion !== true || options.autoplayWithReducedMotion === true
  );
}
