import { describe, expect, it } from "vitest";
import {
  buildSegmentQueue,
  createSoundtrackController,
  DEFAULT_MUSIC_URL,
  type FetchLike,
  type SelectedTrack,
  type SoundtrackAudio,
  type SoundtrackAudioErrorListener,
  type SoundtrackControllerOptions,
} from "../src/soundtrack/index.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

class FakeAudio implements SoundtrackAudio {
  private currentSrc = "";
  readonly srcHistory: string[] = [];
  loop = false;
  muted = false;
  volume = 1;
  crossOrigin: string | null = null;
  preload = "";
  playCalls = 0;
  pauseCalls = 0;
  playResult: Promise<void> | void = Promise.resolve();
  readonly errorListeners = new Set<SoundtrackAudioErrorListener>();

  get src(): string {
    return this.currentSrc;
  }

  set src(value: string) {
    this.currentSrc = value;
    this.srcHistory.push(value);
  }

  play(): Promise<void> | void {
    this.playCalls += 1;
    return this.playResult;
  }

  pause(): void {
    this.pauseCalls += 1;
  }

  addEventListener(
    type: "error",
    listener: SoundtrackAudioErrorListener,
  ): void {
    if (type === "error") this.errorListeners.add(listener);
  }

  removeEventListener(
    _type: "error",
    listener: SoundtrackAudioErrorListener,
  ): void {
    this.errorListeners.delete(listener);
  }

  emitError(): void {
    for (const listener of [...this.errorListeners]) {
      listener(new Event("error"));
    }
  }
}

type TrackSpec = {
  title?: string;
  artist?: string;
  preview: string | null;
};

interface BackendOptions {
  enabled?: boolean;
  tracks?: Record<string, TrackSpec>;
  cdn?:
    | ((url: string, init: RequestInit | undefined) => Promise<Response>)
    | undefined;
}

function createBackend(options: BackendOptions = {}) {
  let enabled = options.enabled ?? true;
  const tracks = options.tracks ?? {};
  const requests: string[] = [];
  const configCalls: string[] = [];
  const trackCalls: string[] = [];
  const cdnCalls: string[] = [];
  const fetchMock: FetchLike = async (url, init) => {
    requests.push(url);
    if (url === "/api/config") {
      configCalls.push(url);
      return jsonResponse({
        soundtrack: enabled,
        serverNlp: false,
        links: false,
      });
    }
    if (url.startsWith("/api/track/")) {
      trackCalls.push(url);
      const id = decodeURIComponent(url.slice("/api/track/".length));
      const spec = tracks[id];
      if (!spec) return jsonResponse({ error: "not_found" }, 404);
      return jsonResponse({
        id,
        title: spec.title ?? `Track ${id}`,
        artist: spec.artist ?? `Artist ${id}`,
        preview: spec.preview,
      });
    }
    if (url.startsWith("https://cdn.example/")) {
      cdnCalls.push(url);
      if (options.cdn) return options.cdn(url, init);
      return new Response(`audio-bytes:${url}`, { status: 200 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  return {
    fetchMock,
    requests,
    configCalls,
    trackCalls,
    cdnCalls,
    setEnabled(value: boolean) {
      enabled = value;
    },
  };
}

function makeTracks(count: number): SelectedTrack[] {
  return Array.from({ length: count }, (_, index) => {
    const id = String(index + 1);
    return { id, title: `Track ${id}`, artist: `Artist ${id}` };
  });
}

function trackSpecs(count: number): Record<string, TrackSpec> {
  const specs: Record<string, TrackSpec> = {};
  for (let index = 1; index <= count; index++) {
    specs[String(index)] = {
      preview: `https://cdn.example/${index}.mp3`,
    };
  }
  return specs;
}

function setup(
  backend: ReturnType<typeof createBackend>,
  extra: Partial<SoundtrackControllerOptions> = {},
) {
  const audio = new FakeAudio();
  let clock = 0;
  let urlId = 0;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const controller = createSoundtrackController({
    fetch: backend.fetchMock,
    createAudio: () => audio,
    now: () => clock,
    createObjectUrl: () => {
      urlId += 1;
      const url = `blob:test/${urlId}`;
      createdUrls.push(url);
      return url;
    },
    revokeObjectUrl: (url) => {
      revokedUrls.push(url);
    },
    tickMs: 0,
    ...extra,
  });
  return {
    controller,
    audio,
    createdUrls,
    revokedUrls,
    advance(ms: number) {
      clock += ms;
    },
  };
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

const allDefault = { kind: "default" } as const;

describe("segment queue", () => {
  const kinds = (tracks: readonly SelectedTrack[]) =>
    buildSegmentQueue(tracks, { segmentCount: 10 }).map((entry) => entry.kind);

  it("fills only default music for zero tracks", () => {
    expect(kinds([])).toEqual(Array(10).fill("default"));
  });

  it("fills first N segments with tracks and the rest with default", () => {
    expect(kinds(makeTracks(1))).toEqual([
      "track",
      ...Array(9).fill("default"),
    ]);
    expect(kinds(makeTracks(3))).toEqual([
      "track",
      "track",
      "track",
      ...Array(7).fill("default"),
    ]);
    expect(kinds(makeTracks(9))).toEqual([
      ...Array(9).fill("track"),
      "default",
    ]);
  });

  it("uses tracks for all ten segments when ten are selected", () => {
    expect(kinds(makeTracks(10))).toEqual(Array(10).fill("track"));
  });

  it("uses only default music when soundtrack is disabled", () => {
    const queue = buildSegmentQueue(makeTracks(3), {
      segmentCount: 10,
      soundtrackEnabled: false,
    });
    expect(queue.every((entry) => entry.kind === "default")).toBe(true);
  });
});

describe("soundtrack controller", () => {
  it("stays on default music and makes no Deezer calls when soundtrack=false", async () => {
    const backend = createBackend({ enabled: false, tracks: trackSpecs(2) });
    const { controller, audio } = setup(backend);

    const flags = await controller.refreshConfig();
    expect(flags.soundtrack).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      configLoaded: true,
      soundtrackEnabled: false,
      mode: "default",
      state: "idle",
      ready: false,
    });

    controller.setTracks(makeTracks(2));
    let snapshot = controller.getSnapshot();
    expect(snapshot.selected).toEqual([]);
    expect(snapshot.queue.every((entry) => entry.kind === "default")).toBe(
      true,
    );

    await controller.prepare();
    snapshot = controller.getSnapshot();
    expect(snapshot).toMatchObject({ state: "ready", ready: true });
    expect(snapshot.current).toEqual(allDefault);
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.loop).toBe(true);
    expect(backend.trackCalls).toEqual([]);
    expect(backend.cdnCalls).toEqual([]);
    expect(audio.playCalls).toBe(0);

    expect(controller.play()).toBe(true);
    expect(audio.playCalls).toBe(1);
    expect(controller.getSnapshot().state).toBe("default");
    controller.dispose();
  });

  it("plays only default music with zero tracks and freezes progress on pause", async () => {
    const backend = createBackend({ enabled: true });
    const { controller, audio, advance } = setup(backend);

    await controller.prepare();
    expect(backend.configCalls).toHaveLength(1);
    expect(backend.trackCalls).toEqual([]);
    let snapshot = controller.getSnapshot();
    expect(snapshot).toMatchObject({
      state: "ready",
      ready: true,
      mode: "default",
      progress: 0,
    });
    expect(snapshot.queue).toHaveLength(10);
    expect(snapshot.queue.every((entry) => entry.kind === "default")).toBe(
      true,
    );
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.loop).toBe(true);

    expect(controller.play()).toBe(true);
    expect(audio.playCalls).toBe(1);
    expect(controller.getSnapshot().state).toBe("default");

    advance(7_500);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.25);
    controller.pause();
    expect(audio.pauseCalls).toBe(1);
    snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe("paused");
    expect(snapshot.paused).toBe(true);
    advance(10_000);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.25);

    controller.resume();
    expect(audio.playCalls).toBe(2);
    expect(controller.getSnapshot().state).toBe("default");
    advance(7_500);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.5);

    controller.setSegment(1, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.segmentIndex).toBe(1);
    expect(snapshot.progress).toBe(0);
    expect(snapshot.state).toBe("default");
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.playCalls).toBe(2);
    controller.dispose();
  });

  it("maps selected tracks to the first segments and default to the rest", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(3) });
    const { controller, audio, revokedUrls } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(3));
    await controller.prepare();

    let snapshot = controller.getSnapshot();
    expect(snapshot.queue.map((entry) => entry.kind)).toEqual([
      "track",
      "track",
      "track",
      ...Array(7).fill("default"),
    ]);
    expect(snapshot.mode).toBe("user");
    expect(snapshot.currentTrack?.id).toBe("1");
    expect(audio.src).toBe("blob:test/1");
    expect(audio.loop).toBe(false);

    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("playing");
    expect(audio.playCalls).toBe(1);

    controller.setSegment(1, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.currentTrack?.id).toBe("2");
    expect(audio.src).toBe("blob:test/2");
    expect(revokedUrls).toContain("blob:test/1");

    controller.setSegment(9, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.current).toEqual(allDefault);
    expect(snapshot.currentTrack).toBeNull();
    expect(snapshot.state).toBe("default");
    expect(snapshot.mode).toBe("user");
    expect(snapshot.selected).toHaveLength(3);
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.loop).toBe(true);
    expect(revokedUrls).toContain("blob:test/2");
    controller.dispose();
  });

  it("does not load default music while selected tracks are ready", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(10) });
    const { controller, audio, createdUrls } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(10));
    await controller.prepare();

    expect(
      controller.getSnapshot().queue.every((entry) => entry.kind === "track"),
    ).toBe(true);
    expect(controller.play()).toBe(true);
    controller.setSegment(1, { checkConfig: false });
    expect(audio.src).toBe(createdUrls[1]);
    expect(audio.loop).toBe(false);
    expect(audio.srcHistory).not.toContain(DEFAULT_MUSIC_URL);
    controller.dispose();
  });

  it("prefetches with two parallel workers, only ahead of the current segment", async () => {
    const gates = new Map<string, () => void>();
    let activeCdn = 0;
    let maxActive = 0;
    const trackRequests: string[] = [];
    const fetchMock: FetchLike = async (url) => {
      if (url === "/api/config") {
        return jsonResponse({
          soundtrack: true,
          serverNlp: false,
          links: false,
        });
      }
      if (url.startsWith("/api/track/")) {
        const id = url.slice("/api/track/".length);
        trackRequests.push(id);
        return jsonResponse({
          id,
          title: `Track ${id}`,
          artist: `Artist ${id}`,
          preview: `https://cdn.example/${id}.mp3`,
        });
      }
      if (url.startsWith("https://cdn.example/")) {
        activeCdn += 1;
        maxActive = Math.max(maxActive, activeCdn);
        await new Promise<void>((resolve) => {
          gates.set(url, resolve);
        });
        activeCdn -= 1;
        return new Response("audio", { status: 200 });
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const audio = new FakeAudio();
    let urlId = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => audio,
      now: () => 0,
      createObjectUrl: () => {
        urlId += 1;
        const url = `blob:test/${urlId}`;
        createdUrls.push(url);
        return url;
      },
      revokeObjectUrl: (url) => {
        revokedUrls.push(url);
      },
      tickMs: 0,
    });
    const release = (url: string) => {
      const resolve = gates.get(url);
      gates.delete(url);
      resolve?.();
    };

    await controller.refreshConfig();
    controller.setTracks(makeTracks(5));
    const prepared = controller.prepare({ timeoutMs: 5_000 });
    for (let i = 0; i < 10 && gates.size < 2; i++) await flush();
    expect([...gates.keys()].sort()).toEqual([
      "https://cdn.example/1.mp3",
      "https://cdn.example/2.mp3",
    ]);
    expect(maxActive).toBe(2);
    expect(trackRequests).not.toContain("4");

    release("https://cdn.example/1.mp3");
    release("https://cdn.example/2.mp3");
    await prepared;
    await flush();
    expect(controller.getSnapshot().ready).toBe(true);
    expect(gates.has("https://cdn.example/3.mp3")).toBe(true);
    expect(trackRequests).not.toContain("4");
    expect(maxActive).toBeLessThanOrEqual(2);

    controller.setSegment(1, { checkConfig: false });
    await flush();
    expect(createdUrls[0]).toBe("blob:test/1");
    expect(revokedUrls).toContain("blob:test/1");
    expect(gates.has("https://cdn.example/4.mp3")).toBe(true);
    expect(trackRequests).toContain("4");
    expect(maxActive).toBeLessThanOrEqual(2);

    for (const releaseGate of [...gates.values()]) releaseGate();
    gates.clear();
    await flush();
    controller.dispose();
  });

  it("falls back to the direct preview URL when blob fetch fails", async () => {
    const behaviors: Array<
      (url: string, init: RequestInit | undefined) => Promise<Response>
    > = [
      async () => new Response("err", { status: 500 }),
      async () => new Response("", { status: 200 }),
      async () => {
        throw new TypeError("network down");
      },
    ];
    for (const cdn of behaviors) {
      const backend = createBackend({
        enabled: true,
        tracks: trackSpecs(1),
        cdn,
      });
      const { controller, audio, createdUrls } = setup(backend);
      await controller.refreshConfig();
      controller.setTracks(makeTracks(1));
      await controller.prepare();
      const snapshot = controller.getSnapshot();
      expect(snapshot.current).toEqual({
        kind: "track",
        track: { id: "1", title: "Track 1", artist: "Artist 1" },
      });
      expect(audio.src).toBe("https://cdn.example/1.mp3");
      expect(audio.loop).toBe(false);
      expect(createdUrls).toEqual([]);
      expect(controller.play()).toBe(true);
      expect(controller.getSnapshot().state).toBe("playing");
      expect(audio.playCalls).toBe(1);
      controller.dispose();
    }
  });

  it("falls back to default music for null preview, missing track and 404", async () => {
    const scenarios: Array<Record<string, TrackSpec>> = [
      { "1": { preview: null } },
      {},
    ];
    for (const tracks of scenarios) {
      const backend = createBackend({ enabled: true, tracks });
      const { controller, audio } = setup(backend);
      await controller.refreshConfig();
      controller.setTracks(makeTracks(1));
      await controller.prepare();
      const snapshot = controller.getSnapshot();
      expect(snapshot).toMatchObject({
        state: "ready",
        ready: true,
        mode: "user",
      });
      expect(snapshot.current).toEqual(allDefault);
      expect(snapshot.currentTrack).toBeNull();
      expect(audio.src).toBe(DEFAULT_MUSIC_URL);
      expect(audio.loop).toBe(true);
      expect(backend.cdnCalls).toEqual([]);
      expect(controller.play()).toBe(true);
      expect(controller.getSnapshot().state).toBe("default");
      controller.dispose();
    }
  });

  it("disables soundtrack when track API answers 503", async () => {
    const trackCalls: string[] = [];
    const fetchMock: FetchLike = async (url) => {
      if (url === "/api/config") {
        return jsonResponse({
          soundtrack: true,
          serverNlp: false,
          links: false,
        });
      }
      if (url.startsWith("/api/track/")) {
        trackCalls.push(url);
        return jsonResponse({ error: "soundtrack_disabled" }, 503);
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const audio = new FakeAudio();
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => audio,
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
    });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(2));
    await controller.prepare();
    await flush();
    const snapshot = controller.getSnapshot();
    expect(snapshot.soundtrackEnabled).toBe(false);
    expect(snapshot.config.soundtrack).toBe(false);
    expect(snapshot.selected).toEqual([]);
    expect(snapshot.mode).toBe("default");
    expect(snapshot.state).toBe("ready");
    expect(snapshot.current).toEqual(allDefault);
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(trackCalls.length).toBeGreaterThanOrEqual(1);
    expect(trackCalls.length).toBeLessThanOrEqual(2);
    const trackCallsAfterDisable = trackCalls.length;
    controller.setSegment(1, { checkConfig: false });
    await flush();
    expect(trackCalls).toHaveLength(trackCallsAfterDisable);
    controller.dispose();
  });

  it("retries direct URL on blob audio error, then falls back to default", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audio, revokedUrls } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    expect(audio.src).toBe("blob:test/1");
    expect(audio.playCalls).toBe(1);

    audio.emitError();
    expect(audio.src).toBe("https://cdn.example/1.mp3");
    expect(controller.getSnapshot().state).toBe("playing");
    expect(controller.getSnapshot().currentTrack?.id).toBe("1");
    expect(audio.playCalls).toBe(2);
    expect(revokedUrls).toContain("blob:test/1");

    audio.emitError();
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.loop).toBe(true);
    expect(controller.getSnapshot().state).toBe("default");
    expect(controller.getSnapshot().current).toEqual(allDefault);
    expect(audio.playCalls).toBe(3);

    audio.emitError();
    expect(controller.getSnapshot().state).toBe("error");
    expect(controller.getSnapshot().error).toBe("default_music");
    controller.dispose();
  });

  it("falls back during ready when prefetched audio errors before play", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audio } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    expect(controller.getSnapshot().state).toBe("ready");
    expect(audio.playCalls).toBe(0);

    audio.emitError();
    expect(audio.src).toBe("https://cdn.example/1.mp3");
    expect(controller.getSnapshot().state).toBe("ready");
    expect(audio.playCalls).toBe(0);

    audio.emitError();
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(controller.getSnapshot().state).toBe("ready");
    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("default");
    expect(audio.playCalls).toBe(1);
    controller.dispose();
  });

  it("supports pause, resume, mute and dispose", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audio, advance, createdUrls, revokedUrls } =
      setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    controller.play();
    advance(6_000);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.2);

    controller.setMuted(true);
    expect(audio.muted).toBe(true);
    expect(controller.getSnapshot().muted).toBe(true);
    controller.toggleMute();
    expect(audio.muted).toBe(false);
    expect(controller.getSnapshot().muted).toBe(false);

    controller.togglePause();
    expect(controller.getSnapshot().state).toBe("paused");
    expect(audio.pauseCalls).toBe(1);
    advance(6_000);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.2);
    controller.togglePause();
    expect(controller.getSnapshot().state).toBe("playing");
    expect(audio.playCalls).toBe(2);
    advance(3_000);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.3);

    // Pause is idempotent and does not touch audio twice.
    controller.pause();
    controller.pause();
    expect(audio.pauseCalls).toBe(2);

    const listenerCountBefore = audio.errorListeners.size;
    expect(listenerCountBefore).toBe(1);
    controller.dispose();
    expect(audio.errorListeners.size).toBe(0);
    expect(audio.pauseCalls).toBeGreaterThanOrEqual(3);
    expect(revokedUrls).toContain(createdUrls[0]);
    controller.dispose();
    expect(controller.play()).toBe(false);
    controller.pause();
    controller.resume();
    controller.setSegment(2, { checkConfig: false });
    expect(audio.playCalls).toBe(2);
    await expect(controller.prepare()).resolves.toBeUndefined();
  });

  it("checks /api/config at segment boundaries and disables Deezer mid-playback", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(3) });
    const { controller, audio, createdUrls, revokedUrls } = setup(backend);
    await controller.refreshConfig();
    expect(backend.configCalls).toHaveLength(1);
    controller.setTracks(makeTracks(3));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("playing");
    expect(controller.getSnapshot().currentTrack?.id).toBe("1");
    const trackCallsBefore = backend.trackCalls.length;
    const createdBefore = [...createdUrls];
    expect(createdBefore.length).toBeGreaterThanOrEqual(2);

    backend.setEnabled(false);
    controller.setSegment(1);
    await flush();
    await flush();

    const snapshot = controller.getSnapshot();
    expect(backend.configCalls.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.soundtrackEnabled).toBe(false);
    expect(snapshot.config.soundtrack).toBe(false);
    expect(snapshot.configLoaded).toBe(true);
    expect(snapshot.selected).toEqual([]);
    expect(snapshot.mode).toBe("default");
    expect(snapshot.queue.every((entry) => entry.kind === "default")).toBe(
      true,
    );
    expect(snapshot.current).toEqual(allDefault);
    expect(snapshot.currentTrack).toBeNull();
    expect(snapshot.state).toBe("default");
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.loop).toBe(true);
    expect(audio.playCalls).toBeGreaterThanOrEqual(2);
    for (const url of createdBefore) {
      expect(revokedUrls).toContain(url);
    }
    expect(backend.trackCalls).toHaveLength(trackCallsBefore);

    controller.setSegment(2);
    await flush();
    expect(controller.getSnapshot().current).toEqual(allDefault);
    expect(controller.getSnapshot().state).toBe("default");
    expect(backend.trackCalls).toHaveLength(trackCallsBefore);
    controller.dispose();
  });

  it("does not re-check config for the same segment once loaded", async () => {
    const backend = createBackend({ enabled: true });
    const { controller } = setup(backend);
    await controller.refreshConfig();
    expect(backend.configCalls).toHaveLength(1);
    controller.setSegment(0);
    await flush();
    expect(backend.configCalls).toHaveLength(1);
    controller.setSegment(1);
    await flush();
    expect(backend.configCalls).toHaveLength(2);
    controller.setSegment(1);
    await flush();
    expect(backend.configCalls).toHaveLength(2);
    controller.dispose();
  });

  it("falls back to default music when initial prefetch exceeds timeout", async () => {
    let aborted = false;
    const pendingTracks: string[] = [];
    const fetchMock: FetchLike = async (url, init) => {
      if (url === "/api/config") {
        return jsonResponse({
          soundtrack: true,
          serverNlp: false,
          links: false,
        });
      }
      if (url.startsWith("/api/track/")) {
        pendingTracks.push(url);
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
        });
        return new Promise<Response>(() => {});
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const audio = new FakeAudio();
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => audio,
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
    });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(2));
    await controller.prepare({ timeoutMs: 0 });
    const snapshot = controller.getSnapshot();
    expect(snapshot.ready).toBe(true);
    expect(snapshot.state).toBe("ready");
    expect(snapshot.mode).toBe("user");
    expect(snapshot.selected).toHaveLength(2);
    expect(snapshot.current).toEqual(allDefault);
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.playCalls).toBe(0);
    expect(pendingTracks).toHaveLength(2);
    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("default");
    controller.dispose();
    expect(aborted).toBe(true);
  });

  it("fails closed when config response is invalid", async () => {
    const fetchMock: FetchLike = async () =>
      jsonResponse({ soundtrack: true, serverNlp: false });
    const audio = new FakeAudio();
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => audio,
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
    });
    controller.setTracks(makeTracks(1));
    await controller.refreshConfig();
    expect(controller.getSnapshot().soundtrackEnabled).toBe(false);
    expect(controller.getSnapshot().selected).toEqual([]);
    await controller.prepare();
    expect(controller.getSnapshot().state).toBe("ready");
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    controller.dispose();
  });

  it("switches 30 s seeded chunks on the same audio element across segments", async () => {
    const backend = createBackend({ enabled: true });
    const { controller, audio } = setup(backend);
    await controller.prepare();
    expect(controller.play()).toBe(true);
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.playCalls).toBe(1);

    controller.setDefaultMusicUrlForSegment(0, "blob:music/0");
    expect(audio.src).toBe("blob:music/0");
    expect(audio.loop).toBe(true);
    expect(audio.playCalls).toBe(2);

    controller.setDefaultMusicUrlForSegment(1, "blob:music/1");
    expect(audio.src).toBe("blob:music/0");
    controller.setSegment(1, { checkConfig: false });
    expect(audio.src).toBe("blob:music/1");
    expect(audio.playCalls).toBe(3);
    expect(controller.getSnapshot().state).toBe("default");

    controller.setSegment(2, { checkConfig: false });
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.playCalls).toBe(4);
    controller.setDefaultMusicUrlForSegment(2, "blob:music/2");
    expect(audio.src).toBe("blob:music/2");
    expect(audio.playCalls).toBe(5);

    controller.setSegment(0, { checkConfig: false });
    expect(audio.src).toBe("blob:music/0");
    expect(audio.playCalls).toBe(6);

    controller.clearDefaultMusicUrls();
    controller.setSegment(1, { checkConfig: false });
    expect(audio.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio.playCalls).toBe(7);
    controller.dispose();
  });

  it("routes volume through a Web Audio GainNode, persists it and falls back without AudioContext", async () => {
    const graph: { gain: { value: number } | null } = { gain: null };
    let resumed = 0;
    let connected = 0;
    class FakeGainNode {
      gain = { value: 0 };
      connect() {
        return this;
      }
    }
    class FakeSourceNode {
      connect() {
        connected += 1;
        return this;
      }
    }
    class FakeAudioContext {
      state = "suspended";
      destination = {};
      createGain() {
        const node = new FakeGainNode();
        graph.gain = node.gain;
        return node;
      }
      createMediaElementSource() {
        return new FakeSourceNode();
      }
      resume() {
        resumed += 1;
        this.state = "running";
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    }
    const scope = globalThis as unknown as { AudioContext?: unknown };
    const original = scope.AudioContext;
    scope.AudioContext = FakeAudioContext;
    try {
      const values = new Map<string, string>([["tgwrapped.volume", "0.35"]]);
      const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
          values.set(key, value);
        },
      };
      const backend = createBackend({ enabled: true });
      const { controller, audio } = setup(backend, { storage });
      expect(controller.getSnapshot().volume).toBeCloseTo(0.35);
      await controller.prepare();
      expect(controller.play()).toBe(true);
      expect(connected).toBe(1);
      expect(resumed).toBe(1);
      expect(graph.gain?.value).toBeCloseTo(0.35);
      expect(audio.crossOrigin).toBe("anonymous");
      expect(audio.volume).toBe(1);

      controller.setVolume(0.62);
      expect(graph.gain?.value).toBeCloseTo(0.62);
      expect(controller.getSnapshot().volume).toBeCloseTo(0.62);
      expect(values.get("tgwrapped.volume")).toBe("0.62");
      controller.setVolume(2);
      expect(controller.getSnapshot().volume).toBe(1);
      expect(values.get("tgwrapped.volume")).toBe("1");
      controller.setVolume(-1);
      expect(controller.getSnapshot().volume).toBe(0);
      controller.dispose();

      scope.AudioContext = undefined;
      const fallbackBackend = createBackend({ enabled: true });
      const fallback = setup(fallbackBackend, { storage });
      fallback.controller.setVolume(0.5);
      await fallback.controller.prepare();
      expect(fallback.audio.volume).toBeCloseTo(0.5);
      fallback.controller.setVolume(0.75);
      expect(fallback.audio.volume).toBeCloseTo(0.75);
      fallback.controller.dispose();
    } finally {
      if (original === undefined) delete scope.AudioContext;
      else scope.AudioContext = original;
    }
  });
});
