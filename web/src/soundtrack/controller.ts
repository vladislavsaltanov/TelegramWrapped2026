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
  currentTime?: number;
  duration?: number;
  paused?: boolean;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: string, listener: SoundtrackAudioErrorListener): void;
  removeEventListener(
    type: string,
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
  /** Shuffle RNG for the per-slide track playlist. */
  random?: (() => number) | undefined;
  /** Crossfade duration between segments in ms (0 switches instantly). */
  crossfadeMs?: number | undefined;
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
  /** Finale wishes: play the infinite default loop instead of tracks. */
  setDefaultLoop(enabled: boolean): void;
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
      result: ReadyTrackResult;
      directTried: boolean;
    }
  | { kind: "default" };

interface Deck {
  audio: SoundtrackAudio;
  gain: GainNode | null;
  key: string | null;
  level: number;
  playing: boolean;
  ended: boolean;
  errorHandler: SoundtrackAudioErrorListener;
  endedHandler: SoundtrackAudioErrorListener;
  timeUpdateHandler: SoundtrackAudioErrorListener;
}

interface ActiveFade {
  timer: ReturnType<typeof setInterval>;
  outgoing: Deck | null;
  incoming: Deck;
}

const DEFAULT_INITIAL_TIMEOUT_MS = 3500;
const DEFAULT_TICK_MS = 200;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_CROSSFADE_MS = 700;
const FADE_STEP_MS = 35;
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
  const random = options.random ?? Math.random;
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
  const prefetchConcurrency = normalizeInt(
    options.prefetchConcurrency,
    DEFAULT_CONCURRENCY,
    1,
  );
  const tickMs = normalizeNonNegative(options.tickMs, DEFAULT_TICK_MS);
  const crossfadeMs = normalizeNonNegative(
    options.crossfadeMs,
    DEFAULT_CROSSFADE_MS,
  );

  const listeners = new Set<(snapshot: SoundtrackSnapshot) => void>();
  let disposed = false;
  let flags: ConfigFlags = { ...DEFAULT_CONFIG_FLAGS };
  let configLoaded = false;
  let configToken = 0;
  let selected: SelectedTrack[] = [];
  let queue: QueueEntry[] = [];
  let state: SoundtrackState = "idle";
  let error: string | null = null;
  let ready = false;
  let segmentIndex = 0;
  let elapsedMs = 0;
  let clockStartedAt: number | null = null;
  let muted = false;
  let volume = readStoredVolume(storage);
  let audioContext: AudioContext | null = null;
  let gainGraphFailed = false;
  let planEpoch = 0;
  const decks: Deck[] = [];
  let activeDeck: Deck | null = null;
  let activeFade: ActiveFade | null = null;
  let activeSource: ActiveSource | null = null;
  let playWhenReady = false;
  let finaleLoop = false;
  // Within one slide a short preview may end before the slide switches:
  // instead of repeating the same track, crossfade to another random one.
  let segmentOverrideTrack: SelectedTrack | null = null;
  let segmentPlayed = new Set<string>();
  let defaultOverrideUrl: string | null = null;
  const advancedFromDeck: Deck | null = null;
  const results = new Map<string, TrackLoadResult>();
  const inFlight = new Map<string, AbortController>();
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

  function rebuildQueue(): void {
    queue = buildSegmentQueue(selected, {
      soundtrackEnabled: soundtrackEnabled(),
      segmentCount,
      random,
    });
  }

  function plannedEntry(index: number): QueueEntry {
    return queue[index] ?? { kind: "default" };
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
      queue: [...queue],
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

  /* ---------- audio graph & decks ---------- */

  function ensureAudioContext(): AudioContext | null {
    if (audioContext) return audioContext;
    if (gainGraphFailed) return null;
    const scope = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!Ctor) {
      gainGraphFailed = true;
      return null;
    }
    try {
      audioContext = new Ctor();
      return audioContext;
    } catch {
      gainGraphFailed = true;
      audioContext = null;
      return null;
    }
  }

  function ensureDeckGain(deck: Deck): void {
    if (deck.gain || gainGraphFailed) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const source = ctx.createMediaElementSource(
        deck.audio as unknown as HTMLAudioElement,
      );
      const gain = ctx.createGain();
      gain.gain.value = clampVolume(volume * deck.level);
      source.connect(gain);
      gain.connect(ctx.destination);
      deck.gain = gain;
      deck.audio.volume = 1;
    } catch {
      gainGraphFailed = true;
      audioContext = null;
      deck.gain = null;
    }
  }

  function applyDeckLevel(deck: Deck): void {
    const target = clampVolume(volume * deck.level);
    if (deck.gain) {
      try {
        deck.gain.gain.value = target;
      } catch {
        // A detached gain node is harmless.
      }
      deck.audio.volume = 1;
    } else {
      deck.audio.volume = target;
    }
  }

  function applyVolumeToOutput(): void {
    for (const deck of decks) applyDeckLevel(deck);
  }

  function createDeck(): Deck {
    const element = createAudio();
    element.preload = "auto";
    element.muted = muted;
    element.crossOrigin = "anonymous";
    element.loop = false;
    const deck: Deck = {
      audio: element,
      gain: null,
      key: null,
      level: 0,
      playing: false,
      ended: false,
      errorHandler: () => {
        handleAudioError(deck);
      },
      endedHandler: () => {
        handleDeckEnded(deck);
      },
      timeUpdateHandler: () => {
        handleDeckTimeUpdate(deck);
      },
    };
    element.addEventListener("error", deck.errorHandler);
    element.addEventListener("ended", deck.endedHandler);
    element.addEventListener("timeupdate", deck.timeUpdateHandler);
    decks.push(deck);
    return deck;
  }

  function stopDeck(deck: Deck): void {
    deck.playing = false;
    deck.level = 0;
    try {
      deck.audio.pause();
    } catch {
      // Pausing an unloaded element is harmless.
    }
    applyDeckLevel(deck);
  }

  function pauseAllDecks(): void {
    finishFade();
    for (const deck of decks) {
      deck.playing = false;
      try {
        deck.audio.pause();
      } catch {
        // Ignore.
      }
    }
    if (activeDeck) {
      activeDeck.level = 1;
      applyDeckLevel(activeDeck);
    }
  }

  function stopAllDecks(): void {
    finishFade();
    for (const deck of decks) stopDeck(deck);
  }

  /* ---------- crossfade ---------- */

  function finishFade(): void {
    const fade = activeFade;
    if (!fade) return;
    activeFade = null;
    clearInterval(fade.timer);
    if (fade.outgoing) stopDeck(fade.outgoing);
    fade.incoming.level = 1;
    applyDeckLevel(fade.incoming);
  }

  function startFade(outgoing: Deck | null, incoming: Deck): void {
    finishFade();
    if (crossfadeMs <= 0) {
      if (outgoing) stopDeck(outgoing);
      incoming.level = 1;
      applyDeckLevel(incoming);
      return;
    }
    const steps = Math.max(1, Math.round(crossfadeMs / FADE_STEP_MS));
    let step = 0;
    if (outgoing) {
      outgoing.level = 1;
      applyDeckLevel(outgoing);
    }
    incoming.level = 0;
    applyDeckLevel(incoming);
    const timer = setInterval(() => {
      if (disposed || activeFade?.timer !== timer) {
        clearInterval(timer);
        return;
      }
      step += 1;
      const t = Math.min(1, step / steps);
      const eased = t * t * (3 - 2 * t);
      incoming.level = eased;
      applyDeckLevel(incoming);
      if (outgoing) {
        outgoing.level = 1 - eased;
        applyDeckLevel(outgoing);
      }
      if (t >= 1) {
        activeFade = null;
        clearInterval(timer);
        if (outgoing) stopDeck(outgoing);
        incoming.level = 1;
        applyDeckLevel(incoming);
      }
    }, FADE_STEP_MS);
    activeFade = { timer, outgoing, incoming };
  }

  /* ---------- clock & ticker ---------- */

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

  /* ---------- playback ---------- */

  function handlePlayRejection(attempt: number): void {
    if (disposed || attempt !== playAttempt) return;
    if (!isRunning(state)) return;
    accumulateClock();
    stopTicker();
    pauseAllDecks();
    state = "paused";
    playWhenReady = false;
    publish();
  }

  function fadeInDeck(deck: Deck): void {
    finishFade();
    if (crossfadeMs <= 0) {
      deck.level = 1;
      applyDeckLevel(deck);
      playDeck(deck);
      return;
    }
    deck.level = 0;
    applyDeckLevel(deck);
    playDeck(deck);
    startFade(null, deck);
  }

  function playDeck(deck: Deck): void {
    ensureDeckGain(deck);
    applyDeckLevel(deck);
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    if (deck.ended) {
      deck.ended = false;
      try {
        deck.audio.currentTime = 0;
      } catch {
        // Some streams are not seekable; loop=true restarts them anyway.
      }
    }
    deck.playing = true;
    const attempt = ++playAttempt;
    let outcome: Promise<void> | void;
    try {
      outcome = deck.audio.play();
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

  function readyTrackCandidates(excludeId: string): SelectedTrack[] {
    return selected.filter(
      (track) =>
        track.id !== excludeId && results.get(track.id)?.status === "ready",
    );
  }

  function pickNextRandomTrack(excludeId: string): SelectedTrack | null {
    const candidates = readyTrackCandidates(excludeId);
    if (candidates.length === 0) return null;
    const fresh = candidates.filter((track) => !segmentPlayed.has(track.id));
    const pool = fresh.length > 0 ? fresh : candidates;
    const raw = random();
    const unit = Number.isFinite(raw)
      ? Math.min(0.999999, Math.max(0, raw))
      : 0;
    return pool[Math.floor(unit * pool.length)] ?? pool[0] ?? null;
  }

  function defaultSourceUrl(): string {
    if (finaleLoop) return defaultMusicUrl;
    return (
      defaultOverrideUrl ??
      defaultMusicUrls.get(segmentIndex) ??
      defaultMusicUrl
    );
  }

  function nextDefaultChunkUrl(): string | null {
    const currentUrl = defaultSourceUrl();
    for (let step = 1; step <= segmentCount; step += 1) {
      const url = defaultMusicUrls.get((segmentIndex + step) % segmentCount);
      if (url && url !== currentUrl) return url;
    }
    return null;
  }

  function shouldLoopSource(source: ActiveSource): boolean {
    if (source.kind === "default") return finaleLoop;
    // A single available track has nothing to crossfade to: loop it.
    return readyTrackCandidates(source.track.id).length === 0;
  }

  /**
   * A short preview can end while the same slide is still on screen. Instead
   * of repeating it, crossfade to another random selected track (or advance
   * the default score to its next chunk). Returns true when a switch started.
   */
  function advanceWithinSlide(deck: Deck): boolean {
    if (disposed || deck !== activeDeck || !activeSource || !isRunning(state)) {
      return false;
    }
    if (activeSource.kind === "track" && !finaleLoop) {
      const next = pickNextRandomTrack(activeSource.track.id);
      if (!next) return false;
      segmentOverrideTrack = next;
      segmentPlayed.add(next.id);
      applySource(sourceForSegment(segmentIndex), true);
      publish();
      return true;
    }
    if (activeSource.kind === "default" && !finaleLoop) {
      const nextUrl = nextDefaultChunkUrl();
      if (!nextUrl) return false;
      defaultOverrideUrl = nextUrl;
      applySource({ kind: "default" }, true);
      publish();
      return true;
    }
    return false;
  }

  function handleDeckTimeUpdate(deck: Deck): void {
    if (disposed || deck !== activeDeck || !isRunning(state)) return;
    if (crossfadeMs <= 0) return;
    const duration = deck.audio.duration;
    const position = deck.audio.currentTime;
    if (
      typeof duration !== "number" ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      typeof position !== "number" ||
      !Number.isFinite(position)
    ) {
      return;
    }
    const leadSeconds = crossfadeMs / 1000 + 0.25;
    if (duration - position > leadSeconds) return;
    advanceWithinSlide(deck);
  }

  function handleDeckEnded(deck: Deck): void {
    if (disposed || deck !== activeDeck) return;
    deck.ended = true;
    if (!isRunning(state)) return;
    if (advanceWithinSlide(deck)) return;
    // No alternative source: repeat the same audio without a gap.
    deck.ended = false;
    try {
      deck.audio.currentTime = 0;
    } catch {
      // Ignore unseekable elements.
    }
    playDeck(deck);
  }

  function sourceKey(source: ActiveSource): string {
    if (source.kind === "default") {
      return `default:${defaultSourceUrl()}`;
    }
    return `track:${source.track.id}:${source.result.url}`;
  }

  function sourceUrl(source: ActiveSource): string {
    if (source.kind === "default") {
      return defaultSourceUrl();
    }
    return source.result.url;
  }

  function idleDeck(): Deck {
    const other = decks.find((deck) => deck !== activeDeck);
    if (other) return other;
    if (decks.length < 2) return createDeck();
    return decks[0] ?? createDeck();
  }

  function applySource(source: ActiveSource, shouldPlay: boolean): void {
    const isDefault = source.kind === "default";
    const key = sourceKey(source);
    const url = sourceUrl(source);
    const loop = shouldLoopSource(source);
    activeSource = source;
    if (isRunning(state)) {
      state = isDefault ? "default" : "playing";
    }
    const current = activeDeck;
    if (current && current.key === key) {
      current.audio.loop = loop;
      if (shouldPlay && isRunning(state) && !current.playing) {
        current.level = 1;
        applyDeckLevel(current);
        playDeck(current);
      }
      return;
    }
    const running = shouldPlay && isRunning(state);
    // A second audio deck is only needed once something is actually audible
    // (for the crossfade); before playback and while paused one element is
    // reused by simply swapping its source.
    const useSecondDeck = running && current !== null && current.key !== null;
    finishFade();
    let next: Deck;
    if (useSecondDeck) {
      next = idleDeck();
    } else if (current) {
      next = current;
      stopDeck(next);
    } else {
      next = idleDeck();
    }
    if (next.key !== key) {
      next.ended = false;
      next.audio.loop = loop;
      next.audio.src = url;
      next.key = key;
    } else {
      next.audio.loop = loop;
      // Reusing a deck that still holds this source (e.g. the track played
      // earlier in the slide and stopped near its end): restart it from the
      // beginning so it cannot immediately trigger another end-of-track skip.
      next.ended = false;
      try {
        next.audio.currentTime = 0;
      } catch {
        // Ignore unseekable elements.
      }
    }
    activeDeck = next;
    if (running) {
      const canCrossfade =
        current !== null &&
        current !== next &&
        current.playing &&
        crossfadeMs > 0;
      if (canCrossfade) {
        next.level = 0;
        applyDeckLevel(next);
        playDeck(next);
        startFade(current, next);
      } else {
        if (current && current !== next) stopDeck(current);
        next.level = 1;
        applyDeckLevel(next);
        playDeck(next);
      }
      return;
    }
    next.level = 1;
    applyDeckLevel(next);
  }

  function sourceForSegment(index: number): ActiveSource {
    if (finaleLoop) return { kind: "default" };
    const entry = plannedEntry(index);
    if (entry.kind === "track") {
      const preferred =
        index === segmentIndex && segmentOverrideTrack !== null
          ? segmentOverrideTrack
          : entry.track;
      const candidates =
        preferred.id === entry.track.id
          ? [entry.track]
          : [preferred, entry.track];
      for (const candidate of candidates) {
        const result = results.get(candidate.id);
        if (result?.status === "ready") {
          return {
            kind: "track",
            track: candidate,
            result,
            directTried: result.mode === "direct",
          };
        }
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

  function prepareTargetSettled(): boolean {
    if (finaleLoop) return true;
    const entry = plannedEntry(segmentIndex);
    if (entry.kind !== "track") return true;
    return results.has(entry.track.id);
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
    if (playWhenReady) {
      playWhenReady = false;
      play();
    }
  }

  function finishTrackLoad(
    trackId: string,
    controller: AbortController,
    outcome: TrackLoadResult | null,
    epoch: number,
  ): void {
    if (inFlight.get(trackId) !== controller) {
      if (outcome) revokeResult(outcome);
      return;
    }
    inFlight.delete(trackId);
    if (outcome === null) {
      pumpPrefetch();
      return;
    }
    if (disposed || epoch !== planEpoch) {
      revokeResult(outcome);
      return;
    }
    results.set(trackId, outcome);
    if (prepareCancel && prepareTargetSettled()) settlePrepareWait();
    // If the current segment was waiting for this track (it timed out or the
    // user jumped ahead), fade it in now without stopping the music.
    const entry = plannedEntry(segmentIndex);
    const wanted = finaleLoop
      ? null
      : (segmentOverrideTrack ?? (entry.kind === "track" ? entry.track : null));
    const wantsThisTrack = wanted?.id === trackId;
    const alreadyActive =
      activeSource?.kind === "track" && activeSource.track.id === trackId;
    if (
      wantsThisTrack &&
      !alreadyActive &&
      state !== "loading" &&
      state !== "idle"
    ) {
      applySource(sourceForSegment(segmentIndex), isRunning(state));
      publish();
    }
    pumpPrefetch();
  }

  function startTrackLoad(track: SelectedTrack, epoch: number): void {
    const controller = new AbortController();
    inFlight.set(track.id, controller);
    const trackId = track.id;
    const task = async (): Promise<void> => {
      try {
        const fetched = await fetchTrack(
          trackId,
          apiOptions(controller.signal),
        );
        if (!isPlayablePreviewUrl(fetched.preview)) {
          finishTrackLoad(
            trackId,
            controller,
            { status: "failed", reason: "no_preview" },
            epoch,
          );
          return;
        }
        const previewUrl = fetched.preview;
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
        finishTrackLoad(trackId, controller, outcome, epoch);
      } catch (caught) {
        if (isAbortError(caught)) {
          finishTrackLoad(trackId, controller, null, epoch);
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
          trackId,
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
    const seen = new Set<string>();
    const ordered: SelectedTrack[] = [];
    for (let offset = 0; offset < segmentCount; offset += 1) {
      const entry = plannedEntry((segmentIndex + offset) % segmentCount);
      if (entry.kind !== "track") continue;
      if (seen.has(entry.track.id)) continue;
      seen.add(entry.track.id);
      ordered.push(entry.track);
    }
    let active = inFlight.size;
    for (const track of ordered) {
      if (active >= prefetchConcurrency) break;
      if (results.has(track.id) || inFlight.has(track.id)) continue;
      startTrackLoad(track, epoch);
      active += 1;
    }
  }

  function resetPlaybackState(): void {
    playAttempt += 1;
    finishFade();
    for (const deck of decks) {
      deck.playing = false;
      deck.key = null;
      deck.ended = false;
      deck.level = 0;
      try {
        deck.audio.pause();
      } catch {
        // Ignore.
      }
      applyDeckLevel(deck);
    }
    activeDeck = null;
    state = "idle";
    ready = false;
    error = null;
    segmentIndex = 0;
    elapsedMs = 0;
    clockStartedAt = null;
    playWhenReady = false;
    segmentOverrideTrack = null;
    segmentPlayed = new Set();
    defaultOverrideUrl = null;
    stopTicker();
    activeSource = null;
  }

  function disableForConfig(): void {
    planEpoch += 1;
    settlePrepareWait();
    preparePromise = null;
    playWhenReady = false;
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
    selected = [];
    rebuildQueue();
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

  function handleAudioError(deck: Deck): void {
    if (disposed || !activeSource || deck !== activeDeck) return;
    if (activeSource.kind === "default") {
      playAttempt += 1;
      accumulateClock();
      stopTicker();
      stopAllDecks();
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
      if (results.get(source.track.id) === source.result) {
        results.set(source.track.id, directResult);
      }
      const directSource: ActiveSource = {
        kind: "track",
        track: source.track,
        result: directResult,
        directTried: true,
      };
      stopDeck(deck);
      applySource(directSource, isRunning(state));
      publish();
      return;
    }
    const wasRunning = isRunning(state);
    const failed: TrackLoadResult = { status: "failed", reason: "api" };
    revokeResult(source.result);
    if (results.get(source.track.id) === source.result) {
      results.set(source.track.id, failed);
    }
    stopDeck(deck);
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
          activeSource?.kind === "track" ||
          queue.some((entry) => entry.kind === "track")
        ) {
          disableForConfig();
        } else {
          rebuildQueue();
          publish();
        }
      } else {
        if (!wasEnabled) {
          rebuildQueue();
          if (queue.some((entry) => entry.kind === "track")) {
            if (state === "ready" || state === "paused" || isRunning(state)) {
              applySource(sourceForSegment(segmentIndex), isRunning(state));
            }
            pumpPrefetch();
          }
        }
        publish();
      }
      return { ...flags };
    } catch {
      if (disposed || token !== configToken) return { ...flags };
      const wasEnabled = soundtrackEnabled();
      configLoaded = true;
      flags = { ...flags, soundtrack: false };
      if (
        wasEnabled ||
        selected.length > 0 ||
        activeSource?.kind === "track" ||
        queue.some((entry) => entry.kind === "track")
      ) {
        disableForConfig();
      } else {
        rebuildQueue();
        publish();
      }
      return { ...flags };
    }
  }

  function setDefaultMusicUrl(url: string): void {
    if (disposed || url === defaultMusicUrl) return;
    defaultMusicUrl = url;
    if (
      !finaleLoop &&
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
    if (
      !finaleLoop &&
      activeSource?.kind === "default" &&
      clamped === segmentIndex
    ) {
      applySource({ kind: "default" }, isRunning(state));
      publish();
    }
  }

  function clearDefaultMusicUrls(): void {
    if (disposed) return;
    defaultMusicUrls.clear();
    if (!finaleLoop && activeSource?.kind === "default") {
      applySource({ kind: "default" }, isRunning(state));
      publish();
    }
  }

  /** Finale wishes: switch to the infinite default loop and keep it looping. */
  function setDefaultLoop(enabled: boolean): void {
    if (disposed || finaleLoop === enabled) return;
    finaleLoop = enabled;
    if (enabled) {
      segmentOverrideTrack = null;
      defaultOverrideUrl = null;
    }
    if (state === "ready" || state === "paused" || isRunning(state)) {
      applySource(sourceForSegment(segmentIndex), isRunning(state));
    }
    publish();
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
    rebuildQueue();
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
      if (!prepareTargetSettled()) {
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
    if (isRunning(state)) return true;
    if (state === "loading") {
      playWhenReady = true;
      return true;
    }
    if (state !== "ready" || !activeSource) return false;
    state = activeSource.kind === "track" ? "playing" : "default";
    error = null;
    if (!activeDeck) {
      const source = sourceForSegment(segmentIndex);
      applySource(source, false);
    }
    if (!activeDeck) return false;
    startClock();
    startTicker();
    fadeInDeck(activeDeck);
    publish();
    return true;
  }

  function pause(): void {
    if (disposed) return;
    if (state === "loading") {
      // The deck was paused while the first track was still loading: cancel
      // the armed autostart so music does not begin behind a paused show.
      playWhenReady = false;
      return;
    }
    if (!isRunning(state)) return;
    playAttempt += 1;
    accumulateClock();
    stopTicker();
    pauseAllDecks();
    state = "paused";
    playWhenReady = false;
    publish();
  }

  function resume(): void {
    if (disposed || state !== "paused") return;
    state = activeSource?.kind === "track" ? "playing" : "default";
    error = null;
    startClock();
    startTicker();
    if (!activeDeck) {
      const source = sourceForSegment(segmentIndex);
      applySource(source, false);
    }
    if (activeDeck) {
      fadeInDeck(activeDeck);
    }
    publish();
  }

  function togglePause(): void {
    if (state === "paused") resume();
    else if (isRunning(state)) pause();
  }

  function setMuted(next: boolean): void {
    if (disposed || muted === next) return;
    muted = next;
    for (const deck of decks) deck.audio.muted = muted;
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
    segmentOverrideTrack = null;
    defaultOverrideUrl = null;
    const segmentEntry = plannedEntry(clamped);
    segmentPlayed = new Set(
      segmentEntry.kind === "track" ? [segmentEntry.track.id] : [],
    );
    if (state === "ready" || state === "paused" || isRunning(state)) {
      const entry = plannedEntry(clamped);
      const result =
        entry.kind === "track" ? results.get(entry.track.id) : undefined;
      if (finaleLoop) {
        applySource({ kind: "default" }, isRunning(state));
      } else if (entry.kind === "track" && result === undefined) {
        // Keep the previous track audible while the assigned one finishes
        // loading; finishTrackLoad will crossfade into it.
        pumpPrefetch();
      } else {
        applySource(sourceForSegment(clamped), isRunning(state));
      }
    }
    if (setOptions.checkConfig !== false) {
      void refreshConfig().then(() => {
        if (!disposed) pumpPrefetch();
      });
    } else {
      pumpPrefetch();
    }
    if (prepareCancel && prepareTargetSettled()) settlePrepareWait();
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
    finishFade();
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
    for (const deck of decks) {
      try {
        deck.audio.pause();
      } catch {
        // Ignore.
      }
      deck.audio.removeEventListener("error", deck.errorHandler);
      deck.audio.removeEventListener("ended", deck.endedHandler);
      deck.audio.removeEventListener("timeupdate", deck.timeUpdateHandler);
    }
    decks.length = 0;
    activeDeck = null;
    cleanupResults();
    if (audioContext) {
      try {
        void audioContext.close().catch(() => {});
      } catch {
        // Closing a released context is best-effort.
      }
      audioContext = null;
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
    setDefaultLoop,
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
