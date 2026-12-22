export type DegradationMode = "animated" | "static" | "css";

export interface QualityLevel {
  renderScale: number;
  octaves: number;
}

/** REPORT §6.1 ladder: renderScale 1→0.75→0.5, octaves 5→3→2, then static frame. */
export const QUALITY_LADDER: readonly QualityLevel[] = [
  { renderScale: 1, octaves: 5 },
  { renderScale: 0.75, octaves: 3 },
  { renderScale: 0.5, octaves: 2 },
];

export const PROBE_FRAMES = 30;
export const FRAME_BUDGET_MS = 28;
export const MAX_DPR = 1.5;

export interface DegradationState {
  mode: DegradationMode;
  qualityIndex: number;
  probeFrames: number;
  probeTotalMs: number;
  probing: boolean;
}

export type DegradationEvent =
  | { type: "frame"; durationMs: number }
  | { type: "context-lost" }
  | { type: "compile-failed" };

export interface DegradationTransition {
  state: DegradationState;
  changed: boolean;
  modeChanged: boolean;
  qualityChanged: boolean;
}

export function createDegradationState(input: {
  webgl: boolean;
  reducedMotion: boolean;
}): DegradationState {
  if (!input.webgl) {
    return {
      mode: "css",
      qualityIndex: 0,
      probeFrames: 0,
      probeTotalMs: 0,
      probing: false,
    };
  }
  if (input.reducedMotion) {
    return {
      mode: "static",
      qualityIndex: 0,
      probeFrames: 0,
      probeTotalMs: 0,
      probing: false,
    };
  }
  return {
    mode: "animated",
    qualityIndex: 0,
    probeFrames: 0,
    probeTotalMs: 0,
    probing: true,
  };
}

export function qualityOf(state: DegradationState): QualityLevel {
  return (
    QUALITY_LADDER[state.qualityIndex] ??
    QUALITY_LADDER[0] ?? {
      renderScale: 1,
      octaves: 5,
    }
  );
}

export function capDpr(dpr: number | undefined): number {
  if (dpr === undefined || !Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, MAX_DPR);
}

export function reduceDegradation(
  state: DegradationState,
  event: DegradationEvent,
): DegradationTransition {
  if (event.type === "context-lost" || event.type === "compile-failed") {
    if (state.mode === "css") {
      return {
        state,
        changed: false,
        modeChanged: false,
        qualityChanged: false,
      };
    }
    return {
      state: {
        mode: "css",
        qualityIndex: state.qualityIndex,
        probeFrames: 0,
        probeTotalMs: 0,
        probing: false,
      },
      changed: true,
      modeChanged: true,
      qualityChanged: false,
    };
  }

  if (state.mode !== "animated" || !state.probing) {
    return { state, changed: false, modeChanged: false, qualityChanged: false };
  }

  const duration =
    Number.isFinite(event.durationMs) && event.durationMs > 0
      ? event.durationMs
      : 0;
  const probeFrames = state.probeFrames + 1;
  const probeTotalMs = state.probeTotalMs + duration;

  if (probeFrames < PROBE_FRAMES) {
    return {
      state: { ...state, probeFrames, probeTotalMs },
      changed: false,
      modeChanged: false,
      qualityChanged: false,
    };
  }

  const average = probeTotalMs / PROBE_FRAMES;
  if (average <= FRAME_BUDGET_MS) {
    return {
      state: { ...state, probeFrames, probeTotalMs, probing: false },
      changed: false,
      modeChanged: false,
      qualityChanged: false,
    };
  }

  const nextQuality = state.qualityIndex + 1;
  if (nextQuality < QUALITY_LADDER.length) {
    return {
      state: {
        mode: "animated",
        qualityIndex: nextQuality,
        probeFrames: 0,
        probeTotalMs: 0,
        probing: true,
      },
      changed: true,
      modeChanged: false,
      qualityChanged: true,
    };
  }

  return {
    state: {
      mode: "static",
      qualityIndex: state.qualityIndex,
      probeFrames: 0,
      probeTotalMs: 0,
      probing: false,
    },
    changed: true,
    modeChanged: true,
    qualityChanged: false,
  };
}
