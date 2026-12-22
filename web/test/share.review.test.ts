import type {
  Deck,
  DeckSlide,
  Fingerprint,
  MirrorCard,
  MirrorData,
  PrivacyToggles,
} from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import {
  buildLinkPayload,
  buildLinkPayloadChecked,
  buildPayload,
  hideDatesInString,
} from "../src/share/buildPayload.ts";
import { createNameScrubber } from "../src/share/scrub.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";

const HIDE_NAMES: PrivacyToggles = {
  hideNames: true,
  hideQuotes: true,
  hideDates: false,
};

function fingerprint(): Fingerprint {
  return {
    emojiPer100: 0,
    topEmoji: [],
    medianLength: 0,
    parenthesesShare: 0,
    capsShare: 0,
    questionShare: 0,
    voiceShare: 0,
    stickerShare: 0,
    nightShare: 0,
    medianReplySec: null,
    initiatedShare: 0,
  };
}

function card(participantId: string): MirrorCard {
  return {
    participantId,
    superpower: { code: "universal", label: "Аня", evidence: 1 },
    fastestReplyToId: null,
    became: {
      before: {
        medianLength: 1,
        peakHour: 1,
        topEmoji: [],
        newWord: "Аня",
      },
      after: {
        medianLength: 1,
        peakHour: 1,
        topEmoji: [],
        newWord: "Аааня",
      },
    },
    favoriteWords: [
      { w: "Аня", c: 2 },
      { w: "Аааня", c: 1 },
    ],
    fingerprint: fingerprint(),
    axes: [],
    type: { code: "companion", label: "Аня", evidence: [] },
    twinId: null,
  };
}

function mirrorDeck(): Deck {
  const data: MirrorData = {
    selectable: false,
    participants: [{ id: "p1", name: null, msgCount: 10 }],
    cards: [card("p1")],
    pairRoles: null,
  };
  const slide: DeckSlide = {
    id: "s01",
    kind: "mirror",
    title: "Зеркало",
    data,
  };
  return {
    version: 1,
    mode: "group",
    year: 2026,
    chatTitle: null,
    period: { from: "2026-01", to: "2026-12" },
    privacy: HIDE_NAMES,
    participants: [{ id: "p1", name: null, msgCount: 10 }],
    chapters: [],
    segments: [{ id: "s01", index: 0, durationSec: 30, slides: [slide] }],
    tracks: [],
  };
}

function analyzeGroup() {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (record) => {
      messages.push(record);
    },
  });
  const text = JSON.stringify(groupFixture);
  for (let offset = 0; offset < text.length; offset += 64 * 1024) {
    parser.write(text.slice(offset, offset + 64 * 1024));
  }
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  return { summary, analysis };
}

describe("security review fixes", () => {
  it("scrubber matches stretched, uppercase and ё/е variants of names", () => {
    const scrubber = createNameScrubber(["Аня", "Алёна"]);
    expect(scrubber.matches("Аааня")).toBe(true);
    expect(scrubber.matches("АНЯ")).toBe(true);
    expect(scrubber.matches("Алёнка")).toBe(true);
    expect(scrubber.scrub("Привет, Аааня!", "—")).not.toContain("Аааня");
    expect(
      scrubber.filterWords([
        { w: "Аааня", c: 2 },
        { w: "слово", c: 1 },
      ]),
    ).toEqual([{ w: "слово", c: 1 }]);
  });

  it("scrubs became.newWord and favoriteWords when hideNames with raw names option", () => {
    const deck = mirrorDeck();
    const payload = buildLinkPayload(deck, HIDE_NAMES, {
      names: ["Аня"],
      creatorId: "p1",
    });
    const json = JSON.stringify(payload);
    expect(json).not.toContain("Аня");
    expect(json).not.toContain("Аааня");
    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind === "mirror" ? mirror.data.cards.length : -1).toBe(1);
    if (mirror?.kind === "mirror") {
      const creator = mirror.data.cards[0];
      expect(creator?.became?.before.newWord).toBeNull();
      expect(creator?.became?.after.newWord).toBeNull();
      expect(creator?.favoriteWords).toBeNull();
      expect(creator?.superpower?.label).not.toContain("Аня");
      expect(creator?.type.label).not.toContain("Аня");
    }
  });

  it("buildDeck(hideNames) + payload leaks no participant names anywhere", () => {
    const { summary, analysis } = analyzeGroup();
    const yearAgg = summary.aggregates.years["2026"];
    if (!yearAgg) throw new Error("missing year");
    yearAgg.topWords.push({ w: "Аня", c: 50 });
    analysis.chapters.chapters[0]?.topWords.push({ w: "Аня", c: 50 });
    const creatorCard = analysis.mirror.cards[0];
    if (creatorCard) {
      creatorCard.favoriteWords = [
        { w: "Аня", c: 5 },
        { w: "Аааня", c: 2 },
      ];
      creatorCard.became = {
        before: {
          medianLength: 1,
          peakHour: 1,
          topEmoji: [],
          newWord: "Аня",
        },
        after: {
          medianLength: 1,
          peakHour: 1,
          topEmoji: [],
          newWord: "Аааня",
        },
      };
      creatorCard.superpower = {
        code: "universal",
        label: "Аня",
        evidence: 1,
      };
    }
    const { deck } = buildDeck(summary, HIDE_NAMES, analysis);
    const creatorId = deck.participants[0]?.id;
    const payload = buildLinkPayload(deck, HIDE_NAMES, {
      ...(creatorId === undefined ? {} : { creatorId }),
    });
    const json = JSON.stringify({ deck, payload });
    expect(json).not.toContain("Аня");
    expect(json).not.toContain("Аааня");
  });

  it("hideDatesInString handles dates adjacent to letters, underscores and digits", () => {
    expect(hideDatesInString("Архив 2026-03-14_notes")).toBe(
      "Архив 2026-03_notes",
    );
    expect(hideDatesInString("2026-03-14T20:00")).toBe("2026-03T20:00");
    expect(hideDatesInString("12026-03-14")).toBe("12026-03-14");
  });

  it("buildPayload is the size-checked async entry point", async () => {
    expect(buildPayload).toBe(buildLinkPayloadChecked);
    const payload = await buildPayload(mirrorDeck(), HIDE_NAMES, {
      names: ["Аня"],
      creatorId: "p1",
    });
    expect(payload.version).toBe(1);
  });
});
