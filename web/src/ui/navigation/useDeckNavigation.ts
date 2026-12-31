import { useEffect, useLayoutEffect, useReducer, useRef } from "preact/hooks";
import { slideAnnouncement } from "./a11y.ts";
import {
  DEFAULT_TICK_MS,
  INITIAL_WHEEL_STATE,
  isEditableTarget,
  normalizeWheelDelta,
  type PointerSample,
  pushWheel,
  resolveKey,
  resolvePointer,
  type WheelState,
} from "./gestures.ts";
import {
  canGoNext,
  canGoPrev,
  createNavState,
  DEFAULT_COUNT,
  DEFAULT_RIDDLE_REVEAL_MS,
  DEFAULT_SEGMENT_MS,
  isAutoplayAllowed,
  isAutoplayRunning,
  isFrozen,
  isRiddlePaused,
  type NavAction,
  type NavMode,
  type NavState,
  navReducer,
} from "./machine.ts";

export interface DeckNavigationOptions {
  count?: number;
  segmentSlideCounts?: readonly number[];
  riddleIndices?: readonly number[];
  riddleSubIndices?: readonly (readonly number[])[];
  subSlideDurationsMs?: readonly (readonly number[])[];
  segmentDurationMs?: number;
  riddleRevealMs?: number;
  tickMs?: number;
  reducedMotion?: boolean;
  autoplayWithReducedMotion?: boolean;
  initialIndex?: number;
  initialMode?: NavMode;
  initialPaused?: boolean;
  swipeThresholdPx?: number;
  tapSlopPx?: number;
  wheelThresholdPx?: number;
  wheelCooldownMs?: number;
  listenOnWindow?: boolean;
  getSlideTitle?: (index: number, subIndex?: number) => string | null;
  now?: () => number;
  onPauseChange?: (frozen: boolean) => void;
  onSlideChange?: (index: number, state: NavState) => void;
  onExplore?: (state: NavState) => void;
  onExit?: (state: NavState) => void;
  onOpenToc?: (state: NavState) => void;
}

export interface DeckNavigationHandlers {
  onKeyDown: (event: KeyboardEvent) => void;
  onPointerDown: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onPointerCancel: (event: PointerEvent) => void;
  onWheel: (event: WheelEvent) => void;
}

export interface DeckNavigation {
  state: NavState;
  dispatch: (action: NavAction) => void;
  next: () => void;
  prev: () => void;
  goTo: (index: number) => void;
  goToSlide: (index: number, subIndex: number) => void;
  resumeAutoplay: () => void;
  first: () => void;
  last: () => void;
  togglePause: () => void;
  setPaused: (paused: boolean) => void;
  revealRiddle: () => void;
  enterExplore: () => void;
  exit: () => void;
  openToc: () => void;
  canPrev: boolean;
  canNext: boolean;
  frozen: boolean;
  playing: boolean;
  riddlePaused: boolean;
  announcerText: string;
  handlers: DeckNavigationHandlers;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  const element = target as Element | null;
  if (!element || typeof element.closest !== "function") return false;
  return (
    element.closest(
      "button, a, input, textarea, select, option, label, [role='button'], [data-nav-ignore]",
    ) !== null
  );
}

export function useDeckNavigation(
  options: DeckNavigationOptions = {},
): DeckNavigation {
  const autoplayAllowed = isAutoplayAllowed({
    reducedMotion: options.reducedMotion,
    autoplayWithReducedMotion: options.autoplayWithReducedMotion,
  });
  const initialStateRef = useRef<NavState | null>(null);
  if (initialStateRef.current === null) {
    initialStateRef.current = createNavState({
      count: options.count ?? DEFAULT_COUNT,
      ...(options.segmentSlideCounts
        ? { segmentSlideCounts: options.segmentSlideCounts }
        : {}),
      riddleIndices: options.riddleIndices ?? [],
      ...(options.riddleSubIndices !== undefined
        ? { riddleSubIndices: options.riddleSubIndices }
        : {}),
      ...(options.subSlideDurationsMs !== undefined
        ? { subSlideDurationsMs: options.subSlideDurationsMs }
        : {}),
      durationMs: options.segmentDurationMs ?? DEFAULT_SEGMENT_MS,
      riddleRevealMs: options.riddleRevealMs ?? DEFAULT_RIDDLE_REVEAL_MS,
      index: options.initialIndex ?? 0,
      mode: options.initialMode ?? "autoplay",
      paused: options.initialPaused ?? !autoplayAllowed,
      autoplayEnabled: autoplayAllowed,
    });
  }
  const [state, dispatch] = useReducer(navReducer, initialStateRef.current);

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const stateRef = useRef(state);
  stateRef.current = state;
  const clockRef = useRef(options.now ?? Date.now);
  clockRef.current = options.now ?? Date.now;

  const frozen = isFrozen(state);

  useEffect(() => {
    optionsRef.current.onPauseChange?.(frozen);
  }, [frozen]);

  useEffect(() => {
    optionsRef.current.onSlideChange?.(state.index, stateRef.current);
  }, [state.index, state.subIndex]);

  const previousModeRef = useRef(state.mode);
  useEffect(() => {
    const previous = previousModeRef.current;
    previousModeRef.current = state.mode;
    if (previous !== "explore" && state.mode === "explore") {
      optionsRef.current.onExplore?.(stateRef.current);
    }
  }, [state.mode]);

  const running = isAutoplayRunning(state);
  const riddleWaiting =
    state.mode === "autoplay" &&
    state.autoplayEnabled &&
    !state.paused &&
    !state.finished &&
    state.riddlePhase === "hidden";
  const tickMs = Math.max(16, options.tickMs ?? DEFAULT_TICK_MS);
  useEffect(() => {
    if (!running && !riddleWaiting) return;
    let last = clockRef.current();
    const timer = setInterval(() => {
      const current = clockRef.current();
      const delta = current - last;
      last = current;
      if (delta > 0) dispatch({ type: "tick", deltaMs: delta });
    }, tickMs);
    return () => clearInterval(timer);
  }, [running, riddleWaiting, tickMs]);

  const gestureRef = useRef<{
    start: PointerSample;
    width: number;
    left: number;
  } | null>(null);
  const wheelRef = useRef<WheelState>(INITIAL_WHEEL_STATE);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});

  function handleKeyDown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      isEditableTarget(
        target?.tagName ?? null,
        target?.isContentEditable === true,
      )
    ) {
      return;
    }
    const current = stateRef.current;
    const intent = resolveKey(event.key, current.mode);
    if (!intent) return;
    event.preventDefault();
    if (intent.kind === "action") {
      dispatch(intent.action);
    } else if (intent.kind === "explore") {
      dispatch({ type: "enterExplore" });
    } else {
      optionsRef.current.onExit?.(current);
      dispatch({ type: "resumeAutoplay" });
    }
  }
  keyHandlerRef.current = handleKeyDown;

  const listenOnWindow = options.listenOnWindow ?? true;
  // Слушатель вешается синхронно с коммитом DOM: клавиша, нажатая в первый кадр
  // колоды, не должна теряться, пока отрисовка тяжёлых слоёв догоняет ввод.
  useLayoutEffect(() => {
    if (!listenOnWindow || typeof window === "undefined") return;
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [listenOnWindow]);

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    if (isInteractiveTarget(event.target)) return;
    const element = event.currentTarget as HTMLElement | null;
    const rect = element ? element.getBoundingClientRect() : null;
    const width = rect ? rect.width : 0;
    const left = rect ? rect.left : 0;
    const start: PointerSample = {
      pointerId: event.pointerId,
      x: event.clientX - left,
      y: event.clientY,
    };
    gestureRef.current = { start, width, left };
    if (element?.setPointerCapture) {
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // pointer capture is best-effort
      }
    }
  }

  function handlePointerUp(event: PointerEvent): void {
    const gesture = gestureRef.current;
    if (!gesture || gesture.start.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    const outcome = resolvePointer(
      gesture.start,
      {
        pointerId: event.pointerId,
        x: event.clientX - gesture.left,
        y: event.clientY,
      },
      gesture.width,
      {
        thresholdPx: options.swipeThresholdPx,
        tapSlopPx: options.tapSlopPx,
      },
    );
    if (outcome.kind !== "none") dispatch(outcome.action);
  }

  function handlePointerCancel(event: PointerEvent): void {
    if (gestureRef.current?.start.pointerId === event.pointerId) {
      gestureRef.current = null;
    }
  }

  function handleWheel(event: WheelEvent): void {
    if (event.ctrlKey) return;
    const result = pushWheel(
      wheelRef.current,
      normalizeWheelDelta(event.deltaY, event.deltaMode),
      clockRef.current(),
      {
        thresholdPx: options.wheelThresholdPx,
        cooldownMs: options.wheelCooldownMs,
      },
    );
    wheelRef.current = result.state;
    if (!result.action) return;
    event.preventDefault();
    dispatch({ type: result.action });
  }

  const handlers: DeckNavigationHandlers = {
    onKeyDown: handleKeyDown,
    onPointerDown: handlePointerDown,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
    onWheel: handleWheel,
  };

  return {
    state,
    dispatch,
    next: () => dispatch({ type: "next" }),
    prev: () => dispatch({ type: "prev" }),
    goTo: (index: number) => dispatch({ type: "goTo", index }),
    goToSlide: (index: number, subIndex: number) =>
      dispatch({ type: "goTo", index, subIndex }),
    resumeAutoplay: () => dispatch({ type: "resumeAutoplay" }),
    first: () => dispatch({ type: "first" }),
    last: () => dispatch({ type: "last" }),
    togglePause: () => dispatch({ type: "togglePause" }),
    setPaused: (paused: boolean) => dispatch({ type: "setPaused", paused }),
    revealRiddle: () => dispatch({ type: "revealRiddle" }),
    enterExplore: () => dispatch({ type: "enterExplore" }),
    exit: () => {
      optionsRef.current.onExit?.(stateRef.current);
      dispatch({ type: "resumeAutoplay" });
    },
    openToc: () => optionsRef.current.onOpenToc?.(stateRef.current),
    canPrev: canGoPrev(state),
    canNext: canGoNext(state),
    frozen,
    playing: running,
    riddlePaused: isRiddlePaused(state),
    announcerText: slideAnnouncement(
      state,
      options.getSlideTitle?.(state.index, state.subIndex) ?? null,
    ),
    handlers,
  };
}
