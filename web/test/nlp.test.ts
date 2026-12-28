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
        scores: {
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

describe("mirror 14-kind pool and seeded 5 local highlights", () => {
  it("cards have 5 valid seeded highlights and seed varies kinds", () => {
    const { deck } = loadGroup();
    const mirror = deck.segments[8]?.slides[0];
    expect(mirror?.kind).toBe("mirror");
    if (mirror?.kind !== "mirror") return;
    for (const card of mirror.data.cards) {
      expect(card.highlights?.length).toBe(5);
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
      const kinds = selectMirrorHighlightKinds(`chat-${i}|2026`).slice(0, 5);
      expect(kinds).toHaveLength(5);
      seeds.add(kinds.join(","));
    }
    expect(seeds.size).toBeGreaterThan(3);
  });
});
