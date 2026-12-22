import type {
  Aggregates,
  ToneRequestItem,
  ToneResult,
} from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import type { DeckAnalysis } from "../src/shared/analysis.ts";
import {
  type ChatIdentity,
  createIndexedDbRestoreAdapter,
  createRestoreStore,
  Pass2NotCompletedError,
  RESTORE_TTL_MS,
  type RestoreSession,
  type RestoreStorageAdapter,
  type SaveStatsCheckpointInput,
  type StoredEntry,
  sameChatIdentity,
  sessionKey,
  stageSavesState,
} from "../src/state/index.ts";
import {
  confirmVerifyState,
  createVerifyState,
  renameChapter,
  setPrivacy,
  type VerifiedSettings,
} from "../src/ui/verify/logic.ts";

class MemoryAdapter implements RestoreStorageAdapter {
  readonly entries = new Map<string, unknown>();
  puts = 0;

  list(): Promise<StoredEntry[]> {
    return Promise.resolve(
      [...this.entries].map(([key, value]) => ({
        key,
        value: structuredClone(value),
      })),
    );
  }

  get(key: string): Promise<unknown | undefined> {
    if (!this.entries.has(key)) return Promise.resolve(undefined);
    return Promise.resolve(structuredClone(this.entries.get(key)));
  }

  put(key: string, value: unknown): Promise<void> {
    this.puts += 1;
    this.entries.set(key, structuredClone(value));
    return Promise.resolve();
  }

  delete(key: string): Promise<void> {
    this.entries.delete(key);
    return Promise.resolve();
  }

  clear(): Promise<void> {
    this.entries.clear();
    return Promise.resolve();
  }
}

const failingAdapter: RestoreStorageAdapter = {
  list: () => Promise.reject(new Error("INDEXED_DB_UNAVAILABLE")),
  get: () => Promise.reject(new Error("INDEXED_DB_UNAVAILABLE")),
  put: () => Promise.reject(new Error("INDEXED_DB_UNAVAILABLE")),
  delete: () => Promise.reject(new Error("INDEXED_DB_UNAVAILABLE")),
  clear: () => Promise.reject(new Error("INDEXED_DB_UNAVAILABLE")),
};

const T0 = Date.UTC(2026, 11, 22, 10, 0, 0);

function makeClock(start: number) {
  let current = start;
  return {
    now: () => current,
    set: (value: number) => {
      current = value;
    },
    advance: (ms: number) => {
      current += ms;
    },
  };
}

const identity: ChatIdentity = {
  chatId: "123456",
  fileSize: 4096,
  messageCount: 120,
};

const otherIdentity: ChatIdentity = {
  chatId: "654321",
  fileSize: 8192,
  messageCount: 300,
};

function makeAggregates(): Aggregates {
  return {
    meta: {
      tz: "UTC",
      firstMessageDay: "2026-01-01",
      lastMessageDay: "2026-12-21",
      chatKind: "group",
    },
    years: {
      "2026": {
        msgCount: 120,
        activeDays: 30,
        byDay: { "01-01": 4 },
        hourHist: Array.from({ length: 24 }, () => 0),
        weekdayHist: Array.from({ length: 7 }, () => 0),
        participants: { user1: { msgCount: 70 }, user2: { msgCount: 50 } },
        initiators: { user1: 3 },
        replyLatency: { median: 10, p90: 30, n: 40 },
        longestGapDays: 5,
        maxStreakDays: 7,
        topWords: [{ w: "привет", c: 10 }],
        topEmoji: [{ e: "🔥", c: 3 }],
      },
    },
  };
}

function makeAnalysis(): DeckAnalysis {
  return {
    year: 2026,
    chapters: { year: 2026, chapters: [{ chapterIndex: 0, name: "Зима" }] },
    spikeDay: { day: "2026-05-01" },
    wordLifecycle: { words: [] },
    thenNow: null,
    typoOfYear: null,
    riddles: { riddles: [] },
    tilt: { code: null },
    mirror: { cards: [] },
  } as unknown as DeckAnalysis;
}

function makeVerifiedSettings(): VerifiedSettings {
  let state = createVerifyState(
    {
      chat: {
        id: "123456",
        name: "Синтетика",
        type: "private_supergroup",
        kind: "group",
      },
      tz: "UTC",
      meId: null,
      participants: [
        { id: "user1", name: "Аня", msgCount: 70 },
        { id: "user2", name: "Борис", msgCount: 50 },
      ],
      firstMessageDay: "2026-01-01",
      lastMessageDay: "2026-12-21",
    },
    {
      exportMode: "full",
      chapters: [{ name: "Зима" }, { name: "Весна" }, { name: "Лето" }],
      year: 2026,
    },
  );
  state = renameChapter(state, 0, "Моя зима");
  state = setPrivacy(state, "hideNames", true);
  const result = confirmVerifyState(state);
  if (!result.ok) throw new Error("verify fixture is invalid");
  return result.settings;
}

const sample: ToneRequestItem[] = [
  { i: 0, text: "привет" },
  { i: 1, text: "как дела" },
];

const batch: ToneResult[] = [
  { i: 0, scores: { joy: 0.8 } },
  { i: 1, scores: { neutral: 0.6 } },
];

function setup(start = T0) {
  const adapter = new MemoryAdapter();
  const clock = makeClock(start);
  const store = createRestoreStore({ adapter, now: clock.now });
  return { adapter, clock, store };
}

function statsInput(
  overrides: Partial<SaveStatsCheckpointInput> = {},
): SaveStatsCheckpointInput {
  return {
    identity,
    aggregates: makeAggregates(),
    analysis: makeAnalysis(),
    pass2Completed: true,
    ...overrides,
  };
}

describe("restore stages", () => {
  it("saves state only for stats, verify and tone", () => {
    expect(stageSavesState("parse")).toBe(false);
    expect(stageSavesState("prefetch")).toBe(false);
    expect(stageSavesState("stats")).toBe(true);
    expect(stageSavesState("verify")).toBe(true);
    expect(stageSavesState("tone")).toBe(true);
  });

  it("derives a deterministic key from identity only", () => {
    expect(sessionKey(identity)).toBe(sessionKey({ ...identity }));
    expect(sessionKey(identity)).not.toBe(
      sessionKey({ ...identity, messageCount: 121 }),
    );
  });
});

describe("stats checkpoint (pass 2 gate)", () => {
  it("rejects saving unless pass2Completed is true and writes nothing", async () => {
    const { adapter, store } = setup();

    await expect(
      store.saveStatsCheckpoint(statsInput({ pass2Completed: false })),
    ).rejects.toBeInstanceOf(Pass2NotCompletedError);

    const missing = {
      identity,
      aggregates: makeAggregates(),
      analysis: makeAnalysis(),
    } as unknown as SaveStatsCheckpointInput;
    await expect(store.saveStatsCheckpoint(missing)).rejects.toBeInstanceOf(
      Pass2NotCompletedError,
    );

    expect(adapter.puts).toBe(0);
    expect(adapter.entries.size).toBe(0);
    expect(await store.listUnfinished()).toEqual([]);
  });

  it("saves aggregates, analysis and identity once pass 2 is confirmed", async () => {
    const { adapter, store } = setup();
    const aggregates = makeAggregates();
    const analysis = makeAnalysis();

    const saved = await store.saveStatsCheckpoint(
      statsInput({ aggregates, analysis }),
    );

    expect(saved.version).toBe(1);
    expect(saved.stage).toBe("stats");
    expect(saved.identity).toEqual(identity);
    expect(Object.keys(saved.identity).sort()).toEqual([
      "chatId",
      "fileSize",
      "messageCount",
    ]);
    expect(saved.createdAt).toBe(T0);
    expect(saved.updatedAt).toBe(T0);
    expect(saved.expiresAt).toBe(T0 + RESTORE_TTL_MS);
    expect(saved.stats?.aggregates).toEqual(aggregates);
    expect(saved.stats?.analysis).toEqual(analysis);
    expect(saved.verify).toBeUndefined();
    expect(saved.tone).toBeUndefined();

    // Stored data is isolated from caller mutations.
    const year = aggregates.years["2026"];
    if (year === undefined) throw new Error("missing fixture year");
    year.msgCount = 999;
    if (saved.stats === undefined) throw new Error("missing stats checkpoint");
    saved.stats.analysis = { year: 1999 } as DeckAnalysis;
    const restored = await store.getSession(identity);
    expect(restored?.stats?.aggregates.years["2026"]?.msgCount).toBe(120);
    expect(restored?.stats?.analysis.year).toBe(2026);
    expect(adapter.entries.size).toBe(1);
  });

  it("rejects invalid identities and malformed stats", async () => {
    const { adapter, store } = setup();
    await expect(
      store.saveStatsCheckpoint(
        statsInput({
          identity: { chatId: "1", fileSize: -1, messageCount: 2 },
        }),
      ),
    ).rejects.toThrow("INVALID_CHAT_IDENTITY");
    await expect(
      store.saveStatsCheckpoint(
        statsInput({ aggregates: null as unknown as Aggregates }),
      ),
    ).rejects.toThrow("INVALID_STATS_CHECKPOINT");
    expect(adapter.entries.size).toBe(0);
  });
});

describe("identity match", () => {
  it("restores only when chat id, file size and message count all match", async () => {
    const { store } = setup();
    await store.saveStatsCheckpoint(statsInput());

    expect(await store.getSession({ ...identity })).not.toBeNull();
    expect(
      await store.getSession({ ...identity, chatId: "other-chat" }),
    ).toBeNull();
    expect(await store.getSession({ ...identity, fileSize: 4097 })).toBeNull();
    expect(
      await store.getSession({ ...identity, messageCount: 119 }),
    ).toBeNull();

    expect(sameChatIdentity(identity, { ...identity })).toBe(true);
    expect(sameChatIdentity(identity, { ...identity, fileSize: 1 })).toBe(
      false,
    );
  });

  it("supports exports without a chat id but still matches all three fields", async () => {
    const { store } = setup();
    const noId: ChatIdentity = {
      chatId: null,
      fileSize: 2048,
      messageCount: 50,
    };
    await store.saveStatsCheckpoint(statsInput({ identity: noId }));

    expect(await store.getSession({ ...noId })).not.toBeNull();
    expect(await store.getSession({ ...noId, chatId: "1" })).toBeNull();
    expect(await store.getSession({ ...noId, messageCount: 51 })).toBeNull();
  });
});

describe("verify checkpoint", () => {
  it("stores verified settings, privacy and chapter names on top of stats", async () => {
    const { adapter, store } = setup();
    const settings = makeVerifiedSettings();
    await store.saveStatsCheckpoint(statsInput());

    const saved = await store.saveVerifyCheckpoint(identity, settings);

    expect(saved.stage).toBe("verify");
    expect(saved.verify).toEqual(settings);
    expect(saved.verify?.privacy.hideNames).toBe(true);
    expect(saved.verify?.chapters[0]?.name).toBe("Моя зима");
    expect(saved.stats).toBeDefined();
    expect(adapter.entries.size).toBe(1);

    const restored = await store.getSession(identity);
    expect(restored?.stage).toBe("verify");
    expect(restored?.verify).toEqual(settings);
    expect(restored?.stats?.aggregates.years["2026"]?.msgCount).toBe(120);
  });

  it("creates a verify-only session when stats were not saved", async () => {
    const { store } = setup();
    const settings = makeVerifiedSettings();
    const saved = await store.saveVerifyCheckpoint(identity, settings);
    expect(saved.stage).toBe("verify");
    expect(saved.stats).toBeUndefined();
    expect((await store.getSession(identity))?.verify).toEqual(settings);
  });
});

describe("tone checkpoint", () => {
  it("keeps sample and completed batches across partial saves", async () => {
    const { store } = setup();
    await store.saveStatsCheckpoint(statsInput());

    const withSample = await store.saveToneCheckpoint(identity, { sample });
    expect(withSample.stage).toBe("tone");
    expect(withSample.tone?.sample).toEqual(sample);
    expect(withSample.tone?.batches).toBeUndefined();

    const withBatch = await store.saveToneCheckpoint(identity, {
      batches: [batch],
    });
    expect(withBatch.tone?.sample).toEqual(sample);
    expect(withBatch.tone?.batches).toEqual([batch]);
    expect(withBatch.stats).toBeDefined();
  });

  it("erases the anonymized sample on completion and keeps batches", async () => {
    const { adapter, clock, store } = setup();
    await store.saveStatsCheckpoint(statsInput());
    await store.saveVerifyCheckpoint(identity, makeVerifiedSettings());
    await store.saveToneCheckpoint(identity, { sample, batches: [batch] });

    clock.advance(5_000);
    const completed = await store.completeToneCheckpoint(identity);

    expect(completed.stage).toBe("tone");
    expect(completed.tone?.sample).toBeUndefined();
    expect(Object.hasOwn(completed.tone ?? {}, "sample")).toBe(false);
    expect(completed.tone?.batches).toEqual([batch]);
    expect(completed.tone?.completedAt).toBe(T0 + 5_000);
    expect(completed.verify).toBeDefined();
    expect(completed.stats).toBeDefined();

    const stored = await store.getSession(identity);
    expect(stored?.tone?.sample).toBeUndefined();
    expect(stored?.tone?.batches).toEqual([batch]);

    const raw = adapter.entries.get(sessionKey(identity)) as RestoreSession;
    expect(raw.tone?.sample).toBeUndefined();
    expect(JSON.stringify(raw)).not.toContain("как дела");
  });

  it("accepts the final batches on completion", async () => {
    const { store } = setup();
    const finalBatch: ToneResult[] = [{ i: 1, scores: { joy: 0.9 } }];
    await store.saveToneCheckpoint(identity, { sample });

    const completed = await store.completeToneCheckpoint(identity, [
      batch,
      finalBatch,
    ]);
    expect(completed.tone?.sample).toBeUndefined();
    expect(completed.tone?.batches).toEqual([batch, finalBatch]);
  });
});

describe("TTL 7 days", () => {
  it("keeps a session just before expiry and purges it on list at 7 days", async () => {
    const { adapter, clock, store } = setup();
    await store.saveStatsCheckpoint(statsInput());

    clock.set(T0 + RESTORE_TTL_MS - 1);
    expect(await store.listUnfinished()).toHaveLength(1);

    clock.set(T0 + RESTORE_TTL_MS);
    expect(await store.listUnfinished()).toEqual([]);
    expect(adapter.entries.size).toBe(0);
  });

  it("purges expired records on open and reports the count", async () => {
    const { adapter, clock, store } = setup();
    await store.saveStatsCheckpoint(statsInput());
    await store.saveStatsCheckpoint(statsInput({ identity: otherIdentity }));

    clock.advance(RESTORE_TTL_MS);
    await store.open();
    expect(adapter.entries.size).toBe(0);
    expect(await store.purgeExpired()).toBe(0);

    await store.saveStatsCheckpoint(statsInput());
    clock.advance(RESTORE_TTL_MS + 1);
    expect(await store.purgeExpired()).toBe(1);
    expect(adapter.entries.size).toBe(0);
  });

  it("returns null and deletes an expired session on get", async () => {
    const { adapter, clock, store } = setup();
    await store.saveStatsCheckpoint(statsInput());

    clock.advance(RESTORE_TTL_MS);
    expect(await store.getSession(identity)).toBeNull();
    expect(adapter.entries.size).toBe(0);
  });

  it("refreshes expiresAt on every save and keeps createdAt", async () => {
    const { clock, store } = setup();
    const first = await store.saveStatsCheckpoint(statsInput());

    clock.advance(3 * 24 * 60 * 60 * 1000);
    const second = await store.saveVerifyCheckpoint(
      identity,
      makeVerifiedSettings(),
    );

    expect(second.createdAt).toBe(first.createdAt);
    expect(second.updatedAt).toBe(T0 + 3 * 24 * 60 * 60 * 1000);
    expect(second.expiresAt).toBe(
      T0 + 3 * 24 * 60 * 60 * 1000 + RESTORE_TTL_MS,
    );

    clock.set(T0 + RESTORE_TTL_MS);
    expect(await store.getSession(identity)).not.toBeNull();
  });

  it("drops corrupt or wrong-version records during list", async () => {
    const { adapter, store } = setup();
    await store.saveStatsCheckpoint(statsInput());
    await adapter.put("broken", { hello: "world" });
    await adapter.put("future", {
      ...((await store.getSession(identity)) as RestoreSession),
      version: 2,
    });

    const sessions = await store.listUnfinished();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.identity).toEqual(identity);
    expect(adapter.entries.has("broken")).toBe(false);
    expect(adapter.entries.has("future")).toBe(false);
  });
});

describe("delete, clear and listing", () => {
  it("deletes one session and keeps the others", async () => {
    const { adapter, store } = setup();
    await store.saveStatsCheckpoint(statsInput());
    await store.saveStatsCheckpoint(statsInput({ identity: otherIdentity }));

    await store.deleteSession(identity);

    expect(await store.getSession(identity)).toBeNull();
    expect(await store.getSession(otherIdentity)).not.toBeNull();
    expect(adapter.entries.size).toBe(1);
  });

  it("clears all sessions", async () => {
    const { adapter, store } = setup();
    await store.saveStatsCheckpoint(statsInput());
    await store.saveStatsCheckpoint(statsInput({ identity: otherIdentity }));

    await store.clearAll();
    expect(adapter.entries.size).toBe(0);
    expect(await store.listUnfinished()).toEqual([]);
  });

  it("lists unfinished sessions newest first and updates one record per identity", async () => {
    const { adapter, clock, store } = setup();
    await store.saveStatsCheckpoint(statsInput());
    clock.advance(1_000);
    await store.saveStatsCheckpoint(statsInput({ identity: otherIdentity }));
    clock.advance(1_000);
    await store.saveVerifyCheckpoint(identity, makeVerifiedSettings());

    const sessions = await store.listUnfinished();
    expect(sessions.map((session) => session.identity)).toEqual([
      identity,
      otherIdentity,
    ]);
    expect(sessions[0]?.stage).toBe("verify");
    expect(adapter.entries.size).toBe(2);
  });
});

describe("storage failures degrade softly", () => {
  it("acts as no saved state when the adapter fails", async () => {
    const clock = makeClock(T0);
    const store = createRestoreStore({
      adapter: failingAdapter,
      now: clock.now,
    });

    expect(await store.listUnfinished()).toEqual([]);
    expect(await store.getSession(identity)).toBeNull();
    await expect(store.open()).resolves.toBeUndefined();
    await expect(store.deleteSession(identity)).resolves.toBeUndefined();
    await expect(store.clearAll()).resolves.toBeUndefined();

    const saved = await store.saveStatsCheckpoint(statsInput());
    expect(saved.stage).toBe("stats");
  });

  it("browser adapter rejects without indexedDB and does not throw on import", async () => {
    if (typeof indexedDB !== "undefined") return;
    const adapter = createIndexedDbRestoreAdapter();
    await expect(adapter.list()).rejects.toThrow("INDEXED_DB_UNAVAILABLE");
    await expect(adapter.put("k", {})).rejects.toThrow(
      "INDEXED_DB_UNAVAILABLE",
    );
    const store = createRestoreStore({ adapter, now: makeClock(T0).now });
    expect(await store.listUnfinished()).toEqual([]);
  });
});
