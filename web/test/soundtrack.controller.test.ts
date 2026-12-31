import { describe, expect, it } from "vitest";
import {
  buildSegmentQueue,
  createSoundtrackController,
  DEFAULT_MUSIC_URL,
  type FetchLike,
  isValidTrackSelection,
  type SelectedTrack,
  type SoundtrackAudio,
  type SoundtrackAudioErrorListener,
  type SoundtrackController,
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
  currentTime = 0;
  duration = 0;
  paused = true;
  playCalls = 0;
  pauseCalls = 0;
  playResult: Promise<void> | void = Promise.resolve();
  readonly listeners = new Map<string, Set<SoundtrackAudioErrorListener>>();

  get src(): string {
    return this.currentSrc;
  }

  set src(value: string) {
    this.currentSrc = value;
    this.srcHistory.push(value);
    this.currentTime = 0;
  }

  play(): Promise<void> | void {
    this.playCalls += 1;
    this.paused = false;
    return this.playResult;
  }

  pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
  }

  addEventListener(type: string, listener: SoundtrackAudioErrorListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: string,
    listener: SoundtrackAudioErrorListener,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: "ended" | "error" | "timeupdate"): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(new Event(type));
    }
  }

  listenerCount(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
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

// Keeps the original selection order so queue assertions stay readable.
const keepOrder = () => 0.999999;

function setup(
  backend: ReturnType<typeof createBackend>,
  extra: Partial<SoundtrackControllerOptions> = {},
) {
  const audios: FakeAudio[] = [];
  let clock = 0;
  let urlId = 0;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const controller = createSoundtrackController({
    fetch: backend.fetchMock,
    createAudio: () => {
      const audio = new FakeAudio();
      audios.push(audio);
      return audio;
    },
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
    crossfadeMs: 0,
    random: keepOrder,
    ...extra,
  });
  return {
    controller,
    audios,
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

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function playingAudios(audios: readonly FakeAudio[]): FakeAudio[] {
  return audios.filter((audio) => !audio.paused && audio.playCalls > 0);
}

function activeAudio(
  audios: readonly FakeAudio[],
  controller: SoundtrackController,
): FakeAudio {
  const snapshot = controller.getSnapshot();
  const trackId =
    snapshot.current.kind === "track" ? snapshot.current.track.id : null;
  const url = trackId === null ? null : `https://cdn.example/${trackId}.mp3`;
  const candidates = audios.filter((audio) => {
    if (audio.src === "") return false;
    if (url === null)
      return (
        audio.src === DEFAULT_MUSIC_URL || audio.src.startsWith("blob:music/")
      );
    return audio.src.startsWith("blob:test/") || audio.src === url;
  });
  const playing = candidates.filter((audio) => !audio.paused);
  const pool = playing.length > 0 ? playing : candidates;
  const last = pool[pool.length - 1];
  if (!last) throw new Error("no active audio deck");
  return last;
}

const allDefault = { kind: "default" } as const;

describe("segment queue", () => {
  const kinds = (tracks: readonly SelectedTrack[], random = keepOrder) =>
    buildSegmentQueue(tracks, { segmentCount: 10, random }).map(
      (entry) => entry.kind,
    );

  it("fills only default music for zero tracks", () => {
    expect(kinds([])).toEqual(Array(10).fill("default"));
  });

  it("repeats the selected track across every segment when only one is chosen", () => {
    const queue = buildSegmentQueue(makeTracks(1), {
      segmentCount: 10,
      random: keepOrder,
    });
    expect(queue.every((entry) => entry.kind === "track")).toBe(true);
    expect(
      queue.map((entry) =>
        entry.kind === "track" ? entry.track.id : "default",
      ),
    ).toEqual(Array(10).fill("1"));
  });

  it("assigns tracks to all ten segments with repeats when fewer than ten are selected", () => {
    const queue = buildSegmentQueue(makeTracks(3), {
      segmentCount: 10,
      random: keepOrder,
    });
    expect(kinds(makeTracks(3))).toEqual(Array(10).fill("track"));
    expect(
      queue.map((entry) =>
        entry.kind === "track" ? entry.track.id : "default",
      ),
    ).toEqual(["1", "2", "3", "1", "2", "3", "1", "2", "3", "1"]);
  });

  it("uses tracks for all ten segments when ten are selected", () => {
    const queue = buildSegmentQueue(makeTracks(10), {
      segmentCount: 10,
      random: keepOrder,
    });
    expect(kinds(makeTracks(10))).toEqual(Array(10).fill("track"));
    expect(
      new Set(
        queue.map((entry) => (entry.kind === "track" ? entry.track.id : "")),
      ).size,
    ).toBe(10);
  });

  it("shuffles the playlist randomly and never places the same track twice in a row", () => {
    let seed = 123456789;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const queue = buildSegmentQueue(makeTracks(5), {
      segmentCount: 10,
      random,
    });
    const ids = queue.map((entry) =>
      entry.kind === "track" ? entry.track.id : "default",
    );
    expect(ids).toHaveLength(10);
    expect(ids.every((id) => id !== "default")).toBe(true);
    expect(new Set(ids)).toEqual(new Set(["1", "2", "3", "4", "5"]));
    for (let index = 1; index < ids.length; index += 1) {
      expect(ids[index]).not.toBe(ids[index - 1]);
    }
  });

  it("uses only default music when soundtrack is disabled", () => {
    const queue = buildSegmentQueue(makeTracks(3), {
      segmentCount: 10,
      soundtrackEnabled: false,
    });
    expect(queue.every((entry) => entry.kind === "default")).toBe(true);
  });

  it("requires zero or at least five tracks for a custom soundtrack", () => {
    expect(isValidTrackSelection(0)).toBe(true);
    expect(isValidTrackSelection(1)).toBe(false);
    expect(isValidTrackSelection(4)).toBe(false);
    expect(isValidTrackSelection(5)).toBe(true);
    expect(isValidTrackSelection(10)).toBe(true);
  });
});

describe("soundtrack controller", () => {
  it("stays on default music and makes no Deezer calls when soundtrack=false", async () => {
    const backend = createBackend({ enabled: false, tracks: trackSpecs(2) });
    const { controller, audios } = setup(backend);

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
    const audio = audios[0];
    expect(audio?.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio?.loop).toBe(false);
    expect(backend.trackCalls).toEqual([]);
    expect(backend.cdnCalls).toEqual([]);
    expect(audio?.playCalls).toBe(0);

    expect(controller.play()).toBe(true);
    expect(audio?.playCalls).toBe(1);
    expect(controller.getSnapshot().state).toBe("default");
    controller.dispose();
  });

  it("plays only default music with zero tracks and freezes progress on pause", async () => {
    const backend = createBackend({ enabled: true });
    const { controller, audios, advance } = setup(backend);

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
    const audio = audios[0];
    expect(audio?.src).toBe(DEFAULT_MUSIC_URL);
    expect(audio?.loop).toBe(false);

    expect(controller.play()).toBe(true);
    expect(audio?.playCalls).toBe(1);
    expect(controller.getSnapshot().state).toBe("default");

    advance(7_500);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.25);
    controller.pause();
    expect(audio?.pauseCalls).toBe(1);
    snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe("paused");
    expect(snapshot.paused).toBe(true);
    advance(10_000);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.25);

    controller.resume();
    expect(audio?.playCalls).toBe(2);
    expect(controller.getSnapshot().state).toBe("default");
    advance(7_500);
    expect(controller.getSnapshot().progress).toBeCloseTo(0.5);

    controller.setSegment(1, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.segmentIndex).toBe(1);
    expect(snapshot.progress).toBe(0);
    expect(snapshot.state).toBe("default");
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    controller.dispose();
  });

  it("assigns random tracks to every segment and keeps playing them when navigating back", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(3) });
    const { controller, audios, revokedUrls } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(3));
    await controller.prepare();

    let snapshot = controller.getSnapshot();
    expect(snapshot.queue.map((entry) => entry.kind)).toEqual(
      Array(10).fill("track"),
    );
    expect(
      snapshot.queue.map((entry) =>
        entry.kind === "track" ? entry.track.id : "default",
      ),
    ).toEqual(["1", "2", "3", "1", "2", "3", "1", "2", "3", "1"]);
    expect(snapshot.mode).toBe("user");
    expect(snapshot.currentTrack?.id).toBe("1");
    const first = activeAudio(audios, controller);
    expect(first.src).toBe("blob:test/1");
    expect(first.loop).toBe(false);

    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("playing");
    expect(first.playCalls).toBe(1);

    controller.setSegment(1, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.currentTrack?.id).toBe("2");
    const second = activeAudio(audios, controller);
    expect(second.src).toBe("blob:test/2");
    expect(second.playCalls).toBe(1);
    expect(first.paused).toBe(true);
    // Loaded tracks stay cached so going back is instant.
    expect(revokedUrls).not.toContain("blob:test/1");

    controller.setSegment(0, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.currentTrack?.id).toBe("1");
    expect(activeAudio(audios, controller).src).toBe("blob:test/1");
    expect(activeAudio(audios, controller).paused).toBe(false);
    expect(revokedUrls).not.toContain("blob:test/1");

    // Segment 3 repeats track 1: the same audio keeps playing without a restart.
    const playsBefore = activeAudio(audios, controller).playCalls;
    controller.setSegment(3, { checkConfig: false });
    snapshot = controller.getSnapshot();
    expect(snapshot.currentTrack?.id).toBe("1");
    expect(activeAudio(audios, controller).src).toBe("blob:test/1");
    expect(activeAudio(audios, controller).playCalls).toBe(playsBefore);
    expect(playingAudios(audios)).toHaveLength(1);
    controller.dispose();
  });

  it("does not load default music while selected tracks cover every segment", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(10) });
    const { controller, audios } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(10));
    await controller.prepare();

    expect(
      controller.getSnapshot().queue.every((entry) => entry.kind === "track"),
    ).toBe(true);
    expect(controller.play()).toBe(true);
    controller.setSegment(1, { checkConfig: false });
    expect(activeAudio(audios, controller).src).toMatch(/^blob:test\//);
    expect(activeAudio(audios, controller).loop).toBe(false);
    for (const audio of audios) {
      expect(audio.srcHistory).not.toContain(DEFAULT_MUSIC_URL);
    }
    controller.dispose();
  });

  it("prefetches every unique track with bounded concurrency and keeps them for backward jumps", async () => {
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
    const audios: FakeAudio[] = [];
    let urlId = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio;
      },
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
      crossfadeMs: 0,
      random: keepOrder,
    });
    const release = (url: string) => {
      const resolve = gates.get(url);
      gates.delete(url);
      resolve?.();
    };

    await controller.refreshConfig();
    controller.setTracks(makeTracks(5));
    const prepared = controller.prepare({ timeoutMs: 5_000 });
    for (let i = 0; i < 10 && gates.size < 3; i++) await flush();
    expect([...gates.keys()].sort()).toEqual([
      "https://cdn.example/1.mp3",
      "https://cdn.example/2.mp3",
      "https://cdn.example/3.mp3",
    ]);
    expect(maxActive).toBe(3);
    expect(trackRequests).not.toContain("4");

    release("https://cdn.example/1.mp3");
    await prepared;
    for (let i = 0; i < 10 && !gates.has("https://cdn.example/4.mp3"); i++) {
      await flush();
    }
    expect(controller.getSnapshot().ready).toBe(true);
    expect(gates.has("https://cdn.example/4.mp3")).toBe(true);
    expect(maxActive).toBeLessThanOrEqual(3);

    // Release the rest so every unique track is cached.
    for (let round = 0; round < 8; round++) {
      for (const url of [...gates.keys()]) release(url);
      await flush();
    }
    expect(trackRequests).toEqual(["1", "2", "3", "4", "5"]);
    expect(maxActive).toBeLessThanOrEqual(3);

    expect(controller.play()).toBe(true);
    controller.setSegment(2, { checkConfig: false });
    expect(controller.getSnapshot().currentTrack?.id).toBe("3");
    controller.setSegment(0, { checkConfig: false });
    expect(controller.getSnapshot().currentTrack?.id).toBe("1");
    expect(activeAudio(audios, controller).src).toBe("blob:test/1");
    expect(revokedUrls).toEqual([]);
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
      const { controller, audios, createdUrls } = setup(backend);
      await controller.refreshConfig();
      controller.setTracks(makeTracks(1));
      await controller.prepare();
      const snapshot = controller.getSnapshot();
      expect(snapshot.current).toEqual({
        kind: "track",
        track: { id: "1", title: "Track 1", artist: "Artist 1" },
      });
      const audio = activeAudio(audios, controller);
      expect(audio.src).toBe("https://cdn.example/1.mp3");
      expect(audio.loop).toBe(true);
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
      const { controller, audios } = setup(backend);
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
      const audio = activeAudio(audios, controller);
      expect(audio.src).toBe(DEFAULT_MUSIC_URL);
      expect(audio.loop).toBe(false);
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
    const audios: FakeAudio[] = [];
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio;
      },
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
      crossfadeMs: 0,
      random: keepOrder,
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
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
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
    const { controller, audios, revokedUrls } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    const blobAudio = activeAudio(audios, controller);
    expect(blobAudio.src).toBe("blob:test/1");
    expect(blobAudio.playCalls).toBe(1);

    blobAudio.emit("error");
    const directAudio = activeAudio(audios, controller);
    expect(directAudio.src).toBe("https://cdn.example/1.mp3");
    expect(controller.getSnapshot().state).toBe("playing");
    expect(controller.getSnapshot().currentTrack?.id).toBe("1");
    expect(directAudio.playCalls).toBe(1);
    expect(revokedUrls).toContain("blob:test/1");

    directAudio.emit("error");
    const defaultAudio = activeAudio(audios, controller);
    expect(defaultAudio.src).toBe(DEFAULT_MUSIC_URL);
    expect(defaultAudio.loop).toBe(false);
    expect(controller.getSnapshot().state).toBe("default");
    expect(controller.getSnapshot().current).toEqual(allDefault);
    expect(defaultAudio.paused).toBe(false);
    expect(defaultAudio.playCalls).toBeGreaterThanOrEqual(1);
    const defaultPlays = defaultAudio.playCalls;

    defaultAudio.emit("error");
    expect(controller.getSnapshot().state).toBe("error");
    expect(controller.getSnapshot().error).toBe("default_music");
    expect(defaultAudio.playCalls).toBe(defaultPlays);
    controller.dispose();
  });

  it("falls back during ready when prefetched audio errors before play", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audios } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    expect(controller.getSnapshot().state).toBe("ready");
    expect(playingAudios(audios)).toHaveLength(0);

    const first = activeAudio(audios, controller);
    first.emit("error");
    expect(activeAudio(audios, controller).src).toBe(
      "https://cdn.example/1.mp3",
    );
    expect(controller.getSnapshot().state).toBe("ready");
    expect(playingAudios(audios)).toHaveLength(0);

    activeAudio(audios, controller).emit("error");
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    expect(controller.getSnapshot().state).toBe("ready");
    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("default");
    expect(activeAudio(audios, controller).playCalls).toBe(1);
    controller.dispose();
  });

  it("supports pause, resume, mute and dispose", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audios, advance, createdUrls, revokedUrls } =
      setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    controller.play();
    const audio = activeAudio(audios, controller);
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

    controller.dispose();
    for (const item of audios) expect(item.listenerCount()).toBe(0);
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

  it("keeps the track looping and restarts it if the element still reports ended", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audios } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    controller.play();
    const audio = activeAudio(audios, controller);
    expect(audio.loop).toBe(true);
    expect(audio.playCalls).toBe(1);

    audio.currentTime = 30;
    audio.emit("ended");
    expect(audio.playCalls).toBe(2);
    expect(audio.currentTime).toBe(0);

    controller.pause();
    audio.emit("ended");
    expect(audio.playCalls).toBe(2);
    controller.resume();
    expect(audio.playCalls).toBe(3);
    controller.dispose();
  });

  it("checks /api/config at segment boundaries and disables Deezer mid-playback", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(3) });
    const { controller, audios, createdUrls, revokedUrls } = setup(backend);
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
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    expect(activeAudio(audios, controller).loop).toBe(false);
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

  it("starts with default music when prefetch times out, then switches to the track once it arrives", async () => {
    const gates = new Map<string, () => void>();
    const pendingTracks: string[] = [];
    const fetchMock: FetchLike = async (url) => {
      if (url === "/api/config") {
        return jsonResponse({
          soundtrack: true,
          serverNlp: false,
          links: false,
        });
      }
      if (url.startsWith("/api/track/")) {
        pendingTracks.push(url);
        const id = url.slice("/api/track/".length);
        return jsonResponse({
          id,
          title: `Track ${id}`,
          artist: `Artist ${id}`,
          preview: `https://cdn.example/${id}.mp3`,
        });
      }
      if (url.startsWith("https://cdn.example/")) {
        await new Promise<void>((resolve) => {
          gates.set(url, resolve);
        });
        return new Response("audio", { status: 200 });
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const audios: FakeAudio[] = [];
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio;
      },
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
      crossfadeMs: 0,
      random: keepOrder,
    });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(2));
    await controller.prepare({ timeoutMs: 0 });
    let snapshot = controller.getSnapshot();
    expect(snapshot.ready).toBe(true);
    expect(snapshot.state).toBe("ready");
    expect(snapshot.mode).toBe("user");
    expect(snapshot.selected).toHaveLength(2);
    expect(snapshot.current).toEqual(allDefault);
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    expect(activeAudio(audios, controller).playCalls).toBe(0);
    expect(pendingTracks).toHaveLength(2);

    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().state).toBe("default");
    const defaultAudio = activeAudio(audios, controller);
    expect(defaultAudio.playCalls).toBe(1);

    // The track finishes loading later: playback fades to it without a pause.
    const resolve = gates.get("https://cdn.example/1.mp3");
    resolve?.();
    for (
      let i = 0;
      i < 10 && controller.getSnapshot().state !== "playing";
      i++
    ) {
      await flush();
    }
    snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe("playing");
    expect(snapshot.currentTrack?.id).toBe("1");
    const trackAudio = activeAudio(audios, controller);
    expect(trackAudio.src).toBe("blob:test/1");
    expect(trackAudio.paused).toBe(false);
    expect(defaultAudio.paused).toBe(true);
    controller.dispose();
  });

  it("starts playback automatically when play() was requested while loading", async () => {
    let release: (() => void) | null = null;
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
        return jsonResponse({
          id,
          title: `Track ${id}`,
          artist: `Artist ${id}`,
          preview: `https://cdn.example/${id}.mp3`,
        });
      }
      if (url.startsWith("https://cdn.example/")) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return new Response("audio", { status: 200 });
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const audios: FakeAudio[] = [];
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio;
      },
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
      crossfadeMs: 0,
      random: keepOrder,
    });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    const prepared = controller.prepare({ timeoutMs: 5_000 });
    expect(controller.getSnapshot().state).toBe("loading");
    expect(controller.play()).toBe(true);
    expect(playingAudios(audios)).toHaveLength(0);
    for (let i = 0; i < 10 && release === null; i++) await flush();
    (release as (() => void) | null)?.();
    await prepared;
    await flush();
    const snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe("playing");
    expect(snapshot.ready).toBe(true);
    expect(playingAudios(audios)).toHaveLength(1);
    expect(activeAudio(audios, controller).src).toBe("blob:test/1");
    controller.dispose();
  });

  it("fails closed when config response is invalid", async () => {
    const fetchMock: FetchLike = async () =>
      jsonResponse({ soundtrack: true, serverNlp: false });
    const audios: FakeAudio[] = [];
    const controller = createSoundtrackController({
      fetch: fetchMock,
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio;
      },
      now: () => 0,
      createObjectUrl: () => "blob:test/1",
      revokeObjectUrl: () => {},
      tickMs: 0,
      crossfadeMs: 0,
      random: keepOrder,
    });
    controller.setTracks(makeTracks(1));
    await controller.refreshConfig();
    expect(controller.getSnapshot().soundtrackEnabled).toBe(false);
    expect(controller.getSnapshot().selected).toEqual([]);
    await controller.prepare();
    expect(controller.getSnapshot().state).toBe("ready");
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    controller.dispose();
  });

  it("switches 30 s seeded chunks across segments and back", async () => {
    const backend = createBackend({ enabled: true });
    const { controller, audios } = setup(backend);
    await controller.prepare();
    expect(controller.play()).toBe(true);
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    expect(activeAudio(audios, controller).playCalls).toBe(1);

    controller.setDefaultMusicUrlForSegment(0, "blob:music/0");
    expect(activeAudio(audios, controller).src).toBe("blob:music/0");
    expect(activeAudio(audios, controller).loop).toBe(false);
    expect(activeAudio(audios, controller).playCalls).toBe(1);

    controller.setDefaultMusicUrlForSegment(1, "blob:music/1");
    expect(activeAudio(audios, controller).src).toBe("blob:music/0");
    controller.setSegment(1, { checkConfig: false });
    expect(activeAudio(audios, controller).src).toBe("blob:music/1");
    expect(controller.getSnapshot().state).toBe("default");

    controller.setSegment(2, { checkConfig: false });
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    controller.setDefaultMusicUrlForSegment(2, "blob:music/2");
    expect(activeAudio(audios, controller).src).toBe("blob:music/2");

    controller.setSegment(0, { checkConfig: false });
    expect(activeAudio(audios, controller).src).toBe("blob:music/0");

    controller.clearDefaultMusicUrls();
    expect(activeAudio(audios, controller).src).toBe(DEFAULT_MUSIC_URL);
    controller.dispose();
  });

  it("crossfades between segment tracks without interrupting playback", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(2) });
    const { controller, audios } = setup(backend, { crossfadeMs: 70 });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(2));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    const first = activeAudio(audios, controller);
    expect(first.src).toBe("blob:test/1");
    // Fade-in from silence: starts quiet, then ramps up to the stored volume.
    expect(first.volume).toBeLessThan(0.8);
    for (let i = 0; i < 40 && first.volume < 0.79; i++) await sleep(20);
    expect(first.volume).toBeCloseTo(0.8);

    controller.setSegment(1, { checkConfig: false });
    // Both decks are audible during the crossfade; neither is paused yet.
    const audible = playingAudios(audios);
    expect(audible).toHaveLength(2);
    const incoming = audible.find((audio) => audio !== first);
    expect(incoming?.src).toBe("blob:test/2");
    expect(incoming?.volume).toBeLessThan(0.8);

    for (let i = 0; i < 40 && !first.paused; i++) await sleep(25);
    expect(first.paused).toBe(true);
    expect(first.volume).toBe(0);
    expect(incoming?.paused).toBe(false);
    expect(incoming?.volume).toBeCloseTo(0.8);
    expect(controller.getSnapshot().currentTrack?.id).toBe("2");
    controller.dispose();
  });

  it("fades in from silence on play and after resume", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(1) });
    const { controller, audios } = setup(backend, { crossfadeMs: 70 });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(1));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    const audio = activeAudio(audios, controller);
    expect(audio.volume).toBeLessThan(0.8);
    for (let i = 0; i < 40 && audio.volume < 0.79; i++) await sleep(20);
    expect(audio.volume).toBeCloseTo(0.8);

    controller.pause();
    expect(audio.paused).toBe(true);
    controller.resume();
    expect(audio.volume).toBeLessThan(0.8);
    for (let i = 0; i < 40 && audio.volume < 0.79; i++) await sleep(20);
    expect(audio.volume).toBeCloseTo(0.8);
    expect(audio.paused).toBe(false);
    controller.dispose();
  });

  it("crossfades to another random track when a preview ends inside one slide", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(3) });
    const { controller, audios } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(3));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    const first = activeAudio(audios, controller);
    expect(controller.getSnapshot().currentTrack?.id).toBe("1");

    first.emit("ended");
    const secondId = controller.getSnapshot().currentTrack?.id;
    expect(secondId).toBeDefined();
    expect(secondId).not.toBe("1");
    const second = activeAudio(audios, controller);
    expect(second.src).toBe(`blob:test/${secondId === "3" ? 3 : 2}`);
    expect(second.paused).toBe(false);
    expect(first.paused).toBe(true);

    second.emit("ended");
    const thirdId = controller.getSnapshot().currentTrack?.id;
    expect(thirdId).toBeDefined();
    expect(thirdId).not.toBe(secondId);
    expect(controller.getSnapshot().state).toBe("playing");
    controller.dispose();
  });

  it("crossfades before the preview ends using timeupdate", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(2) });
    const { controller, audios } = setup(backend, { crossfadeMs: 70 });
    await controller.refreshConfig();
    controller.setTracks(makeTracks(2));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    const first = activeAudio(audios, controller);
    for (let i = 0; i < 40 && first.volume < 0.79; i++) await sleep(20);

    first.duration = 30;
    first.currentTime = 29.8;
    first.emit("timeupdate");
    expect(controller.getSnapshot().currentTrack?.id).toBe("2");
    const playing = playingAudios(audios);
    expect(playing).toHaveLength(2);
    const incoming = playing.find((audio) => audio !== first);
    expect(incoming?.src).toBe("blob:test/2");
    for (let i = 0; i < 40 && !first.paused; i++) await sleep(25);
    expect(first.paused).toBe(true);
    expect(incoming?.paused).toBe(false);
    controller.dispose();
  });

  it("switches to the infinite default loop on the finale wishes and back", async () => {
    const backend = createBackend({ enabled: true, tracks: trackSpecs(2) });
    const { controller, audios } = setup(backend);
    await controller.refreshConfig();
    controller.setTracks(makeTracks(2));
    await controller.prepare();
    expect(controller.play()).toBe(true);
    expect(controller.getSnapshot().currentTrack?.id).toBe("1");

    controller.setDefaultLoop(true);
    let snapshot = controller.getSnapshot();
    expect(snapshot.current).toEqual(allDefault);
    expect(snapshot.currentTrack).toBeNull();
    let active = activeAudio(audios, controller);
    expect(active.src).toBe(DEFAULT_MUSIC_URL);
    expect(active.loop).toBe(true);
    expect(active.paused).toBe(false);

    controller.setDefaultLoop(false);
    snapshot = controller.getSnapshot();
    expect(snapshot.currentTrack?.id).toBe("1");
    active = activeAudio(audios, controller);
    expect(active.src).toBe("blob:test/1");
    expect(active.loop).toBe(false);
    expect(active.paused).toBe(false);
    controller.dispose();
  });

  it("advances to the next default chunk instead of repeating the same chunk within a slide", async () => {
    const backend = createBackend({ enabled: true });
    const { controller, audios } = setup(backend);
    await controller.prepare();
    controller.setDefaultMusicUrlForSegment(0, "blob:music/0");
    controller.setDefaultMusicUrlForSegment(1, "blob:music/1");
    expect(controller.play()).toBe(true);
    const first = activeAudio(audios, controller);
    expect(first.src).toBe("blob:music/0");
    expect(first.loop).toBe(false);

    first.emit("ended");
    const second = activeAudio(audios, controller);
    expect(second.src).toBe("blob:music/1");
    expect(second.paused).toBe(false);
    expect(first.paused).toBe(true);
    controller.dispose();
  });

  it("routes volume through Web Audio GainNodes, persists it and falls back without AudioContext", async () => {
    const gains: Array<{ value: number }> = [];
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
        gains.push(node.gain);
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
      const { controller, audios } = setup(backend, { storage });
      expect(controller.getSnapshot().volume).toBeCloseTo(0.35);
      await controller.prepare();
      expect(controller.play()).toBe(true);
      const audio = activeAudio(audios, controller);
      expect(connected).toBe(1);
      expect(resumed).toBe(1);
      expect(gains[0]?.value).toBeCloseTo(0.35);
      expect(audio.crossOrigin).toBe("anonymous");
      expect(audio.volume).toBe(1);

      controller.setVolume(0.62);
      expect(gains[0]?.value).toBeCloseTo(0.62);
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
      const fallbackAudio = fallback.audios[0];
      expect(fallbackAudio?.volume).toBeCloseTo(0.5);
      fallback.controller.setVolume(0.75);
      expect(fallbackAudio?.volume).toBeCloseTo(0.75);
      fallback.controller.dispose();
    } finally {
      if (original === undefined) delete scope.AudioContext;
      else scope.AudioContext = original;
    }
  });
});
