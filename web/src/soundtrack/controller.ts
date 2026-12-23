import type { ConfigFlags } from "@tgwrapped/contracts";
import {
  DEFAULT_CONFIG_FLAGS,
  type FetchLike,
  fetchConfig,
  fetchTrack,
  isAbortError,
  isPlayablePreviewUrl,
  SoundtrackApiError,
  type SoundtrackApiOptions,
} from "./api.ts";
import { DEFAULT_MUSIC_URL } from "./defaultMusic.ts";
import {
  buildSegmentQueue,
  MAX_SELECTED_TRACKS,
  type QueueEntry,
  SEGMENT_COUNT,
  SEGMENT_DURATION_MS,
  type SelectedTrack,
  type SoundtrackMode,
  sanitizeSelectedTracks,
} from "./selection.ts";

export type SoundtrackState =
  "error" | "idle" | "loading" | "paused" | "playing" | "ready" | "default";

export type SoundtrackAudioErrorListener = (event: Event) => void;

export interface SoundtrackAudio {
  src: string;
  loop: boolean;
  muted: boolean;
  preload: string;
  volume?: number;
  crossOrigin?: string | null;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: "error", listener: SoundtrackAudioErrorListener): void;
  removeEventListener(
    type: "error",
    listener: SoundtrackAudioErrorListener,
  ): void;
}

export interface SoundtrackSnapshot {
  state: SoundtrackState;
  config: ConfigFlags;
  configLoaded: boolean;
  soundtrackEnabled: boolean;
  mode: SoundtrackMode;
  queue: readonly QueueEntry[];
  selected: readonly SelectedTrack[];
  segmentIndex: number;
  segmentCount: number;
  segmentDurationMs: number;
  current: QueueEntry;
  currentTrack: SelectedTrack | null;
  progress: number;
  muted: boolean;
  volume: number;
  paused: boolean;
  ready: boolean;
  error: string | null;
}

export interface SoundtrackStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SoundtrackControllerOptions {
  fetch?: FetchLike | undefined;
  createAudio?: (() => SoundtrackAudio) | undefined;
  now?: (() => number) | undefined;
  storage?: SoundtrackStorage | null | undefined;
  createObjectUrl?: ((blob: Blob) => string) | undefined;
  revokeObjectUrl?: ((url: string) => void) | undefined;
  defaultMusicUrl?: string | undefined;
  segmentCount?: number | undefined;
  segmentDurationMs?: number | undefined;
  initialPrefetchTimeoutMs?: number | undefined;
  initialPrefetchCount?: number | undefined;
  prefetchConcurrency?: number | undefined;
  prefetchAhead?: number | undefined;
  tickMs?: number | undefined;
}

export interface SoundtrackPrepareOptions {
  timeoutMs?: number | undefined;
}

export interface SoundtrackSetSegmentOptions {
  checkConfig?: boolean | undefined;
}

export interface SoundtrackController {
  getSnapshot(): SoundtrackSnapshot;
  subscribe(listener: (snapshot: SoundtrackSnapshot) => void): () => void;
  refreshConfig(): Promise<ConfigFlags>;
  setDefaultMusicUrl(url: string): void;
  setDefaultMusicUrlForSegment(index: number, url: string): void;
  clearDefaultMusicUrls(): void;
  setTracks(tracks: readonly SelectedTrack[]): void;
  prepare(options?: SoundtrackPrepareOptions): Promise<void>;
  play(): boolean;
  pause(): void;
  resume(): void;
  togglePause(): void;
  setMuted(muted: boolean): void;
  toggleMute(): void;
  setVolume(volume: number): void;
  setSegment(index: number, options?: SoundtrackSetSegmentOptions): void;
  next(): void;
  dispose(): void;
}

type ReadyTrackResult = {
  status: "ready";
  mode: "blob" | "direct";
  url: string;
  objectUrl: string | null;
  directUrl: string;
};

type TrackLoadResult =
  ReadyTrackResult | { status: "failed"; reason: "api" | "no_preview" };

type ActiveSource =
  | {
      kind: "track";
      track: SelectedTrack;
      segmentIndex: number;
      result: ReadyTrackResult;
      directTried: boolean;
    }
  | { kind: "default" };

const DEFAULT_INITIAL_TIMEOUT_MS = 3500;
const DEFAULT_TICK_MS = 200;
const DEFAULT_CONCURRENCY = 2;
const DEFAULT_AHEAD = 2;
const DEFAULT_INITIAL_COUNT = 2;
export const VOLUME_STORAGE_KEY = "tgwrapped.volume";
export const DEFAULT_VOLUME = 0.8;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOLUME;
  return Math.min(1, Math.max(0, value));
}

function defaultStorage(): SoundtrackStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readStoredVolume(storage: SoundtrackStorage | null): number {
  if (!storage) return DEFAULT_VOLUME;
  try {
    const raw = storage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_VOLUME;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampVolume(parsed) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function normalizeInt(
  value: number | undefined,
  fallback: number,
  min: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.trunc(value));
}

function normalizeNonNegative(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

function isRunning(state: SoundtrackState): boolean {
  return state === "playing" || state === "default";
}

function defaultFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, init);
}

function defaultCreateObjectUrl(blob: Blob): string {
  if (typeof URL.createObjectURL !== "function") {
    throw new Error("object_url_unavailable");
  }
  return URL.createObjectURL(blob);
}

function defaultRevokeObjectUrl(url: string): void {
  if (typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

export function createSoundtrackController(
  options: SoundtrackControllerOptions = {},
): SoundtrackController {
  const rawFetch: FetchLike = options.fetch ?? defaultFetch;
  const createAudio = options.createAudio ?? (() => new Audio());
  const storage =
    options.storage === undefined ? defaultStorage() : options.storage;
  const now =
    options.now ??
    (() =>
      typeof performance !== "undefined" ? performance.now() : Date.now());
  const createObjectUrl = options.createObjectUrl ?? defaultCreateObjectUrl;
  const revokeObjectUrl = options.revokeObjectUrl ?? defaultRevokeObjectUrl;
  let defaultMusicUrl = options.defaultMusicUrl ?? DEFAULT_MUSIC_URL;
  const defaultMusicUrls = new Map<number, string>();
  const segmentCount = normalizeInt(options.segmentCount, SEGMENT_COUNT, 1);
  const segmentDurationMs = Math.max(
    1,
    normalizeNonNegative(options.segmentDurationMs, SEGMENT_DURATION_MS),
  );
  const initialPrefetchTimeoutMs = normalizeNonNegative(
    options.initialPrefetchTimeoutMs,
    DEFAULT_INITIAL_TIMEOUT_MS,
  );
  const initialPrefetchCount = normalizeInt(
    options.initialPrefetchCount,
    DEFAULT_INITIAL_COUNT,
    1,
  );
  const prefetchConcurrency = normalizeInt(
    options.prefetchConcurrency,
    DEFAULT_CONCURRENCY,
    1,
  );
  const prefetchAhead = normalizeInt(options.prefetchAhead, DEFAULT_AHEAD, 0);
  const tickMs = normalizeNonNegative(options.tickMs, DEFAULT_TICK_MS);

  const listeners = new Set<(snapshot: SoundtrackSnapshot) => void>();
  let disposed = false;
  let flags: ConfigFlags = { ...DEFAULT_CONFIG_FLAGS };
  let configLoaded = false;
  let configToken = 0;
  let selected: SelectedTrack[] = [];
  let state: SoundtrackState = "idle";
  let error: string | null = null;
  let ready = false;
  let segmentIndex = 0;
  let elapsedMs = 0;
  let clockStartedAt: number | null = null;
  let muted = false;
  let volume = readStoredVolume(storage);
  let audioContext: AudioContext | null = null;
  let gainNode: GainNode | null = null;
  let gainGraphFailed = false;
  let planEpoch = 0;
  let audio: SoundtrackAudio | null = null;
  let audioErrorHandler: SoundtrackAudioErrorListener | null = null;
  let currentAudioSrc: string | null = null;
  let activeSource: ActiveSource | null = null;
  const results = new Map<number, TrackLoadResult>();
  const inFlight = new Map<number, AbortController>();
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let prepareCancel: (() => void) | null = null;
  let preparePromise: Promise<void> | null = null;
  let playAttempt = 0;

  function soundtrackEnabled(): boolean {
    return flags.soundtrack && configLoaded;
  }

  function apiOptions(signal?: AbortSignal): SoundtrackApiOptions {
    return { fetch: rawFetch, signal };
  }

  function plannedEntry(index: number): QueueEntry {
    if (soundtrackEnabled() && index >= 0 && index < selected.length) {
      const track = selected[index];
      if (track) return { kind: "track", track };
    }
    return { kind: "default" };
  }

  function currentEntry(source: ActiveSource | null): QueueEntry {
    if (source?.kind === "track") {
      return { kind: "track", track: source.track };
    }
    if (source?.kind === "default") return { kind: "default" };
    return plannedEntry(segmentIndex);
  }

  function currentElapsedMs(): number {
    const running =
      clockStartedAt === null ? 0 : Math.max(0, now() - clockStartedAt);
    return elapsedMs + running;
  }

  function currentProgress(): number {
    return Math.min(1, Math.max(0, currentElapsedMs() / segmentDurationMs));
  }

  function buildSnapshot(): SoundtrackSnapshot {
    const queue = buildSegmentQueue(selected, {
      soundtrackEnabled: soundtrackEnabled(),
      segmentCount,
    });
    const current = currentEntry(activeSource);
    const mode: SoundtrackMode = queue.some((entry) => entry.kind === "track")
      ? "user"
      : "default";
    return {
      state,
      config: { ...flags },
      configLoaded,
      soundtrackEnabled: soundtrackEnabled(),
      mode,
      queue,
      selected: selected.map((track) => ({ ...track })),
      segmentIndex,
      segmentCount,
      segmentDurationMs,
      current,
      currentTrack: current.kind === "track" ? current.track : null,
      progress: currentProgress(),
      muted,
      volume,
      paused: state === "paused",
      ready,
      error,
    };
  }

  function publish(): void {
    if (disposed) return;
    const snapshot = buildSnapshot();
    for (const listener of [...listeners]) {
      try {
        listener(snapshot);
      } catch {
        // A subscriber must never break playback.
      }
    }
  }

  function ensureAudio(): SoundtrackAudio {
    if (audio) return audio;
    const created = createAudio();
    created.preload = "auto";
    created.muted = muted;
    created.crossOrigin = "anonymous";
    created.volume = gainNode ? 1 : volume;
    const handler: SoundtrackAudioErrorListener = () => {
      handleAudioError();
    };
    audioErrorHandler = handler;
    created.addEventListener("error", handler);
    audio = created;
    return created;
  }

  function ensureAudioGraph(element: SoundtrackAudio): void {
    if (gainNode || gainGraphFailed) return;
    const scope = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      const source = ctx.createMediaElementSource(
        element as unknown as HTMLAudioElement,
      );
      const gain = ctx.createGain();
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(ctx.destination);
      audioContext = ctx;
      gainNode = gain;
      element.volume = 1;
    } catch {
      gainGraphFailed = true;
      audioContext = null;
      gainNode = null;
    }
  }

  function applyVolumeToOutput(): void {
    if (gainNode) {
      try {
        gainNode.gain.value = volume;
      } catch {
        // A detached gain node is harmless.
      }
      if (audio) audio.volume = 1;
    } else if (audio) {
      audio.volume = volume;
    }
  }

  function accumulateClock(): void {
    if (clockStartedAt === null) return;
    elapsedMs = Math.min(
      segmentDurationMs,
      elapsedMs + Math.max(0, now() - clockStartedAt),
    );
    clockStartedAt = null;
  }

  function startClock(): void {
    if (clockStartedAt === null) clockStartedAt = now();
  }

  function stopTicker(): void {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function startTicker(): void {
    if (tickMs <= 0 || tickTimer !== null || disposed) return;
    tickTimer = setInterval(() => {
      if (disposed || !isRunning(state)) {
        stopTicker();
        return;
      }
      publish();
    }, tickMs);
  }

  function handlePlayRejection(attempt: number): void {
    if (disposed || attempt !== playAttempt) return;
    if (!isRunning(state)) return;
    accumulateClock();
    stopTicker();
    state = "paused";
    publish();
  }

  function startPlaybackElement(element: SoundtrackAudio): void {
    ensureAudioGraph(element);
    if (audioContext && audioContext.state === "suspended") {
      void audioContext.resume().catch(() => {});
    }
    applyVolumeToOutput();
    const attempt = ++playAttempt;
    let outcome: Promise<void> | void;
    try {
      outcome = element.play();
    } catch {
      handlePlayRejection(attempt);
      return;
    }
    if (outcome && typeof outcome.then === "function") {
      outcome.catch(() => {
        handlePlayRejection(attempt);
      });
    }
  }

  function applySource(source: ActiveSource, shouldPlay: boolean): void {
    const element = ensureAudio();
    const isDefault = source.kind === "default";
    const nextSrc = isDefault
      ? (defaultMusicUrls.get(segmentIndex) ?? defaultMusicUrl)
      : source.result.url;
    const sameDefault =
      isDefault &&
      activeSource?.kind === "default" &&
      currentAudioSrc === nextSrc;
    activeSource = source;
    element.loop = isDefault;
    if (isRunning(state)) {
      state = isDefault ? "default" : "playing";
    }
    if (sameDefault && currentAudioSrc === nextSrc) return;
    element.src = nextSrc;
    currentAudioSrc = nextSrc;
    if (shouldPlay) startPlaybackElement(element);
  }

  function sourceForSegment(index: number): ActiveSource {
    const entry = plannedEntry(index);
    if (entry.kind === "track") {
      const result = results.get(index);
      if (result?.status === "ready") {
        return {
          kind: "track",
          track: entry.track,
          segmentIndex: index,
          result,
          directTried: result.mode === "direct",
        };
      }
    }
    return { kind: "default" };
  }

  function revokeResult(result: TrackLoadResult | undefined): void {
    if (result?.status === "ready" && result.objectUrl !== null) {
      revokeObjectUrl(result.objectUrl);
    }
  }

  function cleanupResults(): void {
    for (const result of results.values()) revokeResult(result);
    results.clear();
  }

  function pruneResults(): void {
    const windowEnd = Math.min(segmentCount - 1, segmentIndex + prefetchAhead);
    for (const [index, result] of [...results.entries()]) {
      if (index < segmentIndex || index > windowEnd) {
        revokeResult(result);
        results.delete(index);
      }
    }
    for (const [index, controller] of [...inFlight.entries()]) {
      if (index < segmentIndex || index > windowEnd) {
        controller.abort();
        inFlight.delete(index);
      }
    }
  }

  function prepareTargetsSettled(): boolean {
    let count = 0;
    for (let index = segmentIndex; index < segmentCount; index++) {
      if (plannedEntry(index).kind !== "track") continue;
      if (!results.has(index)) return false;
      count += 1;
      if (count >= initialPrefetchCount) break;
    }
    return true;
  }

  function settlePrepareWait(): void {
    const cancel = prepareCancel;
    prepareCancel = null;
    if (cancel) cancel();
  }

  function finishPrepare(): void {
    if (disposed) return;
    applySource(sourceForSegment(segmentIndex), false);
    state = "ready";
    ready = true;
    error = null;
    publish();
    pumpPrefetch();
  }

  function finishTrackLoad(
    index: number,
    controller: AbortController,
    outcome: TrackLoadResult | null,
    epoch: number,
  ): void {
    if (inFlight.get(index) !== controller) {
      if (outcome) revokeResult(outcome);
      return;
    }
    inFlight.delete(index);
    if (outcome === null) {
      pumpPrefetch();
      return;
    }
    if (disposed || epoch !== planEpoch) {
      revokeResult(outcome);
      return;
    }
    const windowEnd = Math.min(segmentCount - 1, segmentIndex + prefetchAhead);
    if (index < segmentIndex || index > windowEnd) {
      revokeResult(outcome);
      pumpPrefetch();
      return;
    }
    results.set(index, outcome);
    if (prepareCancel && prepareTargetsSettled()) settlePrepareWait();
    pumpPrefetch();
  }

  function startTrackLoad(index: number, epoch: number): void {
    const entry = plannedEntry(index);
    if (entry.kind !== "track") return;
    const controller = new AbortController();
    inFlight.set(index, controller);
    const trackId = entry.track.id;
    const task = async (): Promise<void> => {
      try {
        const track = await fetchTrack(trackId, apiOptions(controller.signal));
        if (!isPlayablePreviewUrl(track.preview)) {
          finishTrackLoad(
            index,
            controller,
            { status: "failed", reason: "no_preview" },
            epoch,
          );
          return;
        }
        const previewUrl = track.preview;
        let objectUrl: string | null = null;
        try {
          const response = await rawFetch(previewUrl, {
            method: "GET",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("blob_http");
          const blob = await response.blob();
          if (blob.size <= 0) throw new Error("blob_empty");
          objectUrl = createObjectUrl(blob);
        } catch (blobError) {
          if (isAbortError(blobError)) throw blobError;
          objectUrl = null;
        }
        const outcome: ReadyTrackResult =
          objectUrl !== null
            ? {
                status: "ready",
                mode: "blob",
                url: objectUrl,
                objectUrl,
                directUrl: previewUrl,
              }
            : {
                status: "ready",
                mode: "direct",
                url: previewUrl,
                objectUrl: null,
                directUrl: previewUrl,
              };
        finishTrackLoad(index, controller, outcome, epoch);
      } catch (caught) {
        if (isAbortError(caught)) {
          finishTrackLoad(index, controller, null, epoch);
          return;
        }
        if (
          caught instanceof SoundtrackApiError &&
          caught.code === "disabled"
        ) {
          handleServerDisabled();
          return;
        }
        finishTrackLoad(
          index,
          controller,
          { status: "failed", reason: "api" },
          epoch,
        );
      }
    };
    void task();
  }

  function pumpPrefetch(): void {
    if (disposed || !soundtrackEnabled()) return;
    const epoch = planEpoch;
    const windowEnd = Math.min(segmentCount - 1, segmentIndex + prefetchAhead);
    let active = inFlight.size;
    for (let index = segmentIndex; index <= windowEnd; index++) {
      if (active >= prefetchConcurrency) break;
      if (plannedEntry(index).kind !== "track") continue;
      if (results.has(index) || inFlight.has(index)) continue;
      startTrackLoad(index, epoch);
      active += 1;
    }
  }

  function resetPlaybackState(): void {
    playAttempt += 1;
    if (audio) audio.pause();
    state = "idle";
    ready = false;
    error = null;
    segmentIndex = 0;
    elapsedMs = 0;
    clockStartedAt = null;
    stopTicker();
    activeSource = null;
    currentAudioSrc = null;
  }

  function disableForConfig(): void {
    planEpoch += 1;
    settlePrepareWait();
    preparePromise = null;
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
    selected = [];
    if (state === "loading") {
      activeSource = null;
      applySource({ kind: "default" }, false);
      state = "ready";
      ready = true;
      error = null;
    } else if (isRunning(state)) {
      applySource({ kind: "default" }, true);
      state = "default";
    } else if (state === "paused" || state === "ready") {
      applySource({ kind: "default" }, false);
    } else if (state === "idle") {
      activeSource = null;
    }
    cleanupResults();
    publish();
  }

  function handleServerDisabled(): void {
    configToken += 1;
    configLoaded = true;
    flags = { ...flags, soundtrack: false };
    disableForConfig();
  }

  function handleAudioError(): void {
    if (disposed || !activeSource) return;
    if (activeSource.kind === "default") {
      playAttempt += 1;
      accumulateClock();
      stopTicker();
      state = "error";
      error = "default_music";
      publish();
      return;
    }
    const source = activeSource;
    if (source.result.mode === "blob" && !source.directTried) {
      revokeResult(source.result);
      const directResult: ReadyTrackResult = {
        status: "ready",
        mode: "direct",
        url: source.result.directUrl,
        objectUrl: null,
        directUrl: source.result.directUrl,
      };
      if (results.get(source.segmentIndex) === source.result) {
        results.set(source.segmentIndex, directResult);
      }
      const directSource: ActiveSource = {
        kind: "track",
        track: source.track,
        segmentIndex: source.segmentIndex,
        result: directResult,
        directTried: true,
      };
      applySource(directSource, isRunning(state));
      publish();
      return;
    }
    const wasRunning = isRunning(state);
    const failed: TrackLoadResult = { status: "failed", reason: "api" };
    revokeResult(source.result);
    if (results.get(source.segmentIndex) === source.result) {
      results.set(source.segmentIndex, failed);
    }
    applySource({ kind: "default" }, wasRunning);
    publish();
  }

  async function refreshConfig(): Promise<ConfigFlags> {
    if (disposed) return { ...flags };
    const token = ++configToken;
    try {
      const next = await fetchConfig(apiOptions());
      if (disposed || token !== configToken) return { ...flags };
      const wasEnabled = soundtrackEnabled();
      configLoaded = true;
      flags = next;
      if (!next.soundtrack) {
        if (
          wasEnabled ||
          selected.length > 0 ||
          activeSource?.kind === "track"
        ) {
          disableForConfig();
        } else {
          publish();
        }
      } else {
        publish();
      }
      return { ...flags };
    } catch {
      if (disposed || token !== configToken) return { ...flags };
      const wasEnabled = soundtrackEnabled();
      configLoaded = true;
      flags = { ...flags, soundtrack: false };
      if (wasEnabled || selected.length > 0 || activeSource?.kind === "track") {
        disableForConfig();
      } else {
        publish();
      }
      return { ...flags };
    }
  }

  function setDefaultMusicUrl(url: string): void {
    if (disposed || url === defaultMusicUrl) return;
    defaultMusicUrl = url;
    if (
      activeSource?.kind === "default" &&
      !defaultMusicUrls.has(segmentIndex)
    ) {
      applySource({ kind: "default" }, isRunning(state));
      publish();
    }
  }

  function setDefaultMusicUrlForSegment(index: number, url: string): void {
    if (disposed) return;
    const clamped = Math.min(segmentCount - 1, Math.max(0, Math.trunc(index)));
    if (defaultMusicUrls.get(clamped) === url) return;
    defaultMusicUrls.set(clamped, url);
    if (activeSource?.kind === "default" && clamped === segmentIndex) {
      applySource({ kind: "default" }, isRunning(state));
      publish();
    }
  }

  function clearDefaultMusicUrls(): void {
    if (disposed) return;
    defaultMusicUrls.clear();
  }

  function setTracks(tracks: readonly SelectedTrack[]): void {
    if (disposed) return;
    const sanitized = sanitizeSelectedTracks(tracks, MAX_SELECTED_TRACKS);
    const usable = configLoaded && !flags.soundtrack ? [] : sanitized;
    if (
      usable.length === selected.length &&
      usable.every(
        (track, index) =>
          selected[index]?.id === track.id &&
          selected[index]?.title === track.title &&
          selected[index]?.artist === track.artist,
      )
    ) {
      return;
    }
    planEpoch += 1;
    settlePrepareWait();
    preparePromise = null;
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
    cleanupResults();
    selected = usable;
    resetPlaybackState();
    publish();
  }

  function prepare(
    prepareOptions: SoundtrackPrepareOptions = {},
  ): Promise<void> {
    if (disposed) return Promise.resolve();
    if (preparePromise) return preparePromise;
    const epoch = planEpoch;
    const timeoutMs = prepareOptions.timeoutMs ?? initialPrefetchTimeoutMs;
    state = "loading";
    ready = false;
    error = null;
    publish();
    const run = async (): Promise<void> => {
      if (!configLoaded) {
        await refreshConfig();
        if (disposed || epoch !== planEpoch) return;
      }
      if (!flags.soundtrack) {
        finishPrepare();
        return;
      }
      pumpPrefetch();
      if (!prepareTargetsSettled()) {
        await new Promise<void>((resolve) => {
          let timer: ReturnType<typeof setTimeout> | null = null;
          const finish = (): void => {
            if (timer !== null) {
              clearTimeout(timer);
              timer = null;
            }
            if (prepareCancel === finish) prepareCancel = null;
            resolve();
          };
          prepareCancel = finish;
          timer = setTimeout(finish, Math.max(0, timeoutMs));
        });
      }
      if (disposed || epoch !== planEpoch) return;
      finishPrepare();
    };
    let tracked: Promise<void>;
    tracked = run().finally(() => {
      if (preparePromise === tracked) preparePromise = null;
    });
    preparePromise = tracked;
    return tracked;
  }

  function play(): boolean {
    if (disposed) return false;
    if (state === "paused") {
      resume();
      return true;
    }
    if (state !== "ready" || !activeSource) return false;
    const element = ensureAudio();
    state = activeSource.kind === "track" ? "playing" : "default";
    error = null;
    startClock();
    startTicker();
    startPlaybackElement(element);
    publish();
    return true;
  }

  function pause(): void {
    if (disposed || !isRunning(state)) return;
    playAttempt += 1;
    accumulateClock();
    stopTicker();
    ensureAudio().pause();
    state = "paused";
    publish();
  }

  function resume(): void {
    if (disposed || state !== "paused") return;
    const element = ensureAudio();
    state = activeSource?.kind === "track" ? "playing" : "default";
    error = null;
    startClock();
    startTicker();
    startPlaybackElement(element);
    publish();
  }

  function togglePause(): void {
    if (state === "paused") resume();
    else if (isRunning(state)) pause();
  }

  function setMuted(next: boolean): void {
    if (disposed || muted === next) return;
    muted = next;
    if (audio) audio.muted = muted;
    publish();
  }

  function toggleMute(): void {
    setMuted(!muted);
  }

  function setVolume(next: number): void {
    if (disposed || !Number.isFinite(next)) return;
    const clamped = clampVolume(next);
    if (clamped === volume) return;
    volume = clamped;
    try {
      storage?.setItem(VOLUME_STORAGE_KEY, String(volume));
    } catch {
      // Storage can be unavailable in private mode.
    }
    applyVolumeToOutput();
    publish();
  }

  function setSegment(
    index: number,
    setOptions: SoundtrackSetSegmentOptions = {},
  ): void {
    if (disposed) return;
    const safe = Number.isFinite(index) ? Math.trunc(index) : 0;
    const clamped = Math.min(segmentCount - 1, Math.max(0, safe));
    const changed = clamped !== segmentIndex;
    if (!changed) {
      if (setOptions.checkConfig !== false && !configLoaded) {
        void refreshConfig().then(() => {
          if (!disposed) pumpPrefetch();
        });
      }
      return;
    }
    segmentIndex = clamped;
    elapsedMs = 0;
    clockStartedAt = isRunning(state) ? now() : null;
    if (state === "ready" || state === "paused" || isRunning(state)) {
      applySource(sourceForSegment(clamped), isRunning(state));
    }
    pruneResults();
    if (setOptions.checkConfig !== false) {
      void refreshConfig().then(() => {
        if (!disposed) pumpPrefetch();
      });
    } else {
      pumpPrefetch();
    }
    publish();
  }

  function next(): void {
    if (disposed || segmentIndex >= segmentCount - 1) return;
    setSegment(segmentIndex + 1);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    planEpoch += 1;
    configToken += 1;
    settlePrepareWait();
    preparePromise = null;
    playAttempt += 1;
    stopTicker();
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
    if (audio) {
      audio.pause();
      if (audioErrorHandler) {
        audio.removeEventListener("error", audioErrorHandler);
      }
    }
    cleanupResults();
    if (audioContext) {
      try {
        void audioContext.close().catch(() => {});
      } catch {
        // Closing a released context is best-effort.
      }
      audioContext = null;
      gainNode = null;
    }
    listeners.clear();
    activeSource = null;
    clockStartedAt = null;
  }

  function getSnapshot(): SoundtrackSnapshot {
    return buildSnapshot();
  }

  function subscribe(
    listener: (snapshot: SoundtrackSnapshot) => void,
  ): () => void {
    if (disposed) return () => {};
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    getSnapshot,
    subscribe,
    refreshConfig,
    setDefaultMusicUrl,
    setDefaultMusicUrlForSegment,
    clearDefaultMusicUrls,
    setTracks,
    prepare,
    play,
    pause,
    resume,
    togglePause,
    setMuted,
    toggleMute,
    setVolume,
    setSegment,
    next,
    dispose,
  };
}
