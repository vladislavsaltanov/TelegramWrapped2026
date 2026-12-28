import type { ChatKind, DeckSlide } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import { buildDeck } from "../src/deck/buildDeck.ts";
import type { TelegramChatSummary } from "../src/parser/parseTelegram.ts";

function summary(kind: ChatKind, people: number): TelegramChatSummary {
  const participants = Array.from({ length: people }, (_, index) => ({
    id: `user${index + 1}`,
    name: `Участник ${index + 1}`,
    msgCount: 100 - index,
  }));
  return {
    chat: { id: "1", name: "Синтетика", type: "private_supergroup", kind },
    tz: "UTC",
    msgCount: 300,
    activeDays: 20,
    participantCount: people,
    firstMessage: { day: "2026-01-01", authorId: participants[0]?.id ?? null },
    firstMessageDay: "2026-01-01",
    lastMessageDay: "2026-12-31",
    participants,
    meId: null,
  };
}

function kinds(slides: DeckSlide[]): string[] {
  return slides.map((slide) => slide.kind);
}

describe("skeleton deck", () => {
  it("builds 10 segments for group and DM", () => {
    for (const kind of ["group", "dm"] as const) {
      const { deck, slides } = buildDeck(summary(kind, kind === "dm" ? 2 : 4));
      expect(deck.segments.length).toBe(10);
      expect(deck.segments.map((segment) => segment.id)).toEqual([
        "s01",
        "s02",
        "s03",
        "s04",
        "s05",
        "s06",
        "s07",
        "s08",
        "s09",
        "s10",
      ]);
      expect(deck.segments.every((segment) => segment.durationSec === 30)).toBe(
        true,
      );
      // C5: without precomputed riddle analysis, slots are honest record
      // fallbacks — fake placeholder riddles were removed (DECISIONS #50).
      expect(kinds(slides)).toEqual([
        "prologue",
        "chapter",
        "record",
        "chapter",
        "spikeDay",
        "record",
        "chapter",
        "words",
        "mirror",
        "finale",
      ]);
      expect(deck.chapters.length).toBe(3);
      expect(deck.chapters.map((chapter) => chapter.segmentId)).toEqual([
        "s02",
        "s04",
        "s07",
      ]);
      expect(deck.segments).toHaveLength(10);
      for (const segment of deck.segments) {
        expect(segment.slides[0]?.id).toBe(segment.id);
        for (const slide of segment.slides) {
          expect(slide.id).toMatch(/^s[0-9]{2}$/);
          if (slide.kind === "record") {
            const keys = slide.data.records.map(
              (record) => `${record.code}|${record.participantId ?? ""}`,
            );
            expect(new Set(keys).size).toBe(keys.length);
            for (const record of slide.data.records) {
              expect(record.code.startsWith("placeholder")).toBe(false);
            }
          }
        }
      }
    }
  });

  it("uses records instead of people riddles for solo", () => {
    const { deck, slides } = buildDeck(summary("solo", 1));
    expect(deck.segments.length).toBe(10);
    expect(kinds(slides)).toEqual([
      "prologue",
      "chapter",
      "record",
      "chapter",
      "spikeDay",
      "record",
      "chapter",
      "words",
      "mirror",
      "finale",
    ]);
    for (const slide of slides) {
      if (slide.kind !== "record") continue;
      const codes = slide.data.records.map((record) => record.code);
      expect(new Set(codes).size).toBe(codes.length);
    }
  });

  it("builds channel without mirror and riddles", () => {
    const { deck, slides } = buildDeck(summary("channel", 1));
    expect(deck.segments.length).toBe(10);
    expect(kinds(slides)).toEqual([
      "prologue",
      "chapter",
      "record",
      "chapter",
      "spikeDay",
      "record",
      "chapter",
      "words",
      "record",
      "finale",
    ]);
    expect(kinds(slides)).not.toContain("mirror");
    expect(kinds(slides)).not.toContain("riddle");
  });

  it("hides names when requested", () => {
    const { deck } = buildDeck(summary("group", 3), {
      hideNames: true,
      hideQuotes: true,
      hideDates: true,
    });
    expect(deck.chatTitle).toBeNull();
    expect(
      deck.participants.every((participant) => participant.name === null),
    ).toBe(true);
    expect(deck.period).toEqual({ from: "2026-01", to: "2026-12" });
  });
});
