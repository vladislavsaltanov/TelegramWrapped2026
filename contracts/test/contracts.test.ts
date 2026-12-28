import { describe, expect, it } from "vitest";
import flagsExample from "../../flags.example.json" with { type: "json" };
import aggregatesSchema from "../schemas/aggregates.schema.json" with {
  type: "json",
};
import aiJobCreateSchema from "../schemas/api-ai-job-create.schema.json" with {
  type: "json",
};
import aiJobCreateResponseSchema from "../schemas/api-ai-job-create-response.schema.json" with {
  type: "json",
};
import aiJobStatusSchema from "../schemas/api-ai-job-status.schema.json" with {
  type: "json",
};
import apiConfigSchema from "../schemas/api-config.schema.json" with {
  type: "json",
};
import deckSchema from "../schemas/deck.schema.json" with { type: "json" };
import linkPayloadSchema from "../schemas/link-payload.schema.json" with {
  type: "json",
};
import { type Aggregates, type LinkPayload, thresholds } from "../src/index.ts";

const DRAFT_2020_12 = "https://json-schema.org/draft/2020-12/schema";

describe("contracts", () => {
  it("keeps threshold values from the specs", () => {
    expect(thresholds.common.minParticipantMessages).toBe(20);
    expect(thresholds.common.sessionGapHours).toBe(3);
    expect(thresholds.deck.segments).toBe(10);
    expect(thresholds.deck.segmentSeconds).toBe(30);
    expect(thresholds.chapters.boundaryWindowWeeks).toBe(6);
    expect(thresholds.spikeDay.minMessages).toBe(50);
    expect(thresholds.riddles.revealSeconds).toBe(15);
    expect(thresholds.riddles.minOptions).toBe(2);
    expect(thresholds.riddles.optionsDm).toBe(2);
    expect(thresholds.riddles.fingerprint.minSigma).toBe(1);
    expect(thresholds.riddles.fingerprint.minFeatures).toBe(2);
    expect(thresholds.mirror.maxParticipantsInPayload).toBe(50);
    expect(thresholds.mirror.twinMinCosine).toBe(0.6);
    expect(thresholds.deck.maxUserTracks).toBe(10);
    expect(thresholds.text.minTopWordLength).toBe(3);
    expect(thresholds.text.excludeNumericFromTops).toBe(true);
    expect(thresholds.text.typoMaxRareWords).toBe(20000);
    expect(thresholds.chatTilt.minScore).toBe(4);
    expect(thresholds.chatTilt.minLead).toBe(2);
    expect(thresholds.privacy.hideDatesPrecision).toBe("month");
    expect(thresholds.yoy.minWindowDays).toBe(60);
    expect(thresholds.yoy.minMsgsWindow).toBe(300);
    expect(thresholds.yoy.anomalyRatio).toBe(3);
    expect(thresholds.limits.searchPerMinutePerIp).toBe(30);
    expect(thresholds.limits.toneMaxItems).toBe(100);
    expect(thresholds.limits.linkMaxBytes).toBe(204800);
    expect(thresholds.limits.linkMaxDecompressedBytes).toBe(1048576);
    expect(thresholds.limits.linkTtlDays).toBe(7);
  });

  it("pins JSON schemas to draft 2020-12", () => {
    for (const schema of [
      aggregatesSchema,
      apiConfigSchema,
      aiJobCreateSchema,
      aiJobCreateResponseSchema,
      aiJobStatusSchema,
      deckSchema,
      linkPayloadSchema,
    ]) {
      expect(schema.$schema).toBe(DRAFT_2020_12);
    }
    expect(linkPayloadSchema.properties.tracks.maxItems).toBe(10);
    expect(linkPayloadSchema.properties.participants.maxItems).toBe(50);
  });

  it("bounds queued AI job items and allows optional encrypted author token", () => {
    expect(aiJobCreateSchema.properties.items.minItems).toBe(1);
    expect(aiJobCreateSchema.properties.items.maxItems).toBe(1000);
    const itemSchema = aiJobCreateSchema.properties.items.items;
    expect(itemSchema.additionalProperties).toBe(false);
    expect(itemSchema.properties.author.pattern).toBe("^[A-Za-z0-9_-]+$");

    const wordsProps = deckSchema.$defs.wordsData.properties;
    expect(wordsProps.monthlyTop.maxItems).toBe(12);
    expect(wordsProps.monthlyTop.items.properties.words.minItems).toBe(3);
    expect(deckSchema.$defs.mirrorCard.properties.highlights.maxItems).toBe(7);
    expect(deckSchema.$defs.mirrorCard.required.includes("highlights")).toBe(
      false,
    );
  });

  it("matches flags example to the flags contract", () => {
    expect(Object.keys(flagsExample).sort()).toEqual(
      Object.keys(apiConfigSchema.properties).sort(),
    );
    for (const value of Object.values(flagsExample)) {
      expect(typeof value).toBe("boolean");
    }
  });

  it("has sample aggregates by year", () => {
    const sample: Aggregates = {
      meta: {
        tz: "Europe/Moscow",
        firstMessageDay: "2026-01-01",
        lastMessageDay: "2026-12-31",
        chatKind: "group",
      },
      years: {
        "2026": {
          msgCount: 1,
          activeDays: 1,
          byDay: { "01-01": 1 },
          hourHist: Array.from({ length: 24 }, () => 0),
          weekdayHist: Array.from({ length: 7 }, () => 0),
          participants: { user1: { msgCount: 1 } },
          initiators: { user1: 1 },
          replyLatency: { median: null, p90: null, n: 0 },
          longestGapDays: 0,
          maxStreakDays: 1,
          topWords: [{ w: "привет", c: 1 }],
          topEmoji: [{ e: "🔥", c: 1 }],
        },
      },
    };
    expect(sample.years["2026"]?.msgCount).toBe(1);
  });

  it("has a privacy-shaped link payload sample", () => {
    const sample: LinkPayload = {
      version: 1,
      year: 2026,
      chatKind: "dm",
      chatTitle: null,
      period: { from: "2026-01-01", to: "2026-12-31" },
      privacy: { hideNames: true, hideQuotes: true, hideDates: false },
      participants: [{ id: "p1", name: null, msgCount: 120 }],
      slides: [
        {
          id: "s01",
          kind: "prologue",
          title: "Начало года",
          data: {
            msgCount: 120,
            activeDays: 60,
            participantCount: 2,
            firstMessage: { day: "2026-01", authorId: "p1" },
            balance: null,
          },
        },
      ],
      tracks: [
        { id: "3135556", title: "Synthetic Track", artist: "Synthetic Artist" },
      ],
    };
    expect(sample.participants[0]?.name).toBeNull();
  });
});

describe("recordsLibrary schema (#60, local-only 46 records, seeded 20)", () => {
  it("declares strict bounds for 46 items, 20 featured and top-20/monthly receipts", () => {
    const defs = deckSchema.$defs as Record<string, Record<string, unknown>>;
    const lib = defs.recordsLibrary as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(deckSchema.properties).toHaveProperty("recordsLibrary");
    expect((deckSchema.required as string[]).includes("recordsLibrary")).toBe(
      false,
    );
    expect(lib.properties.items).toMatchObject({ minItems: 46, maxItems: 46 });
    expect(lib.properties.featuredNums).toMatchObject({
      maxItems: 20,
      uniqueItems: true,
    });
    const item = defs.recordsLibraryItem as {
      additionalProperties: boolean;
      properties: Record<string, Record<string, unknown>>;
    };
    expect(item.additionalProperties).toBe(false);
    expect(item.properties.rows).toMatchObject({ maxItems: 20 });
    expect(item.properties.monthly).toMatchObject({ maxItems: 12 });
    expect(item.properties.facts).toMatchObject({ maxItems: 6 });
    expect(item.properties.grid).toMatchObject({ maxItems: 168 });
  });
});
