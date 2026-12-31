import { describe, expect, it } from "vitest";
import {
  announcerProps,
  canGoNext,
  canGoPrev,
  carouselProps,
  createNavState,
  DEFAULT_COUNT,
  DEFAULT_RIDDLE_REVEAL_MS,
  DEFAULT_SEGMENT_MS,
  INITIAL_WHEEL_STATE,
  isAutoplayAllowed,
  isAutoplayRunning,
  isEditableTarget,
  isFrozen,
  isRiddlePaused,
  type NavAction,
  type NavConfig,
  type NavState,
  navigationTexts,
  navReducer,
  normalizeWheelDelta,
  pauseButtonLabel,
  progressBarProps,
  pushWheel,
  resolveKey,
  resolvePointer,
  slideAnnouncement,
  slideProps,
  swipeDirection,
  tapZoneAt,
} from "../src/ui/navigation/index.ts";

const RIDDLES = [2, 5] as const;

function make(config: NavConfig = {}): NavState {
  return createNavState({ riddleIndices: RIDDLES, ...config });
}

function run(initial: NavState, ...actions: NavAction[]): NavState {
  return actions.reduce(navReducer, initial);
}

function tick(state: NavState, deltaMs: number): NavState {
  return navReducer(state, { type: "tick", deltaMs });
}

describe("navigation initial state", () => {
  it("has defaults for a 10-segment deck", () => {
    const state = createNavState();
    expect(state).toEqual({
      index: 0,
      subIndex: 0,
      segmentSlideCounts: Array.from({ length: DEFAULT_COUNT }, () => 1),
      count: DEFAULT_COUNT,
      mode: "autoplay",
      paused: false,
      autoplayEnabled: true,
      finished: false,
      riddlePhase: "none",
      riddleRemainingMs: null,
      elapsedMs: 0,
      durationMs: DEFAULT_SEGMENT_MS,
      riddleRevealMs: DEFAULT_RIDDLE_REVEAL_MS,
      riddleIndices: [],
    });
    expect(DEFAULT_COUNT).toBe(10);
    expect(DEFAULT_SEGMENT_MS).toBe(30_000);
    expect(DEFAULT_RIDDLE_REVEAL_MS).toBe(15_000);
  });

  it("clamps and normalizes config values", () => {
    expect(createNavState({ index: 99 }).index).toBe(9);
    expect(createNavState({ index: -5 }).index).toBe(0);
    expect(createNavState({ index: Number.NaN }).index).toBe(0);
    expect(createNavState({ count: 0 }).count).toBe(1);
    expect(createNavState({ count: 3.9 }).count).toBe(3);
    expect(createNavState({ count: Number.NaN }).count).toBe(DEFAULT_COUNT);
    expect(createNavState({ durationMs: 0 }).durationMs).toBe(
      DEFAULT_SEGMENT_MS,
    );
    expect(createNavState({ durationMs: -10 }).durationMs).toBe(
      DEFAULT_SEGMENT_MS,
    );
    expect(createNavState({ riddleRevealMs: -1 }).riddleRevealMs).toBe(
      DEFAULT_RIDDLE_REVEAL_MS,
    );
    expect(createNavState({ riddleRevealMs: 0 }).riddleRevealMs).toBe(0);
  });

  it("starts on a riddle slide paused with reveal countdown", () => {
    const state = createNavState({
      index: 2,
      riddleIndices: [5, 2, 2, 99, -1],
    });
    expect(state.riddleIndices).toEqual([2, 5]);
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(15_000);
    expect(isRiddlePaused(state)).toBe(true);
    expect(isFrozen(state)).toBe(true);
    expect(isAutoplayRunning(state)).toBe(false);
  });

  it("respects explicit pause, explore and autoplay flags", () => {
    const paused = createNavState({ paused: true });
    expect(isFrozen(paused)).toBe(true);
    expect(isAutoplayRunning(paused)).toBe(false);

    const explore = createNavState({ mode: "explore" });
    expect(explore.mode).toBe("explore");
    expect(isFrozen(explore)).toBe(true);
    expect(isAutoplayRunning(explore)).toBe(false);

    const noAutoplay = createNavState({ autoplayEnabled: false });
    expect(isAutoplayRunning(noAutoplay)).toBe(false);
    expect(isFrozen(noAutoplay)).toBe(false);
  });

  it("explore riddle is hidden but not a riddle pause", () => {
    const state = createNavState({ mode: "explore", riddleIndices: [2] });
    expect(state.riddlePhase).toBe("none");
    const onRiddle = createNavState({
      mode: "explore",
      index: 2,
      riddleIndices: [2],
    });
    expect(onRiddle.riddlePhase).toBe("hidden");
    expect(isRiddlePaused(onRiddle)).toBe(false);
    expect(isFrozen(onRiddle)).toBe(true);
  });
});

describe("navigation reducer transitions", () => {
  it("moves next, prev, first, last and goTo", () => {
    let state = make();
    state = run(state, { type: "next" });
    expect(state.index).toBe(1);
    state = run(state, { type: "last" });
    expect(state.index).toBe(9);
    state = run(state, { type: "prev" });
    expect(state.index).toBe(8);
    state = run(state, { type: "first" });
    expect(state.index).toBe(0);
    state = run(state, { type: "goTo", index: 4 });
    expect(state.index).toBe(4);
  });

  it("clamps goTo and is a no-op at boundaries", () => {
    const first = make({ index: 0 });
    expect(run(first, { type: "prev" })).toBe(first);
    expect(run(first, { type: "first" })).toBe(first);
    expect(run(first, { type: "goTo", index: -3 })).toBe(first);

    const last = make({ index: 9 });
    expect(run(last, { type: "next" })).toBe(last);
    expect(run(last, { type: "last" })).toBe(last);
    expect(run(last, { type: "goTo", index: 42 })).toBe(last);

    const middle = make({ index: 4 });
    expect(run(middle, { type: "goTo", index: 4 })).toBe(middle);
    expect(run(middle, { type: "goTo", index: Number.NaN })).toBe(middle);
    expect(run(middle, { type: "goTo", index: 99 }).index).toBe(9);
    expect(run(middle, { type: "goTo", index: -1 }).index).toBe(0);
  });

  it("resets segment timer on slide change and keeps pause state", () => {
    let state = make({ index: 1 });
    state = tick(state, 5_000);
    expect(state.elapsedMs).toBe(5_000);
    state = navReducer(state, { type: "togglePause" });
    expect(state.paused).toBe(true);
    state = navReducer(state, { type: "next" });
    expect(state.index).toBe(2);
    expect(state.elapsedMs).toBe(0);
    expect(state.paused).toBe(true);
  });

  it("does not reset timer when target index equals current", () => {
    const state = tick(make({ index: 1 }), 1_000);
    const same = navReducer(state, { type: "goTo", index: 1 });
    expect(same).toBe(state);
    expect(same.elapsedMs).toBe(1_000);
  });

  it("enters and leaves riddle phase when navigating", () => {
    let state = make({ index: 1 });
    state = navReducer(state, { type: "next" });
    expect(state.index).toBe(2);
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(15_000);
    expect(isFrozen(state)).toBe(true);

    state = navReducer(state, { type: "next" });
    expect(state.index).toBe(3);
    expect(state.riddlePhase).toBe("none");
    expect(state.riddleRemainingMs).toBeNull();
    expect(isFrozen(state)).toBe(false);

    state = navReducer(state, { type: "goTo", index: 5 });
    expect(state.riddlePhase).toBe("hidden");
  });

  it("togglePause and setPaused update pause state", () => {
    let state = make();
    state = navReducer(state, { type: "togglePause" });
    expect(state.paused).toBe(true);
    const paused = navReducer(state, { type: "setPaused", paused: true });
    expect(paused).toBe(state);
    state = navReducer(state, { type: "setPaused", paused: false });
    expect(state.paused).toBe(false);
    state = navReducer(state, { type: "togglePause" });
    expect(state.paused).toBe(true);
  });

  it("revealRiddle reveals only a hidden riddle", () => {
    const normal = make({ index: 0 });
    expect(navReducer(normal, { type: "revealRiddle" })).toBe(normal);
    let state = make({ index: 2 });
    state = navReducer(state, { type: "revealRiddle" });
    expect(state.riddlePhase).toBe("revealed");
    expect(state.riddleRemainingMs).toBeNull();
    expect(isFrozen(state)).toBe(false);
    expect(navReducer(state, { type: "revealRiddle" })).toBe(state);
  });

  it("enterExplore is idempotent", () => {
    let state = make({ index: 3 });
    state = navReducer(state, { type: "enterExplore" });
    expect(state.mode).toBe("explore");
    expect(navReducer(state, { type: "enterExplore" })).toBe(state);
  });

  it("is pure and never mutates frozen state", () => {
    const indices = Object.freeze([2, 5]);
    const initial = Object.freeze(
      createNavState({ riddleIndices: indices, index: 1 }),
    );
    const snapshot = { ...initial };
    const next = navReducer(initial, { type: "next" });
    expect(next).not.toBe(initial);
    expect(initial).toEqual(snapshot);
    expect(initial.index).toBe(1);
    expect(initial.riddlePhase).toBe("none");
    expect(navReducer(initial, { type: "tick", deltaMs: 1000 })).not.toBe(
      initial,
    );
    expect(initial.elapsedMs).toBe(0);
  });

  it("selectors reflect boundaries", () => {
    expect(canGoPrev(make({ index: 0 }))).toBe(false);
    expect(canGoNext(make({ index: 0 }))).toBe(true);
    expect(canGoPrev(make({ index: 9 }))).toBe(true);
    expect(canGoNext(make({ index: 9 }))).toBe(false);
    expect(canGoPrev(make({ count: 1 }))).toBe(false);
    expect(canGoNext(make({ count: 1 }))).toBe(false);
  });
});

describe("autoplay timer", () => {
  it("advances after 30 seconds when playing", () => {
    let state = make();
    state = tick(state, 29_999);
    expect(state.index).toBe(0);
    expect(state.elapsedMs).toBe(29_999);
    state = tick(state, 1);
    expect(state.index).toBe(1);
    expect(state.elapsedMs).toBe(0);
  });

  it("ignores non-positive and non-finite ticks", () => {
    const state = tick(make(), 1_000);
    expect(tick(state, 0)).toBe(state);
    expect(tick(state, -100)).toBe(state);
    expect(tick(state, Number.NaN)).toBe(state);
    expect(tick(state, Number.POSITIVE_INFINITY)).toBe(state);
  });

  it("freezes while paused and resumes from the same elapsed time", () => {
    let state = tick(make(), 10_000);
    state = navReducer(state, { type: "togglePause" });
    expect(tick(state, 30_000)).toBe(state);
    state = navReducer(state, { type: "togglePause" });
    state = tick(state, 5_000);
    expect(state.index).toBe(0);
    expect(state.elapsedMs).toBe(15_000);
    state = tick(state, 15_000);
    expect(state.index).toBe(1);
  });

  it("does not advance when autoplay is disabled or in explore", () => {
    const disabled = make({ autoplayEnabled: false });
    expect(tick(disabled, 30_000)).toBe(disabled);
    const explore = make({ mode: "explore" });
    expect(tick(explore, 30_000)).toBe(explore);
  });

  it("advances at most one slide per tick", () => {
    const state = tick(make(), 90_000);
    expect(state.index).toBe(1);
    expect(state.elapsedMs).toBe(0);
  });

  it("stops at the finale and switches to explore", () => {
    let state = make({ index: 9 });
    state = tick(state, 29_999);
    expect(state.finished).toBe(false);
    state = tick(state, 1);
    expect(state.finished).toBe(true);
    expect(state.mode).toBe("explore");
    expect(state.index).toBe(9);
    expect(state.elapsedMs).toBe(30_000);
    expect(isFrozen(state)).toBe(true);
    expect(isAutoplayRunning(state)).toBe(false);
    expect(tick(state, 30_000)).toBe(state);
  });

  it("plays all 10 segments to completion", () => {
    let state = createNavState();
    for (let step = 0; step < 9; step += 1) {
      state = tick(state, 30_000);
      expect(state.index).toBe(step + 1);
      expect(state.finished).toBe(false);
    }
    state = tick(state, 30_000);
    expect(state.finished).toBe(true);
    expect(state.mode).toBe("explore");
  });

  it("walks through riddle segments with reveal pauses", () => {
    let state = make();
    let guard = 0;
    while (!state.finished && guard < 40) {
      guard += 1;
      if (state.riddlePhase === "hidden") {
        state = tick(state, 15_000);
        expect(state.riddlePhase).toBe("revealed");
      } else {
        state = tick(state, 30_000);
      }
    }
    expect(state.finished).toBe(true);
    expect(state.mode).toBe("explore");
    expect(state.index).toBe(9);
    expect(state.riddlePhase).toBe("none");
  });

  it("keeps finished review manual after navigating back", () => {
    let state = tick(make({ index: 9 }), 30_000);
    state = navReducer(state, { type: "prev" });
    expect(state.index).toBe(8);
    expect(state.finished).toBe(true);
    expect(state.mode).toBe("explore");
    expect(tick(state, 30_000)).toBe(state);
  });
});

describe("riddle pause", () => {
  it("pauses slides and counts down while entering a riddle segment", () => {
    let state = tick(make({ index: 1 }), 30_000);
    expect(state.index).toBe(2);
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(15_000);
    expect(state.elapsedMs).toBe(0);
    expect(isRiddlePaused(state)).toBe(true);
    expect(isFrozen(state)).toBe(true);
    expect(isAutoplayRunning(state)).toBe(false);

    state = tick(state, 5_000);
    expect(state.riddleRemainingMs).toBe(10_000);
    expect(state.elapsedMs).toBe(0);
    expect(state.index).toBe(2);
  });

  it("reveals by timer after 15 seconds and resumes segment", () => {
    let state = make({ index: 2 });
    state = tick(state, 14_999);
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(1);
    state = tick(state, 1);
    expect(state.riddlePhase).toBe("revealed");
    expect(state.riddleRemainingMs).toBeNull();
    expect(state.elapsedMs).toBe(0);
    expect(isFrozen(state)).toBe(false);
    expect(isAutoplayRunning(state)).toBe(true);

    state = tick(state, 30_000);
    expect(state.index).toBe(3);
  });

  it("drops countdown overshoot when revealing", () => {
    const state = tick(make({ index: 2 }), 20_000);
    expect(state.riddlePhase).toBe("revealed");
    expect(state.elapsedMs).toBe(0);
    expect(state.index).toBe(2);
  });

  it("reveals early by tap action and resumes", () => {
    let state = tick(make({ index: 2 }), 5_000);
    state = navReducer(state, { type: "revealRiddle" });
    expect(state.riddlePhase).toBe("revealed");
    expect(isAutoplayRunning(state)).toBe(true);
    state = tick(state, 1_000);
    expect(state.elapsedMs).toBe(1_000);
    expect(state.riddleRemainingMs).toBeNull();
  });

  it("stays frozen under user pause during and after riddle", () => {
    let state = navReducer(make({ index: 2 }), { type: "togglePause" });
    state = tick(state, 5_000);
    expect(state.riddleRemainingMs).toBe(15_000);
    state = navReducer(state, { type: "revealRiddle" });
    expect(state.riddlePhase).toBe("revealed");
    expect(state.paused).toBe(true);
    expect(isFrozen(state)).toBe(true);
    expect(tick(state, 5_000)).toBe(state);
    state = navReducer(state, { type: "togglePause" });
    expect(isAutoplayRunning(state)).toBe(true);
  });

  it("reveals immediately on first tick when reveal delay is zero", () => {
    let state = make({ index: 2, riddleRevealMs: 0 });
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(0);
    state = tick(state, 1);
    expect(state.riddlePhase).toBe("revealed");
  });

  it("does not auto-reveal in explore but tap reveal works", () => {
    let state = make({ mode: "explore", index: 2 });
    const frozen = tick(state, 30_000);
    expect(frozen).toBe(state);
    expect(frozen.riddlePhase).toBe("hidden");
    state = navReducer(state, { type: "revealRiddle" });
    expect(state.riddlePhase).toBe("revealed");
    expect(state.mode).toBe("explore");
  });

  it("entering explore during a hidden riddle stops the countdown", () => {
    let state = tick(make({ index: 2 }), 3_000);
    state = navReducer(state, { type: "enterExplore" });
    expect(state.riddleRemainingMs).toBe(12_000);
    expect(isRiddlePaused(state)).toBe(false);
    expect(isFrozen(state)).toBe(true);
    expect(tick(state, 3_000)).toBe(state);
  });
});

describe("explore mode", () => {
  it("allows jumping to any slide from an overlay table of contents", () => {
    let state = make();
    state = navReducer(state, { type: "enterExplore" });
    state = run(
      state,
      { type: "goTo", index: 7 },
      { type: "first" },
      { type: "goTo", index: 3 },
      { type: "last" },
      { type: "goTo", index: 4 },
    );
    expect(state.index).toBe(4);
    expect(state.mode).toBe("explore");
    expect(state.riddlePhase).toBe("none");
  });

  it("goTo to a riddle in explore sets hidden without auto-reveal", () => {
    let state = run(make({ mode: "explore" }), {
      type: "goTo",
      index: 5,
    });
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(15_000);
    state = tick(state, 15_000);
    expect(state.riddlePhase).toBe("hidden");
  });

  it("isAutoplayAllowed respects reduced motion option", () => {
    expect(isAutoplayAllowed({})).toBe(true);
    expect(isAutoplayAllowed({ reducedMotion: false })).toBe(true);
    expect(isAutoplayAllowed({ reducedMotion: true })).toBe(false);
    expect(
      isAutoplayAllowed({
        reducedMotion: true,
        autoplayWithReducedMotion: true,
      }),
    ).toBe(true);
  });
});

describe("keyboard", () => {
  it("maps navigation keys to actions", () => {
    const action = (key: string): NavAction | null => {
      const intent = resolveKey(key, "autoplay");
      return intent?.kind === "action" ? intent.action : null;
    };
    expect(action("ArrowLeft")).toEqual({ type: "prev" });
    expect(action("PageUp")).toEqual({ type: "prev" });
    expect(action("ArrowRight")).toEqual({ type: "next" });
    expect(action("PageDown")).toEqual({ type: "next" });
    expect(action(" ")).toEqual({ type: "togglePause" });
    expect(action("Spacebar")).toEqual({ type: "togglePause" });
    expect(action("Home")).toEqual({ type: "first" });
    expect(action("End")).toEqual({ type: "last" });
    expect(action("Enter")).toBeNull();
    // A stray Esc in autoplay must not open any menu; it only exits explore.
    expect(resolveKey("Escape", "autoplay")).toBeNull();
    expect(resolveKey("Escape", "explore")).toEqual({ kind: "exit" });
    expect(resolveKey("Esc", "explore")).toEqual({ kind: "exit" });
  });

  it("detects editable targets", () => {
    expect(isEditableTarget("INPUT")).toBe(true);
    expect(isEditableTarget("textarea")).toBe(true);
    expect(isEditableTarget("SELECT")).toBe(true);
    expect(isEditableTarget("DIV")).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget("DIV", true)).toBe(true);
    expect(isEditableTarget("BUTTON", true)).toBe(true);
  });
});

describe("tap zones and swipes", () => {
  it("splits width into three zones", () => {
    expect(tapZoneAt(0, 300)).toBe("prev");
    expect(tapZoneAt(99.9, 300)).toBe("prev");
    expect(tapZoneAt(100, 300)).toBe("center");
    expect(tapZoneAt(150, 300)).toBe("center");
    expect(tapZoneAt(200, 300)).toBe("center");
    expect(tapZoneAt(200.1, 300)).toBe("next");
    expect(tapZoneAt(300, 300)).toBe("next");
    expect(tapZoneAt(-5, 300)).toBe("prev");
    expect(tapZoneAt(10, 0)).toBeNull();
    expect(tapZoneAt(10, -300)).toBeNull();
    expect(tapZoneAt(Number.NaN, 300)).toBeNull();
    expect(tapZoneAt(10, Number.NaN)).toBeNull();
  });

  it("classifies horizontal swipes with threshold and dominance", () => {
    expect(swipeDirection(-48, 0)).toBe("next");
    expect(swipeDirection(-47.9, 0)).toBeNull();
    expect(swipeDirection(48, 0)).toBe("prev");
    expect(swipeDirection(-100, 20)).toBe("next");
    expect(swipeDirection(-100, 90)).toBeNull();
    expect(swipeDirection(-120, 100)).toBeNull();
    expect(swipeDirection(-120, 99)).toBe("next");
    expect(swipeDirection(0, 200)).toBeNull();
    expect(swipeDirection(Number.NaN, 0)).toBeNull();
    expect(swipeDirection(-31, 0, { thresholdPx: 30 })).toBe("next");
    expect(swipeDirection(-60, 20, { dominance: 4 })).toBeNull();
  });

  it("resolves taps by zone and ignores small movement within slop", () => {
    const start = { pointerId: 1, x: 260, y: 500 };
    const tap = resolvePointer(start, { pointerId: 1, x: 262, y: 505 }, 300);
    expect(tap).toEqual({
      kind: "tap",
      zone: "next",
      action: { type: "next" },
    });
    expect(
      resolvePointer(
        { pointerId: 1, x: 50, y: 500 },
        { pointerId: 1, x: 50, y: 500 },
        300,
      ),
    ).toEqual({ kind: "tap", zone: "prev", action: { type: "prev" } });
    expect(
      resolvePointer(
        { pointerId: 1, x: 150, y: 500 },
        { pointerId: 1, x: 150, y: 500 },
        300,
      ),
    ).toEqual({
      kind: "tap",
      zone: "center",
      action: { type: "togglePause" },
    });
    expect(
      resolvePointer(
        { pointerId: 1, x: 150, y: 500 },
        { pointerId: 1, x: 161, y: 500 },
        300,
      ),
    ).toEqual({ kind: "none" });
  });

  it("resolves swipe before tap zones and ignores pointer mismatch", () => {
    const swipe = resolvePointer(
      { pointerId: 1, x: 90, y: 500 },
      { pointerId: 1, x: 30, y: 505 },
      300,
    );
    expect(swipe).toEqual({
      kind: "swipe",
      direction: "next",
      action: { type: "next" },
    });
    expect(
      resolvePointer(
        { pointerId: 1, x: 200, y: 500 },
        { pointerId: 1, x: 270, y: 500 },
        300,
      ),
    ).toEqual({
      kind: "swipe",
      direction: "prev",
      action: { type: "prev" },
    });
    expect(
      resolvePointer(
        { pointerId: 1, x: 90, y: 500 },
        { pointerId: 2, x: 30, y: 500 },
        300,
      ),
    ).toEqual({ kind: "none" });
    expect(
      resolvePointer(
        { pointerId: 1, x: 90, y: 500 },
        { pointerId: 1, x: 30, y: 500 },
        0,
      ),
    ).toEqual({
      kind: "swipe",
      direction: "next",
      action: { type: "next" },
    });
    expect(
      resolvePointer(
        { pointerId: 1, x: 90, y: 500 },
        { pointerId: 1, x: 90, y: 500 },
        0,
      ),
    ).toEqual({ kind: "none" });
  });
});

describe("wheel accumulator", () => {
  it("normalizes delta modes", () => {
    expect(normalizeWheelDelta(45)).toBe(45);
    expect(normalizeWheelDelta(45, 0)).toBe(45);
    expect(normalizeWheelDelta(3, 1)).toBe(48);
    expect(normalizeWheelDelta(2, 2)).toBe(1600);
    expect(normalizeWheelDelta(Number.NaN, 0)).toBe(0);
  });

  it("accumulates small deltas and fires once threshold is reached", () => {
    let state = INITIAL_WHEEL_STATE;
    let result = pushWheel(state, 40, 100);
    expect(result.action).toBeNull();
    expect(result.state.accumulated).toBe(40);
    state = result.state;
    result = pushWheel(state, 39, 200);
    expect(result.action).toBeNull();
    expect(result.state.accumulated).toBe(79);
    result = pushWheel(result.state, -60, 300);
    expect(result.action).toBeNull();
    expect(result.state.accumulated).toBe(-60);
    result = pushWheel(result.state, -20, 400);
    expect(result.action).toBe("prev");
    expect(result.state).toEqual({ accumulated: 0, cooldownUntil: 1100 });
  });

  it("emits next on positive threshold and blocks during cooldown", () => {
    const fired = pushWheel(INITIAL_WHEEL_STATE, 80, 1000);
    expect(fired.action).toBe("next");
    expect(fired.state).toEqual({ accumulated: 0, cooldownUntil: 1700 });
    expect(pushWheel(fired.state, 120, 1699)).toEqual({
      state: fired.state,
      action: null,
    });
    expect(pushWheel(fired.state, 120, 1700).action).toBe("next");
  });

  it("ignores zero and non-finite deltas and supports custom options", () => {
    const state = { accumulated: 10, cooldownUntil: 0 };
    expect(pushWheel(state, 0, 10)).toEqual({ state, action: null });
    expect(pushWheel(state, Number.NaN, 10)).toEqual({ state, action: null });
    const result = pushWheel(INITIAL_WHEEL_STATE, 30, 50, {
      thresholdPx: 30,
      cooldownMs: 200,
    });
    expect(result.action).toBe("next");
    expect(result.state.cooldownUntil).toBe(250);
  });

  it("reset accumulator when direction flips while under threshold", () => {
    const first = pushWheel(INITIAL_WHEEL_STATE, 70, 0);
    const second = pushWheel(first.state, -70, 10);
    expect(second.action).toBeNull();
    expect(second.state.accumulated).toBe(-70);
  });
});

describe("accessibility helpers and Russian labels", () => {
  it("returns carousel, slide and announcer ARIA props", () => {
    expect(carouselProps()).toEqual({
      role: "region",
      "aria-roledescription": "карусель",
      "aria-label": "Колода итогов года",
    });
    expect(carouselProps("Итоги чата")["aria-label"]).toBe("Итоги чата");
    expect(slideProps(2, 10, "Глава I")).toEqual({
      role: "group",
      "aria-roledescription": "слайд",
      "aria-label": "Слайд 3 из 10: Глава I",
    });
    expect(slideProps(0, 10)["aria-label"]).toBe("Слайд 1 из 10");
    expect(announcerProps()).toEqual({
      role: "status",
      "aria-live": "polite",
      "aria-atomic": "true",
    });
  });

  it("provides segment progress semantics", () => {
    expect(progressBarProps({ elapsedMs: 7_500, durationMs: 30_000 })).toEqual({
      role: "progressbar",
      "aria-label": "Прогресс сегмента",
      "aria-valuemin": 0,
      "aria-valuemax": 30_000,
      "aria-valuenow": 7_500,
      "aria-valuetext": "8 с из 30 с",
    });
    expect(
      progressBarProps({ elapsedMs: 99_000, durationMs: 0 })["aria-valuenow"],
    ).toBe(1);
    expect(
      progressBarProps({ elapsedMs: -10, durationMs: 30_000 })["aria-valuenow"],
    ).toBe(0);
  });

  it("builds announcer text for playback states", () => {
    const base = make({ index: 0 });
    expect(slideAnnouncement(base, "Пролог")).toBe("Слайд 1 из 10: Пролог");
    expect(slideAnnouncement(base)).toBe("Слайд 1 из 10");
    expect(slideAnnouncement(run(base, { type: "togglePause" }))).toBe(
      "Слайд 1 из 10. Пауза.",
    );
    expect(slideAnnouncement(make({ index: 2, riddleRevealMs: 8_400 }))).toBe(
      "Слайд 3 из 10. Загадка: слайды и музыка на паузе. Ответ откроется через 9 с.",
    );
    expect(slideAnnouncement(tick(make({ index: 9 }), 30_000))).toBe(
      "Слайд 10 из 10. Колода завершена.",
    );
    expect(slideAnnouncement(make({ mode: "explore" }))).toBe(
      "Слайд 1 из 10. Пауза.",
    );
  });

  it("builds pause button labels", () => {
    expect(pauseButtonLabel(make())).toBe("Пауза");
    expect(pauseButtonLabel(make({ paused: true }))).toBe("Продолжить");
    expect(pauseButtonLabel(tick(make({ index: 9 }), 30_000))).toBe(
      "Колода завершена",
    );
    expect(pauseButtonLabel(make({ index: 2 }))).toBe(
      "Загадка: слайды и музыка на паузе: Ответ откроется через 15 с",
    );
  });

  it("keeps Russian UI strings in the labels module", () => {
    expect(navigationTexts.previous).toBe("Предыдущий слайд");
    expect(navigationTexts.next).toBe("Следующий слайд");
    expect(navigationTexts.toc).toBe("Оглавление");
    expect(navigationTexts.exit).toBe("Выйти из колоды");
    expect(navigationTexts.slideOf(2, 10, "Глава")).toBe(
      "Слайд 2 из 10: Глава",
    );
  });
});

describe("multi-slide segments for DM rubrics", () => {
  it("steps through sub-slides without changing segment counter and splits 30s budget", () => {
    let state = createNavState({
      count: 10,
      segmentSlideCounts: [2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    });
    expect(state.index).toBe(0);
    expect(state.subIndex).toBe(0);
    state = navReducer(state, { type: "tick", deltaMs: 15_000 });
    expect(state.index).toBe(0);
    expect(state.subIndex).toBe(1);
    expect(state.elapsedMs).toBe(0);
    state = navReducer(state, { type: "next" });
    expect(state.index).toBe(1);
    expect(state.subIndex).toBe(0);
    state = navReducer(state, { type: "prev" });
    expect(state.index).toBe(0);
    expect(state.subIndex).toBe(1);
    expect(canGoNext(state)).toBe(true);
    expect(canGoPrev(state)).toBe(true);
  });

  it("keeps default behaviour when segmentSlideCounts is omitted", () => {
    let state = createNavState();
    state = navReducer(state, { type: "next" });
    expect(state.index).toBe(1);
    expect(state.subIndex).toBe(0);
    expect(canGoNext(state)).toBe(true);
  });

  it("uses subSlideDurationsMs per beat for content-weighted pacing", () => {
    let state = createNavState({
      count: 2,
      segmentSlideCounts: [2, 1],
      subSlideDurationsMs: [[6_000, 14_000], [10_000]],
    });
    state = tick(state, 5_999);
    expect(state.subIndex).toBe(0);
    state = tick(state, 1);
    expect(state.subIndex).toBe(1);
    state = tick(state, 13_999);
    expect(state.index).toBe(0);
    expect(state.subIndex).toBe(1);
    state = tick(state, 1);
    expect(state.index).toBe(1);
    expect(state.subIndex).toBe(0);
  });
});
