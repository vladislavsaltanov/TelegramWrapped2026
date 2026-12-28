import type { DeckTrack, PrivacyToggles } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import aiJobCreateSchema from "../../contracts/schemas/api-ai-job-create.schema.json" with {
  type: "json",
};
import aiJobCreateResponseSchema from "../../contracts/schemas/api-ai-job-create-response.schema.json" with {
  type: "json",
};
import aiJobStatusSchema from "../../contracts/schemas/api-ai-job-status.schema.json" with {
  type: "json",
};
import deckSchema from "../../contracts/schemas/deck.schema.json" with {
  type: "json",
};
import linkPayloadSchema from "../../contracts/schemas/link-payload.schema.json" with {
  type: "json",
};
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { aggregateNlpResults, applyNlpToDeck } from "../src/nlp/aggregator.ts";
import { InMemoryNlpStore } from "../src/nlp/nlpStore.ts";
import type { AiTransport } from "../src/nlp/queueClient.ts";
import { runNlpSession } from "../src/nlp/runner.ts";
import type { NlpSampleItem } from "../src/nlp/sampler.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import { buildLinkPayload } from "../src/share/buildPayload.ts";
import { validateLinkPayload } from "../src/share/linkClient.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import {
  createNavState,
  isAutoplayRunning,
  isFrozen,
  navReducer,
} from "../src/ui/navigation/machine.ts";
import {
  type JsonSchema,
  validateAgainstSchema,
} from "./helpers/jsonSchema.ts";

const registry = {
  "deck.schema.json": deckSchema as unknown as JsonSchema,
};

function parseFixture(fixture: unknown) {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (record) => messages.push(record),
  });
  parser.write(JSON.stringify(fixture));
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  return { summary, analysis };
}

function sampleTracks(count: number): DeckTrack[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(1000 + i),
    title: `Трек ${i + 1}`,
    artist: `Исполнитель ${i + 1}`,
  }));
}

describe("JSON Schema conformance of real deck, link and AI wire payloads", () => {
  const group = parseFixture(groupFixture);
  const dm = parseFixture(dmFixture);

  const privacyVariants: PrivacyToggles[] = [
    { hideNames: false, hideQuotes: true, hideDates: false },
    { hideNames: true, hideQuotes: true, hideDates: true },
    { hideNames: true, hideQuotes: false, hideDates: false },
  ];

  it("buildDeck output validates against deck.schema.json (with new fields, tracks, NLP overlay)", () => {
    for (const { summary, analysis } of [group, dm]) {
      for (const privacy of privacyVariants) {
        for (const trackCount of [0, 3, 10]) {
          const { deck } = buildDeck(summary, privacy, analysis, {
            tracks: sampleTracks(trackCount),
            meId: summary.meId,
          });

          // Overlay NLP-derived fields so tilt.shares, mood and upgraded mirror
          // highlights are populated by the real NLP pipeline before validating.
          const nlpItems = [
            {
              i: 0,
              participantId: "p1",
              scores: {
                "tilt:friendly": 0.7,
                "tilt:work": 0.1,
                "style:ironic": 0.8,
                "topic:games": 0.6,
                "emo:joy": 0.8,
                "emo:love": 0.4,
              },
            },
            {
              i: 1,
              participantId: "p1",
              scores: {
                "tilt:friendly": 0.6,
                "tilt:gaming": 0.3,
                "emo:amusement": 0.9,
              },
              emoji: "😂",
            },
          ];
          const agg = aggregateNlpResults(nlpItems);
          const withNlp = applyNlpToDeck(deck, agg);

          for (const candidate of [deck, withNlp]) {
            const plain = JSON.parse(JSON.stringify(candidate));
            const errors = validateAgainstSchema(
              plain,
              deckSchema as unknown as JsonSchema,
            );
            const details = plain.segments.map(
              (seg: { id: string; slides: unknown[] }) => ({
                id: seg.id,
                bad: seg.slides
                  .map((slide, idx) => ({
                    idx,
                    errs: validateAgainstSchema(
                      slide,
                      { $ref: "#/$defs/slide" },
                      deckSchema as unknown as JsonSchema,
                    ),
                  }))
                  .filter((x) => x.errs.length > 0),
              }),
            );
            expect(errors, JSON.stringify({ details, plain }, null, 2)).toEqual(
              [],
            );
          }
        }
      }
    }
  });

  it("buildLinkPayload output validates against link-payload.schema.json and client validator", () => {
    for (const { summary, analysis } of [group, dm]) {
      for (const privacy of privacyVariants) {
        for (const hideTypo of [false, true]) {
          const { deck } = buildDeck(summary, privacy, analysis, {
            tracks: sampleTracks(7),
            hideTypoOfYear: hideTypo,
          });
          const payload = buildLinkPayload(deck, privacy);
          const plain = JSON.parse(JSON.stringify(payload));
          expect("recordsLibrary" in plain).toBe(false);
          const errors = validateAgainstSchema(
            plain,
            linkPayloadSchema as unknown as JsonSchema,
            linkPayloadSchema as unknown as JsonSchema,
            registry,
          );
          expect(errors).toEqual([]);
          expect(validateLinkPayload(plain)).not.toBeNull();
        }
      }
    }
  });

  it("AI job create request, create response and status objects match their schemas", async () => {
    const sample: NlpSampleItem[] = [
      { i: 0, text: "спасибо огромное за помощь", participantId: "p1" },
      { i: 1, text: "когда деплой на сервер?", participantId: "p2" },
    ];
    let capturedBody: unknown = null;
    const statusEvent = {
      type: "status",
      id: "a".repeat(32),
      state: "running" as const,
      position: 0,
      queueLength: 1,
      cpuLoad: 42.3,
      ramLoad: 61.7,
      progress: 0.5,
    };
    const createResponse = {
      id: "a".repeat(32),
      token: "t".repeat(43),
      position: 0,
      state: "queued" as const,
    };
    const transport: AiTransport = {
      async submit(items) {
        capturedBody = { items };
        return createResponse;
      },
      async stream(_id, _token, handlers) {
        handlers.onStatus?.(statusEvent);
        return { completed: true };
      },
      async cancel() {},
    };

    const outcome = await runNlpSession({
      sessionKey: "chat|2026|schema",
      sample,
      store: new InMemoryNlpStore(),
      transport,
      randomBatchId: () => "0123456789abcdef01234567",
    });

    // All results lacked author ciphertext so none were verified; the point here
    // is validating the exact wire request/status/create-response shapes.
    expect(outcome.status).toBe("error");
    expect(
      validateAgainstSchema(
        JSON.parse(JSON.stringify(capturedBody)),
        aiJobCreateSchema as unknown as JsonSchema,
      ),
    ).toEqual([]);
    expect(
      validateAgainstSchema(
        createResponse,
        aiJobCreateResponseSchema as unknown as JsonSchema,
      ),
    ).toEqual([]);
    const { type: _type, ...pureStatus } = statusEvent;
    expect(
      validateAgainstSchema(
        pureStatus,
        aiJobStatusSchema as unknown as JsonSchema,
      ),
    ).toEqual([]);

    // Schema forbids raw participant fields on wire items (additionalProperties).
    const badBody = {
      items: [{ i: 0, text: "привет", name: "Аня", authorId: "user1" }],
    };
    expect(
      validateAgainstSchema(badBody, aiJobCreateSchema as unknown as JsonSchema)
        .length,
    ).toBeGreaterThan(0);
  });

  it("s21 typo slide follows analysis and hideTypoOfYear, s20 stays in segment 0", () => {
    const withTypo = {
      ...group.analysis,
      typoOfYear: {
        typo: "првиет",
        correct: "привет",
        typoKey: "првиет",
        correctKey: "привет",
        repeatCount: 7,
        correctCount: 42,
        authors: 3,
      },
    };
    const { deck } = buildDeck(
      group.summary,
      { hideNames: false, hideQuotes: true, hideDates: false },
      withTypo,
    );
    const seg8 = deck.segments.find((s) => s.id === "s08");
    expect(seg8?.slides.some((s) => s.id === "s21")).toBe(true);
    expect(deck.segments[0]?.slides.some((s) => s.id === "s20")).toBe(true);

    const hidden = buildDeck(
      group.summary,
      { hideNames: false, hideQuotes: true, hideDates: false },
      withTypo,
      { hideTypoOfYear: true },
    ).deck;
    const hiddenSeg8 = hidden.segments.find((s) => s.id === "s08");
    expect(hiddenSeg8?.slides.some((s) => s.id === "s21")).toBe(false);
    expect(
      validateAgainstSchema(
        JSON.parse(JSON.stringify(withTypo && deck)),
        deckSchema as unknown as JsonSchema,
      ),
    ).toEqual([]);
  });
});

describe("explore navigation additions", () => {
  it("goTo with subIndex clamps and arms riddle phase only on riddle sub-slides", () => {
    // Segment 2 (index 2) has sub-slides 0 (riddle s03) and 1 (riddle s18);
    // segment 0 (index 0) has sub-slides 0 (prologue) and 1 (s20 record).
    let state = createNavState({
      count: 10,
      segmentSlideCounts: [2, 1, 3, 1, 1, 1, 1, 1, 1, 1],
      riddleSubIndices: [[], [], [0, 1], [], [], [], [], [], [], []],
    });
    state = navReducer(state, { type: "goTo", index: 0, subIndex: 1 });
    expect(state.index).toBe(0);
    expect(state.subIndex).toBe(1);
    expect(state.riddlePhase).toBe("none");
    expect(isFrozen(state)).toBe(false);

    state = navReducer(state, { type: "goTo", index: 2, subIndex: 99 });
    expect(state.index).toBe(2);
    expect(state.subIndex).toBe(2);
    expect(state.riddlePhase).toBe("none");

    state = navReducer(state, { type: "goTo", index: 2, subIndex: 1 });
    expect(state.subIndex).toBe(1);
    expect(state.riddlePhase).toBe("hidden");
    expect(state.riddleRemainingMs).toBe(15_000);
    expect(isFrozen(state)).toBe(true);
  });

  it("explore mode freezes timers, resumeAutoplay resumes without jumping slides", () => {
    let state = createNavState({
      count: 10,
      segmentSlideCounts: [2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      riddleSubIndices: [[], [], [], [], [], [], [], [], [], []],
    });
    state = navReducer(state, { type: "enterExplore" });
    state = navReducer(state, { type: "goTo", index: 4, subIndex: 0 });
    const beforeTick = navReducer(state, { type: "tick", deltaMs: 5_000 });
    expect(beforeTick.index).toBe(4);
    expect(beforeTick.elapsedMs).toBe(0);
    expect(isAutoplayRunning(beforeTick)).toBe(false);

    state = navReducer(beforeTick, { type: "resumeAutoplay" });
    expect(state.mode).toBe("autoplay");
    expect(state.paused).toBe(false);
    expect(state.finished).toBe(false);
    expect(state.index).toBe(4);
    expect(isAutoplayRunning(state)).toBe(true);
    expect(isFrozen(state)).toBe(false);

    const afterTick = navReducer(state, { type: "tick", deltaMs: 1_000 });
    expect(afterTick.elapsedMs).toBe(1_000);
  });

  it("resumeAutoplay recovers from finished state and keeps active riddle pause", () => {
    let state = createNavState({
      count: 1,
      segmentSlideCounts: [1],
      durationMs: 1_000,
    });
    state = navReducer(state, { type: "tick", deltaMs: 2_000 });
    expect(state.finished).toBe(true);
    expect(state.mode).toBe("explore");
    state = navReducer(state, { type: "resumeAutoplay" });
    expect(state.finished).toBe(false);
    expect(state.mode).toBe("autoplay");

    const riddle = createNavState({
      count: 2,
      riddleSubIndices: [[0], []],
      index: 0,
      subIndex: 0,
    });
    const resumed = navReducer(
      { ...riddle, mode: "explore" },
      { type: "resumeAutoplay" },
    );
    expect(resumed.mode).toBe("autoplay");
    expect(resumed.riddlePhase).toBe("hidden");
    // Riddle pause still protects slide and soundtrack in autoplay (C6).
    expect(isFrozen(resumed)).toBe(true);
  });
});
