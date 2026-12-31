import type { AiJobStatusResponse, ToneResult } from "@tgwrapped/contracts";
import { describe, expect, it, vi } from "vitest";
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { selectMirrorHighlightKinds } from "../src/deck/mirrorHighlights.ts";
import { aggregateNlpResults, applyNlpToDeck } from "../src/nlp/aggregator.ts";
import { makeNlpNameScrubber, scrubTextForNlp } from "../src/nlp/deidentify.ts";
import {
  createFallbackNlpStore,
  InMemoryNlpStore,
  type NlpCheckpoint,
  type NlpStore,
} from "../src/nlp/nlpStore.ts";
import {
  type AiTransport,
  createHttpAiTransport,
  NlpQueueClientError,
} from "../src/nlp/queueClient.ts";
import { runNlpSession } from "../src/nlp/runner.ts";
import { buildNlpSample, type NlpSampleItem } from "../src/nlp/sampler.ts";
import {
  decryptAuthorToken,
  encryptAuthorToken,
  generateSessionAuthorKey,
} from "../src/nlp/sessionCrypto.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";

const NAMES = ["Аня", "Миша", "Борис", "Вера", "Гоша", "Синтетическая группа"];

function loadGroup() {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (r) => messages.push(r),
  });
  parser.write(JSON.stringify(groupFixture));
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  const built = buildDeck(summary, undefined, analysis);
  return { summary, analysis, messages, deck: built.deck };
}

describe("local de-identification and sample", () => {
  it("scrubs names with declensions, mentions, emails, URLs, phones and geo while keeping context", () => {
    const scrubber = makeNlpNameScrubber(NAMES);
    const raw =
      "Аня и Мише спасибо, у нас с Борисом поговорили с Аней, @anna_login пишет на test@mail.ru, " +
      "ссылка https://secret.example.com/path, телефон +7 999 123-45-67, точка 55.751244, 37.618423, я рад 😭";

    const clean = scrubTextForNlp(raw, scrubber);
    for (const name of [
      "Аня",
      "Ани",
      "Аней",
      "Борис",
      "Борисом",
      "Миш",
      "Гоша",
    ]) {
      expect(clean.toLowerCase()).not.toContain(name.toLowerCase());
    }
    expect(clean).not.toContain("anna_login");
    expect(clean).not.toContain("test@mail.ru");
    expect(clean).not.toContain("secret.example.com");
    expect(clean).not.toContain("999");
    expect(clean).not.toContain("55.751244");
    expect(clean).toContain("[координаты]");
    expect(clean).toContain("[участник]");
    expect(clean).toContain("спасибо");
    expect(clean).toContain("рад");
    expect(clean).toContain("😭");
  });

  it("builds deterministic sample of <=maxItems windows with unique i and scrubbed names", () => {
    const { summary, analysis, messages } = loadGroup();
    const opts = {
      chatId: summary.chat.id,
      year: analysis.year,
      participantIds: analysis.mirror.participants.map((p) => p.id),
      topEmoji: summary.aggregates.years[String(analysis.year)]?.topEmoji ?? [],
      scrubber: makeNlpNameScrubber(NAMES),
      maxItems: 120,
      perPersonWindows: 25,
    };
    const a = buildNlpSample(messages, opts);
    const b = buildNlpSample(messages, opts);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a.length).toBeLessThanOrEqual(120);
    const ids = new Set(a.map((item) => item.i));
    expect(ids.size).toBe(a.length);
    for (const item of a) {
      expect(item.i).toBeGreaterThanOrEqual(0);
      expect(item.text.length).toBeGreaterThanOrEqual(1);
      expect(item.text.length).toBeLessThanOrEqual(4096);
      for (const name of ["Вера", "Аня", "Борис", "Гоша"]) {
        const re = new RegExp(`(^|[^\\p{L}])${name}([^\\p{L}]|$)`, "iu");
        expect(re.test(item.text)).toBe(false);
      }
    }
  });
});

describe("session-key AES-256-GCM author tokens", () => {
  it("key is non-extractable and roundtrip works only with matching AAD", async () => {
    const key = await generateSessionAuthorKey();
    expect(key.extractable).toBe(false);
    await expect(
      globalThis.crypto.subtle.exportKey("raw", key),
    ).rejects.toThrow();

    const token = await encryptAuthorToken(key, "p2", "batch1:5");
    expect(token).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
    expect(await decryptAuthorToken(key, token, "batch1:5")).toBe("p2");
    // Reordering between items (different i) fails AAD auth.
    expect(await decryptAuthorToken(key, token, "batch1:6")).toBeNull();
    // Replay across different jobs/batches fails AAD.
    expect(await decryptAuthorToken(key, token, "batch2:5")).toBeNull();
  });

  it("server without session key cannot decrypt; tampered/foreign tokens rejected", async () => {
    const senderKey = await generateSessionAuthorKey();
    const attackerKey = await generateSessionAuthorKey();
    const t1 = await encryptAuthorToken(senderKey, "p1", "b:1");
    const t2 = await encryptAuthorToken(senderKey, "p1", "b:1");
    expect(t1).not.toBe(t2); // random IV per item, no cross-session tracking

    expect(await decryptAuthorToken(attackerKey, t1, "b:1")).toBeNull();
    expect(
      await decryptAuthorToken(senderKey, "not base64!", "b:1"),
    ).toBeNull();
    expect(await decryptAuthorToken(senderKey, undefined, "b:1")).toBeNull();
    // Bit-flip in ciphertext fails GCM tag.
    const flipped = `${t1.slice(0, -2)}AA`;
    expect(await decryptAuthorToken(senderKey, flipped, "b:1")).toBeNull();
  });
});

/** Builds an honest in-memory server echo transport that decrypts nothing. */
function makeEchoTransport(opts?: {
  shuffleResults?: boolean;
  duplicateResults?: boolean;
  emitStatuses?: AiJobStatusResponse[];
  submitFailures429?: number;
  overrideScores?: Record<string, number>;
  onSubmit?: (
    items: Array<{ i: number; text: string; author?: string }>,
  ) => void;
}): AiTransport & {
  submittedBatches: Array<Array<{ i: number; text: string; author?: string }>>;
  cancelledIds: string[];
} {
  const submittedBatches: Array<
    Array<{ i: number; text: string; author?: string }>
  > = [];
  const cancelledIds: string[] = [];
  let submitCalls = 0;
  let counter = 0;

  return {
    submittedBatches,
    cancelledIds,
    async submit(items) {
      submitCalls += 1;
      submittedBatches.push(items.map((x) => ({ ...x })));
      opts?.onSubmit?.(items);
      if (
        opts?.submitFailures429 !== undefined &&
        submitCalls <= opts.submitFailures429
      ) {
        throw new NlpQueueClientError("ip busy", 429, "ip_busy", 1);
      }
      counter += 1;
      return {
        id: counter.toString(16).padStart(32, "0"),
        token: "t".repeat(43),
        position: 1,
        state: "queued",
      };
    },
    async stream(id, _token, handlers) {
      const items = submittedBatches[submittedBatches.length - 1] ?? [];
      for (const st of opts?.emitStatuses ?? []) {
        handlers.onStatus?.({ ...st, id });
      }
      let list: ToneResult[] = items.map((item) => ({
        i: item.i,
        author: item.author ?? "",
        scores: opts?.overrideScores ?? {
          "emo:joy": 0.7,
          "emo:gratitude": 0.6,
          "emo:neutral": 0.2,
          "tilt:friendly": 0.65,
          "tilt:work": 0.1,
          "tilt:study": 0.05,
          "tilt:gaming": 0.1,
          "tilt:smalltalk": 0.1,
          "style:warm_supporter": 0.6,
          "style:witty_joker": 0.4,
          "topic:travel": 0.7,
          "topic:food": 0.3,
        },
      }));
      if (opts?.shuffleResults) list = [...list].reverse();
      if (opts?.duplicateResults && list.length > 0) {
        const first = list[0];
        if (first) list = [...list, first];
      }
      for (const r of list) {
        await handlers.onResult?.(r);
        if (handlers.signal?.aborted) {
          return { completed: false };
        }
      }
      return { completed: true, sampleSize: items.length };
    },
    async cancel(id) {
      cancelledIds.push(id);
    },
  };
}

describe("runNlpSession protocol and privacy invariants", () => {
  const baseSample: NlpSampleItem[] = Array.from({ length: 12 }, (_, i) => ({
    i,
    text: `уникальнаяканареечнаяфраза номер ${i} спасибо радость`,
    participantId: i % 2 === 0 ? "p1" : "p2",
    ...(i % 3 === 0 ? { emoji: "😭" } : {}),
  }));

  it("one job per whole sample, encrypted authors, verified aggregation and wiped store", async () => {
    const store = new InMemoryNlpStore();
    const transport = makeEchoTransport({
      shuffleResults: true,
      duplicateResults: true,
      emitStatuses: [
        {
          id: "",
          state: "queued",
          position: 1,
          queueLength: 2,
          cpuLoad: 93,
          ramLoad: 40,
          progress: 0,
          reason: "cpu_load",
        },
      ],
    });
    const phases: string[] = [];

    const outcome = await runNlpSession({
      sessionKey: "chat-test|2026",
      sample: baseSample,
      store,
      transport,
      onProgress: (p) => phases.push(p.phase),
    });

    expect(outcome.status).toBe("done");
    if (outcome.status !== "done") return;
    expect(outcome.discarded).toBe(0);
    expect(outcome.aggregate.sampleSize).toBe(baseSample.length);
    expect(phases).toContain("queued");
    expect(phases).toContain("done");

    // Exactly ONE submitted job containing all sample windows.
    expect(transport.submittedBatches).toHaveLength(1);
    const wire = transport.submittedBatches[0] ?? [];
    expect(wire).toHaveLength(baseSample.length);
    for (const w of wire) {
      expect(w.author).toBeDefined();
      expect(w.author).not.toContain(w.text.slice(0, 10));
      expect(Object.keys(w).sort()).toEqual(["author", "i", "text"]);
    }

    // Share sum ~1, mood labels populated.
    const shareSum = Object.values(outcome.aggregate.tilt.shares ?? {}).reduce(
      (s, v) => s + (v ?? 0),
      0,
    );
    expect(shareSum).toBeCloseTo(1, 2);
    expect(outcome.aggregate.mood.labels.length).toBeGreaterThan(0);
    expect(outcome.aggregate.persons.p1).toBeDefined();

    // Store wiped of pending texts and per-item score arrays; no token or window text persisted.
    const record = await store.get("chat-test|2026");
    expect(record?.done).toBe(true);
    expect(record?.pending).toEqual([]);
    expect(record?.results).toEqual([]);
    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain("уникальнаяканареечнаяфраза");
    expect(serialized).not.toContain("tttttttttt");

    // Idempotent re-entry returns cached aggregate without new network submit.
    const again = await runNlpSession({
      sessionKey: "chat-test|2026",
      sample: baseSample,
      store,
      transport,
    });
    expect(again.status).toBe("done");
    expect(transport.submittedBatches).toHaveLength(1);
  });

  it("malicious server swapping encrypted author tokens between results fails AAD and local check", async () => {
    const store = new InMemoryNlpStore();
    let lastWire: Array<{ i: number; text: string; author?: string }> = [];
    const transport: AiTransport = {
      async submit(items) {
        lastWire = items.map((x) => ({ ...x }));
        return {
          id: "b".repeat(32),
          token: "s".repeat(43),
          position: 0,
          state: "running",
        };
      },
      async stream(_id, _token, handlers) {
        // Swap author blobs of i=0 and i=1 (both belong to different participants? baseSample i=0 -> p1, i=1 -> p2).
        for (const item of lastWire) {
          const swappedIndex = item.i === 0 ? 1 : item.i === 1 ? 0 : item.i;
          const authorSource = lastWire.find((w) => w.i === swappedIndex);
          await handlers.onResult?.({
            i: item.i,
            author: authorSource?.author ?? "",
            scores: { "emo:joy": 0.9, "tilt:friendly": 1 },
          });
        }
        return { completed: true, sampleSize: lastWire.length };
      },
      async cancel() {},
    };

    const outcome = await runNlpSession({
      sessionKey: "swap-test|2026",
      sample: baseSample,
      store,
      transport,
    });
    // i=0 and i=1 swapped -> both fail AAD; remaining 10 succeed. Never misattributed.
    expect(outcome.status).toBe("done");
    if (outcome.status !== "done") return;
    expect(outcome.discarded).toBe(2);
    expect(outcome.aggregate.sampleSize).toBe(10);
  });

  it("cancel mid-stream keeps de-identified resume checkpoint; reload finishes without sample without re-sending done items", async () => {
    const store = new InMemoryNlpStore();
    const controller = new AbortController();
    let delivered = 0;
    const transport1 = makeEchoTransport();
    // Wrap stream to abort after 4 delivered results.
    const baseStream1 = transport1.stream.bind(transport1);
    transport1.stream = async (id, token, handlers) => {
      return baseStream1(id, token, {
        ...handlers,
        onResult: async (r) => {
          await handlers.onResult?.(r);
          delivered += 1;
          if (delivered === 4) controller.abort();
        },
      });
    };

    const first = await runNlpSession({
      sessionKey: "resume-test|2026",
      sample: baseSample,
      store,
      transport: transport1,
      signal: controller.signal,
      randomBatchId: () => "batch-first",
    });
    expect(first.status).toBe("cancelled");
    const mid = await store.get("resume-test|2026");
    expect(mid?.done).toBe(false);
    expect(mid?.results.length).toBe(4);
    expect(mid?.pending.length).toBe(baseSample.length - 4);
    // Pending texts in checkpoint are already locally de-identified sample texts.
    expect(JSON.stringify(mid?.pending)).toContain(
      "уникальнаяканареечнаяфраза",
    );

    // Simulate full page reload: new runner, NO sample in memory (user never re-selects file),
    // fresh session key and new batch id; only remaining items submitted.
    const storeAfterReload: NlpStore = store;
    const transport2 = makeEchoTransport();
    const second = await runNlpSession({
      sessionKey: "resume-test|2026",
      store: storeAfterReload,
      transport: transport2,
      randomBatchId: () => "batch-second",
    });
    expect(second.status).toBe("done");
    expect(transport2.submittedBatches).toHaveLength(1);
    const secondWire = transport2.submittedBatches[0] ?? [];
    expect(secondWire).toHaveLength(baseSample.length - 4);
    if (second.status === "done") {
      expect(second.aggregate.sampleSize).toBe(baseSample.length);
    }
    const doneRecord = await store.get("resume-test|2026");
    expect(doneRecord?.pending).toEqual([]);
    expect(JSON.stringify(doneRecord)).not.toContain(
      "уникальнаяканареечнаяфраза",
    );
  });

  it("handles 429 ip_busy with Retry-After backpressure and finishes after release", async () => {
    const store = new InMemoryNlpStore();
    const transport = makeEchoTransport({ submitFailures429: 2 });
    const sleep = vi.fn(async () => {});
    const outcome = await runNlpSession({
      sessionKey: "backoff-test|2026",
      sample: baseSample.slice(0, 4),
      store,
      transport,
      sleep,
    });
    expect(outcome.status).toBe("done");
    expect(transport.submittedBatches.length).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("prunes expired TTL checkpoints", async () => {
    const store = new InMemoryNlpStore();
    await store.put({
      key: "old",
      createdAt: 1000,
      updatedAt: 1000,
      done: false,
      pending: [{ i: 0, text: "старый текст", participantId: "p1" }],
      results: [],
    });
    await store.pruneOlderThan(
      7 * 24 * 3600 * 1000,
      1000 + 8 * 24 * 3600 * 1000,
    );
    expect(await store.get("old")).toBeNull();
  });

  it("aggregateNlpResults and applyNlpToDeck merge without mutating original deck", () => {
    const { deck } = loadGroup();
    const before = JSON.stringify(deck);
    const items = baseSample.map((s) => ({
      i: s.i,
      participantId: s.participantId,
      ...(s.emoji !== undefined ? { emoji: s.emoji } : {}),
      scores: {
        "emo:joy": 0.8,
        "emo:gratitude": 0.7,
        "tilt:friendly": 0.6,
        "tilt:work": 0.1,
        "tilt:study": 0.1,
        "tilt:gaming": 0.1,
        "tilt:smalltalk": 0.1,
        "style:witty_joker": 0.9,
        "topic:music": 0.8,
      },
    }));
    const agg = aggregateNlpResults(items);
    const next = applyNlpToDeck(deck, agg);
    expect(JSON.stringify(deck)).toBe(before);
    const words = next.segments[7]?.slides[0];
    expect(words?.kind).toBe("words");
    if (words?.kind === "words") {
      expect(words.data.tilt?.code).toBe("friendly");
      expect(words.data.mood?.sampleSize).toBeGreaterThan(0);
    }
  });
});

it("keeps manner:* scores through runner sanitizeScores (exact 56 server keys, below 64 cap)", async () => {
  const emoKeys = [
    "admiration",
    "amusement",
    "anger",
    "annoyance",
    "approval",
    "caring",
    "confusion",
    "curiosity",
    "desire",
    "disappointment",
    "disapproval",
    "disgust",
    "embarrassment",
    "excitement",
    "fear",
    "gratitude",
    "grief",
    "joy",
    "love",
    "nervousness",
    "optimism",
    "pride",
    "realization",
    "relief",
    "remorse",
    "sadness",
    "surprise",
    "neutral",
  ];
  const tiltKeys = ["work", "study", "friendly", "gaming", "smalltalk"];
  const styleKeys = [
    "warm_supporter",
    "witty_joker",
    "dry_planner",
    "deep_philosopher",
    "anxious_venter",
    "energetic_driver",
    "storyteller",
    "laconic_replier",
  ];
  const topicKeys = [
    "travel",
    "food",
    "work_career",
    "games",
    "movies_series",
    "music",
    "relationships",
    "tech",
    "health_sport",
    "money_shopping",
  ];
  const fullScores: Record<string, number> = {};
  for (const k of emoKeys) fullScores[`emo:${k}`] = 0.2;
  for (const k of tiltKeys)
    fullScores[`tilt:${k}`] = k === "friendly" ? 0.8 : 0.05;
  for (const k of styleKeys) fullScores[`style:${k}`] = 0.1;
  for (const k of topicKeys)
    fullScores[`topic:${k}`] = k === "food" ? 0.9 : 0.01;
  fullScores["manner:short_burst"] = 0.7;
  fullScores["manner:long_detail"] = 0.1;
  fullScores["manner:emotional_reaction"] = 0.1;
  fullScores["manner:soft_polite"] = 0.05;
  fullScores["manner:direct_business"] = 0.05;
  expect(Object.keys(fullScores)).toHaveLength(56);

  const sample = Array.from({ length: 12 }, (_, i) => ({
    i,
    text: `образец ${i}`,
    participantId: i % 2 === 0 ? "p1" : "p2",
  }));
  const transport = makeEchoTransport({ overrideScores: fullScores });
  const outcome = await runNlpSession({
    sessionKey: "chat-manner|2026",
    sample,
    store: new InMemoryNlpStore(),
    transport,
  });
  expect(outcome.status).toBe("done");
  if (outcome.status !== "done") return;
  expect(outcome.discarded).toBe(0);
  const p1 = outcome.aggregate.persons.p1;
  expect(p1?.mannerLabel).toBe("Короткими репликами");
  expect(p1?.focusPercent).toBe(1);
});

describe("createFallbackNlpStore terminal failure handling", () => {
  const baseRecord: NlpCheckpoint = {
    key: "chat|2026",
    createdAt: 1,
    updatedAt: 2,
    done: false,
    pending: [{ i: 0, text: "обезличенное окно", participantId: "p1" }],
    results: [],
  };

  it("retries best-effort clean terminal overwrite when done write rejects", async () => {
    const idbWrites: NlpCheckpoint[] = [];
    let call = 0;
    const idb: NlpStore = {
      async get() {
        return null;
      },
      async put(record) {
        call += 1;
        if (call === 1) throw new Error("injected IDB failure");
        idbWrites.push(record);
      },
      async delete() {},
      async pruneOlderThan() {},
    };
    const doneRecord: NlpCheckpoint = {
      ...baseRecord,
      done: true,
      pending: [],
      results: [{ i: 0, participantId: "p1", scores: { "emo:joy": 0.5 } }],
    };
    const wrapped = createFallbackNlpStore(idb);
    await expect(wrapped.put(doneRecord)).resolves.toBeUndefined();
    expect(idbWrites).toHaveLength(1);
    expect(idbWrites[0]?.pending).toEqual([]);
    expect(idbWrites[0]?.results).toEqual([]);
  });

  it("writes a non-resumable text-free tombstone when IDB delete fails, and stays quiet if tombstone also fails", async () => {
    const idbWrites: NlpCheckpoint[] = [];
    const idb: NlpStore = {
      async get() {
        return baseRecord;
      },
      async put(record) {
        idbWrites.push(record);
      },
      async delete() {
        throw new Error("injected delete failure");
      },
      async pruneOlderThan() {},
    };
    const fallback = new InMemoryNlpStore();
    await fallback.put(baseRecord);
    const wrapped = createFallbackNlpStore(idb, fallback);
    await expect(wrapped.delete(baseRecord.key)).resolves.toBeUndefined();
    expect(await fallback.get(baseRecord.key)).toBeNull();
    expect(idbWrites).toHaveLength(1);
    expect(idbWrites[0]?.done).toBe(true);
    expect(idbWrites[0]?.pending).toEqual([]);
    expect(idbWrites[0]?.results).toEqual([]);

    const brokenIdb: NlpStore = {
      ...idb,
      async put() {
        throw new Error("injected put failure");
      },
    };
    const wrappedBroken = createFallbackNlpStore(brokenIdb);
    await expect(wrappedBroken.delete(baseRecord.key)).resolves.toBeUndefined();
  });
});

describe("createHttpAiTransport NDJSON stream", () => {
  it("parses NDJSON across UTF-8 byte chunk splits and never puts token in URL", async () => {
    const lines = `${[
      JSON.stringify({
        type: "status",
        id: "a".repeat(32),
        state: "queued",
        position: 0,
        queueLength: 1,
        cpuLoad: 80,
        ramLoad: 50,
        progress: 0,
        reason: "cpu_load",
      }),
      JSON.stringify({
        type: "result",
        i: 0,
        author: "abc",
        scores: { "emo:joy": 0.9 },
      }),
      JSON.stringify({ type: "done", sampleSize: 1 }),
    ].join("\n")}\n`;

    const encoder = new TextEncoder();
    const fullBytes = encoder.encode(lines);
    // Split mid-Cyrillic character to test streaming TextDecoder.
    const chunks = [
      fullBytes.slice(0, 31),
      fullBytes.slice(31, 53),
      fullBytes.slice(53, 140),
      fullBytes.slice(140),
    ];
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" },
      });
    }) as typeof fetch;

    const transport = createHttpAiTransport(fakeFetch);
    const statuses: AiJobStatusResponse[] = [];
    const results: ToneResult[] = [];
    const res = await transport.stream(
      "a".repeat(32),
      "SECRET_TOKEN_43chars_xxxxxxxxxxxxxxxxxxxxxxx",
      {
        onStatus: (s) => statuses.push(s),
        onResult: (r) => {
          results.push(r);
        },
      },
    );
    expect(res.completed).toBe(true);
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.reason).toBe("cpu_load");
    expect(results).toHaveLength(1);
    expect(results[0]?.i).toBe(0);
    expect(capturedUrl).not.toContain("SECRET_TOKEN");
    expect(capturedHeaders["X-Job-Token"]).toBeTruthy();
  });

  it("submit maps non-2xx error codes and retry-after", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ error: "queue_full" }), {
        status: 429,
        headers: { "Retry-After": "7" },
      })) as unknown as typeof fetch;
    const transport = createHttpAiTransport(fakeFetch);
    await expect(transport.submit([{ i: 0, text: "x" }])).rejects.toMatchObject(
      {
        status: 429,
        code: "queue_full",
        retryAfterSeconds: 7,
      },
    );
  });
});

describe("mirror 14-kind pool and per-person seeded 7 local highlights", () => {
  it("cards have up to 7 valid per-person seeded highlights and per-person seed varies kinds", () => {
    const { deck } = loadGroup();
    const mirror = deck.segments[8]?.slides[0];
    expect(mirror?.kind).toBe("mirror");
    if (mirror?.kind !== "mirror") return;
    for (const card of mirror.data.cards) {
      expect(card.highlights?.length).toBeGreaterThanOrEqual(5);
      expect(card.highlights?.length).toBeLessThanOrEqual(7);
      const codes = new Set((card.highlights ?? []).map((h) => h.code));
      expect(codes.size).toBe(card.highlights?.length);
      for (const h of card.highlights ?? []) {
        expect(h.code).toMatch(/^[a-zA-Z][a-zA-Z0-9:_-]*$/);
        expect(h.label.length).toBeGreaterThan(0);
        expect(h.label.length).toBeLessThanOrEqual(100);
        expect(h.value.length).toBeGreaterThan(0);
        expect(h.value.length).toBeLessThanOrEqual(200);
        if (h.detail !== undefined) {
          expect(h.detail.length).toBeGreaterThan(0);
          expect(h.detail.length).toBeLessThanOrEqual(200);
        }
      }
    }

    const seeds = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const kinds = selectMirrorHighlightKinds(
        `chat|2026|participant-${i}`,
      ).slice(0, 7);
      expect(kinds).toHaveLength(7);
      seeds.add(kinds.join(","));
    }
    expect(seeds.size).toBeGreaterThan(5);

    const kindSets = new Set(
      mirror.data.cards.map((c) =>
        (c.highlights ?? [])
          .map((h) => h.code)
          .sort()
          .join(","),
      ),
    );
    expect(kindSets.size).toBeGreaterThan(1);
  });

  it("applyNlpToDeck upgrades style, topic, manner and focus inside present slots only", () => {
    const { deck } = loadGroup();
    const patched = structuredClone(deck);
    const ps = patched.segments[8]?.slides[0];
    expect(ps?.kind).toBe("mirror");
    if (ps?.kind !== "mirror") return;
    const firstCard = ps.data.cards[0];
    expect(firstCard).toBeDefined();
    if (!firstCard) return;
    ps.data.cards[0] = {
      ...firstCard,
      highlights: [
        { code: "manner", label: "Манера письма", value: "Сухие цифры" },
        { code: "focus", label: "Сфокусированность", value: "20%" },
        { code: "topic", label: "Темы", value: "локальное слово" },
        { code: "nightRhythm", label: "Ночной ритм", value: "30%" },
      ],
    };
    const items = [
      {
        i: 0,
        participantId: firstCard.participantId,
        scores: {
          "manner:short_burst": 0.9,
          "manner:long_detail": 0.05,
          "topic:games": 0.8,
          "topic:work_career": 0.2,
        },
      },
      {
        i: 1,
        participantId: firstCard.participantId,
        scores: {
          "manner:short_burst": 0.8,
          "manner:long_detail": 0.1,
          "topic:games": 0.7,
          "topic:food": 0.3,
        },
      },
      {
        i: 2,
        participantId: firstCard.participantId,
        scores: {
          "manner:long_detail": 0.85,
          "manner:short_burst": 0.1,
          "topic:travel": 0.9,
          "topic:games": 0.1,
        },
      },
    ];
    const agg = aggregateNlpResults(items);
    const person = agg.persons[firstCard.participantId];
    expect(person?.mannerLabel).toBe("Короткими репликами");
    expect(person?.focusPercent).toBeCloseTo(2 / 3, 3);

    const merged = applyNlpToDeck(patched, agg);
    const ms = merged.segments[8]?.slides[0];
    if (ms?.kind !== "mirror") return;
    const highs = ms.data.cards[0]?.highlights ?? [];
    expect(highs.find((h) => h.code === "manner")?.value).toBe(
      "Короткими репликами",
    );
    expect(highs.find((h) => h.code === "focus")?.value).toBe("67%");
    expect(highs.find((h) => h.code === "topic")?.value).toBe("Игры");
    expect(highs.find((h) => h.code === "nightRhythm")?.value).toBe("30%");
  });
});

describe("NLP de-identification URL coverage and adaptive sample budget (real-data driven)", () => {
  const scrubber = makeNlpNameScrubber(["Аня", "Борис"]);

  it("scrubs bare domains across common link TLDs without path while preserving code filenames and decimals", () => {
    const linksIn = [
      "смотри example.com и music.yandex.ru и канал t.me/abc",
      "домен sub.example.app и youtu.be",
      "зайди на mysite.gg и portfolio.design",
    ];
    for (const text of linksIn) {
      const out = scrubTextForNlp(text, scrubber);
      expect(out).toContain("[ссылка]");
      expect(out).not.toContain("example.com");
      expect(out).not.toContain("yandex.ru");
      expect(out).not.toContain("youtu.be");
    }
    // Code filenames and numeric decimals / abbreviations must NOT be treated as URLs.
    const keep =
      "файл index.ts и README.md и main.py и script.sh число 3.14 и т.д.";
    const keptOut = scrubTextForNlp(keep, scrubber);
    expect(keptOut).toContain("index.ts");
    expect(keptOut).toContain("README.md");
    expect(keptOut).toContain("main.py");
    expect(keptOut).toContain("script.sh");
    expect(keptOut).toContain("3.14");
  });

  it("does not leave a space before punctuation after replacing a participant name", () => {
    const named = makeNlpNameScrubber(["Алиса"]);
    const out = scrubTextForNlp(
      "Алиса, привет! Спасибо, Алиса. До завтра, алиса?",
      named,
    );
    expect(out).toBe(
      "[участник], привет! Спасибо, [участник]. До завтра, [участник]?",
    );
  });

  it("avoids partial TLD tails and finishes linearly on hyphen-heavy untrusted input (no ReDoS)", () => {
    const noPartial = scrubTextForNlp(
      "foo.appx не ссылка, а foo.co.uk и example.com. ссылки",
      scrubber,
    );
    expect(noPartial).toContain("foo.appx");
    expect(noPartial).not.toContain("[ссылка]x");
    expect(noPartial).not.toContain(".uk");
    expect(noPartial).not.toContain("example.com");
    expect(noPartial).toContain("ссылки");

    const unknownSecondLevel = scrubTextForNlp("foo.co.jp", scrubber);
    expect(unknownSecondLevel).not.toContain("[ссылка].jp");

    expect(
      scrubTextForNlp("почта ivan.petrov+tag@sub.example.co.uk", scrubber),
    ).not.toContain("co.uk");

    const withQuery = scrubTextForNlp(
      "открой example.com?secret=privatetoken и example.com:8080",
      scrubber,
    );
    expect(withQuery).not.toContain("example.com");
    expect(withQuery).not.toContain("secret");
    expect(withQuery).not.toContain("privatetoken");
    expect(withQuery).not.toContain("8080");

    for (const hostile of [
      "a-".repeat(20_000),
      "a@b.".repeat(10_000),
      "a.comx.".repeat(20_000),
      "a.com.a".repeat(20_000),
      `${"a.".repeat(50_000)}appx`,
    ]) {
      const startedAt = performance.now();
      const out = scrubTextForNlp(hostile, scrubber);
      const elapsedMs = performance.now() - startedAt;
      expect(elapsedMs).toBeLessThan(500);
      expect(out.length).toBeLessThanOrEqual(900);
    }
  });

  it("skips participants whose windows are all too short or outside target year", () => {
    const messages: MessageRecord[] = [];
    for (let i = 0; i < 60; i += 1) {
      messages.push({
        id: i + 1,
        timestampSec: 1_767_225_600 + i * 120,
        day: "2026-03-10",
        authorId: "u1",
        authorName: "Аня",
        text: `обсуждаем маршрут поездки и билеты номер ${i}`,
        replyToId: null,
        mediaType: null,
      });
    }
    for (let i = 0; i < 30; i += 1) {
      messages.push({
        id: 100 + i,
        timestampSec: 1_767_225_600 + i * 30,
        day: i % 2 === 0 ? "2026-03-11" : "2025-03-11",
        authorId: i % 2 === 0 ? "shorty" : "oldyear",
        authorName: i % 2 === 0 ? "Борис" : "Вера",
        text:
          i % 2 === 0 ? "ок" : "длинное сообщение из прошлого года про поездку",
        replyToId: null,
        mediaType: null,
      });
    }
    const sample = buildNlpSample(messages, {
      chatId: "synthetic-short-windows",
      year: 2026,
      participantIds: ["u1", "shorty", "oldyear", "missing"],
      scrubber,
      maxItems: 40,
    });
    expect(sample.length).toBeGreaterThan(0);
    expect(sample.length).toBeLessThanOrEqual(40);
    for (const item of sample) {
      expect(item.participantId).toBe("u1");
      expect(item.text.length).toBeGreaterThan(0);
      expect(item.text).not.toContain("Аня");
    }
  });

  it("uses adaptive budget to fill large DM sample without starving conversational windows", () => {
    const messages: MessageRecord[] = [];
    // Synthetic large DM: 2 authors, 3000 text messages each across months, some with emoji.
    for (let i = 0; i < 6000; i += 1) {
      const authorId = i % 2 === 0 ? "u1" : "u2";
      const month = String(1 + (Math.floor(i / 2) % 12)).padStart(2, "0");
      const dayNum = String(1 + (Math.floor(i / 24) % 28)).padStart(2, "0");
      messages.push({
        id: i + 1,
        timestampSec: 1_767_225_600 + i * 120,
        day: `2026-${month}-${dayNum}`,
        authorId,
        authorName: authorId === "u1" ? "Аня" : "Борис",
        text: `сообщение номер ${i} обсуждение планов и впечатлений ${i % 7 === 0 ? "😂" : ""}`,
        replyToId: null,
        mediaType: null,
      });
    }
    const sample = buildNlpSample(messages, {
      chatId: "dm-large",
      year: 2026,
      participantIds: ["u1", "u2"],
      topEmoji: [{ e: "😂", c: 300 }],
      scrubber,
      maxItems: 900,
    });
    expect(sample.length).toBe(900);
    const nonEmoji = sample.filter((s) => s.emoji === undefined);
    const emojiItems = sample.filter((s) => s.emoji !== undefined);
    expect(nonEmoji.length).toBeGreaterThanOrEqual(800);
    expect(emojiItems.length).toBeLessThanOrEqual(90);
    const byU1 = nonEmoji.filter((s) => s.participantId === "u1").length;
    const byU2 = nonEmoji.filter((s) => s.participantId === "u2").length;
    expect(Math.abs(byU1 - byU2)).toBeLessThanOrEqual(2);
    for (const s of sample) {
      expect(s.text).not.toContain("Аня");
      expect(s.text).not.toContain("Борис");
    }
  });

  it("allows up to 5000 windows by default so large chats get a representative sample", () => {
    const messages: MessageRecord[] = [];
    for (let i = 0; i < 5200; i += 1) {
      messages.push({
        id: i + 1,
        timestampSec: 1_767_225_600 + i * 1_000,
        day: "2026-03-01",
        authorId: "u1",
        authorName: "Аня",
        text: `сообщение ${i} про планы и впечатления этого года`,
        replyToId: null,
        mediaType: null,
      });
    }
    const sample = buildNlpSample(messages, {
      chatId: "large-chat",
      year: 2026,
      participantIds: ["u1"],
      scrubber,
    });
    expect(sample.length).toBe(5000);
    expect(new Set(sample.map((item) => item.i)).size).toBe(5000);
  });
});
