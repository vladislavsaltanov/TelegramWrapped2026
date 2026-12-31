export const DEFAULT_COUNT = 10;
export const DEFAULT_SEGMENT_MS = 30_000;
export const DEFAULT_RIDDLE_REVEAL_MS = 15_000;
/** Flattened acts per segment: words/mirror can unfold up to 8-12 beats. */
export const MAX_SUB_SLIDES = 12;

export type NavMode = "autoplay" | "explore";
export type RiddlePhase = "none" | "hidden" | "revealed";

export interface NavState {
  /** Индекс музыкального сегмента (0..count-1). */
  index: number;
  /** Слайд внутри сегмента (0 — основной). */
  subIndex: number;
  /** Число слайдов в каждом сегменте; по умолчанию 1 на сегмент. */
  segmentSlideCounts: readonly number[];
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
  /** Optional exact sub-slide riddle positions per segment index (per (index, subIndex)). */
  riddleSubIndices?: readonly (readonly number[])[];
  /** Optional per-(segment, subIndex) duration in ms for content-weighted pacing. */
  subSlideDurationsMs?: readonly (readonly number[])[];
}

export type NavAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "goTo"; index: number; subIndex?: number }
  | { type: "first" }
  | { type: "last" }
  | { type: "togglePause" }
  | { type: "setPaused"; paused: boolean }
  | { type: "revealRiddle" }
  | { type: "enterExplore" }
  | { type: "resumeAutoplay" }
  | { type: "tick"; deltaMs: number };

export interface NavConfig {
  count?: number;
  segmentSlideCounts?: readonly number[];
  subIndex?: number;
  durationMs?: number;
  riddleRevealMs?: number;
  riddleIndices?: readonly number[];
  riddleSubIndices?: readonly (readonly number[])[];
  subSlideDurationsMs?: readonly (readonly number[])[];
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

function normalizeSegmentSlideCounts(
  counts: readonly number[] | undefined,
  count: number,
): number[] {
  return Array.from({ length: count }, (_, index) => {
    const raw = counts?.[index];
    if (raw === undefined || !Number.isFinite(raw)) return 1;
    return Math.max(1, Math.min(MAX_SUB_SLIDES, Math.trunc(raw)));
  });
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

function normalizeRiddleSubIndices(
  input: readonly (readonly number[])[] | undefined,
  count: number,
): readonly (readonly number[])[] | undefined {
  if (!input) return undefined;
  return Array.from({ length: count }, (_, i) => {
    const raw = input[i];
    if (!raw) return [];
    return [...new Set(raw.filter((v) => Number.isInteger(v) && v >= 0))].sort(
      (a, b) => a - b,
    );
  });
}

export function isRiddleSlideAt(
  state: Pick<NavState, "riddleIndices"> & {
    riddleSubIndices?: readonly (readonly number[])[];
  },
  index: number,
  subIndex: number,
): boolean {
  if (state.riddleSubIndices !== undefined) {
    const subs = state.riddleSubIndices[index];
    if (subs !== undefined) return subs.includes(subIndex);
  }
  return state.riddleIndices.includes(index);
}

export function slideCountInSegment(
  state: Pick<NavState, "segmentSlideCounts">,
  index: number,
): number {
  return state.segmentSlideCounts[index] ?? 1;
}

function normalizeSubSlideDurationsMs(
  input: readonly (readonly number[])[] | undefined,
  segmentSlideCounts: readonly number[],
): readonly (readonly number[])[] | undefined {
  if (!input) return undefined;
  return segmentSlideCounts.map((subCount, i) => {
    const row = input[i];
    return Array.from({ length: subCount }, (_, sub) => {
      const val = row?.[sub];
      return val !== undefined && Number.isFinite(val) && val > 0 ? val : 0;
    });
  });
}

function pageDurationMs(state: NavState): number {
  const override = state.subSlideDurationsMs?.[state.index]?.[state.subIndex];
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return override;
  }
  return state.durationMs / slideCountInSegment(state, state.index);
}

export function createNavState(config: NavConfig = {}): NavState {
  const count = normalizeCount(config.count);
  const riddleIndices = normalizeRiddleIndices(config.riddleIndices, count);
  const index = clampIndex(config.index ?? 0, count);
  const segmentSlideCounts = normalizeSegmentSlideCounts(
    config.segmentSlideCounts,
    count,
  );
  const subIndex = Math.min(
    (segmentSlideCounts[index] ?? 1) - 1,
    Math.max(0, Math.trunc(config.subIndex ?? 0)),
  );
  const riddleRevealMs = normalizeNonNegative(
    config.riddleRevealMs,
    DEFAULT_RIDDLE_REVEAL_MS,
  );
  const riddleSubIndices = normalizeRiddleSubIndices(
    config.riddleSubIndices,
    count,
  );
  const subSlideDurationsMs = normalizeSubSlideDurationsMs(
    config.subSlideDurationsMs,
    segmentSlideCounts,
  );
  const isRiddle = isRiddleSlideAt(
    {
      riddleIndices,
      ...(riddleSubIndices !== undefined ? { riddleSubIndices } : {}),
    },
    index,
    subIndex,
  );
  return {
    index,
    subIndex,
    segmentSlideCounts,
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
    ...(riddleSubIndices !== undefined ? { riddleSubIndices } : {}),
    ...(subSlideDurationsMs !== undefined ? { subSlideDurationsMs } : {}),
  };
}

function enterSlide(state: NavState, index: number, subIndex = 0): NavState {
  const isRiddle = isRiddleSlideAt(state, index, subIndex);
  return {
    ...state,
    index,
    subIndex,
    elapsedMs: 0,
    riddlePhase: isRiddle ? "hidden" : "none",
    riddleRemainingMs: isRiddle ? state.riddleRevealMs : null,
  };
}

function moveTo(
  state: NavState,
  rawIndex: number,
  direction: "forward" | "backward" = "forward",
): NavState {
  if (!Number.isFinite(rawIndex)) return state;
  const index = clampIndex(rawIndex, state.count);
  if (index === state.index) return state;
  const subIndex =
    direction === "backward" ? slideCountInSegment(state, index) - 1 : 0;
  return enterSlide(state, index, subIndex);
}

/** Переход между слайдами одного музыкального сегмента (30 с делятся на них). */
function moveSub(state: NavState, rawSubIndex: number): NavState {
  const max = slideCountInSegment(state, state.index) - 1;
  const subIndex = Math.min(max, Math.max(0, Math.trunc(rawSubIndex)));
  if (subIndex === state.subIndex) return state;
  const isRiddle = isRiddleSlideAt(state, state.index, subIndex);
  return {
    ...state,
    subIndex,
    elapsedMs: 0,
    riddlePhase: isRiddle ? "hidden" : "none",
    riddleRemainingMs: isRiddle ? state.riddleRevealMs : null,
  };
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
  const subCount = slideCountInSegment(state, state.index);
  const pageMs = pageDurationMs(state);
  const elapsed = state.elapsedMs + deltaMs;
  if (elapsed < pageMs) {
    return { ...state, elapsedMs: elapsed };
  }
  if (state.subIndex < subCount - 1) {
    return moveSub(state, state.subIndex + 1);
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
  return enterSlide(state, state.index + 1, 0);
}

export function navReducer(state: NavState, action: NavAction): NavState {
  switch (action.type) {
    case "next":
      return state.subIndex < slideCountInSegment(state, state.index) - 1
        ? moveSub(state, state.subIndex + 1)
        : moveTo(state, state.index + 1);
    case "prev":
      return state.subIndex > 0
        ? moveSub(state, state.subIndex - 1)
        : moveTo(state, state.index - 1, "backward");
    case "goTo":
      if (action.subIndex !== undefined) {
        const idx = clampIndex(action.index, state.count);
        const maxSub = slideCountInSegment(state, idx) - 1;
        const sub = Math.min(maxSub, Math.max(0, Math.trunc(action.subIndex)));
        return enterSlide(state, idx, sub);
      }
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
    case "resumeAutoplay":
      if (state.mode === "autoplay" && !state.finished) return state;
      return {
        ...state,
        mode: "autoplay",
        paused: false,
        finished: false,
      };
    case "tick":
      return tick(state, action.deltaMs);
    default:
      return state;
  }
}

export function canGoNext(state: NavState): boolean {
  return (
    state.subIndex < slideCountInSegment(state, state.index) - 1 ||
    state.index < state.count - 1
  );
}

export function canGoPrev(state: NavState): boolean {
  return state.subIndex > 0 || state.index > 0;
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
