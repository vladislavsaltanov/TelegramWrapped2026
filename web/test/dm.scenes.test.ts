import type { MirrorCard } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { DM_EXTRA_IDS, withDmSceneSlides } from "../src/deck/dmScenes.ts";
import { buildDemoDeck, buildDemoDmDeck } from "../src/demo/demoDeck.ts";
import type { TelegramChatSummary } from "../src/parser/parseTelegram.ts";
import { buildLinkPayload } from "../src/share/buildPayload.ts";
import { superpowerFact } from "../src/ui/deck/SlideDom.tsx";

describe("DM rubric scenes in segment.slides", () => {
  it("keeps group decks untouched", () => {
    const group = buildDemoDeck();
    expect(withDmSceneSlides(group, null)).toBe(group);
  });

  it("adds schema-shaped extras without breaking 10x30s segments or primary ids", () => {
    const deck = withDmSceneSlides(buildDemoDmDeck(), null);
    expect(deck.segments).toHaveLength(10);
    expect(deck.segments.reduce((sum, s) => sum + s.durationSec, 0)).toBe(300);
    const ids: string[] = [];
    const participantsIds = new Set(deck.participants.map((p) => p.id));

    for (const segment of deck.segments) {
      expect(segment.slides.length).toBeLessThanOrEqual(5);
      expect(segment.slides[0]?.id).toBe(segment.id);
      for (const slide of segment.slides) {
        ids.push(slide.id);
        expect(slide.id).toMatch(/^s[0-9]{2}$/);
        if (slide.kind === "record") {
          expect(slide.data.records.length).toBeGreaterThanOrEqual(1);
          expect(slide.data.records.length).toBeLessThanOrEqual(3);
          for (const record of slide.data.records) {
            expect(record.code.length).toBeLessThanOrEqual(64);
            expect(record.label.length).toBeLessThanOrEqual(200);
            expect(
              record.participantId === null ||
                participantsIds.has(record.participantId),
            ).toBe(true);
          }
        }
        if (slide.kind === "chapter") {
          expect(slide.data.chapterIndex).toBeGreaterThanOrEqual(0);
          expect(slide.data.chapterIndex).toBeLessThanOrEqual(2);
          expect(slide.data.topWords.length).toBeLessThanOrEqual(50);
        }
        if (slide.kind === "words") {
          expect(slide.data.topWords.length).toBeLessThanOrEqual(100);
        }
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(withDmSceneSlides(deck, null)).toEqual(deck);

    const calendar = deck.segments[1]?.slides[1];
    expect(calendar?.id).toBe(DM_EXTRA_IDS.calendar);
    if (calendar?.kind === "chapter") {
      expect(calendar.data.topWords.reduce((sum, w) => sum + w.c, 0)).toBe(
        calendar.data.msgCount,
      );
    }
    const hours = deck.segments[6]?.slides[1];
    expect(hours?.id).toBe(DM_EXTRA_IDS.hours);
    if (hours?.kind === "chapter") {
      expect(hours.data.topWords.length).toBeLessThanOrEqual(24);
      for (const entry of hours.data.topWords) {
        expect(entry.c).toBeGreaterThanOrEqual(1);
        expect(entry.w).toMatch(/^([01]\d|2[0-3])$/);
      }
      expect(hours.data.topWords.reduce((sum, w) => sum + w.c, 0)).toBe(
        hours.data.msgCount,
      );
    }

    expect(ids).toContain(DM_EXTRA_IDS.award);
    expect(ids).toContain("s10");
  });

  it("builds extras for real DM summaries and scrubs names when hideNames=true", () => {
    const summary: TelegramChatSummary = {
      chat: { id: "42", name: "Аня и Миша", type: "personal_chat", kind: "dm" },
      tz: "Europe/Moscow",
      msgCount: 12000,
      activeDays: 300,
      participantCount: 2,
      firstMessage: { day: "2026-01-02", authorId: "u1" },
      firstMessageDay: "2026-01-02",
      lastMessageDay: "2026-12-30",
      participants: [
        { id: "u1", name: "Аня", msgCount: 7000 },
        { id: "u2", name: "Миша", msgCount: 5000 },
      ],
      meId: "u1",
      aggregates: {
        meta: {
          tz: "Europe/Moscow",
          firstMessageDay: "2026-01-02",
          lastMessageDay: "2026-12-30",
          chatKind: "dm",
        },
        years: {
          "2026": {
            msgCount: 12000,
            activeDays: 300,
            byDay: { "01-05": 120, "06-14": 90, "11-20": 40 },
            hourHist: Array.from({ length: 24 }, (_, h) =>
              h === 22 ? 1800 : h < 6 ? 600 : 300,
            ),
            weekdayHist: Array.from({ length: 7 }, () => 1700),
            participants: { u1: { msgCount: 7000 }, u2: { msgCount: 5000 } },
            initiators: { u1: 400, u2: 160 },
            replyLatency: { median: 80, p90: 900, n: 500 },
            longestGapDays: 3,
            maxStreakDays: 24,
            topWords: [{ w: "привет", c: 100 }],
            topEmoji: [{ e: "🔥", c: 50 }],
          },
        },
      },
    };

    const { deck, slides } = buildDeck(
      summary,
      { hideNames: true, hideQuotes: true, hideDates: true },
      null,
    );
    expect(slides).toHaveLength(10);
    expect(deck.segments).toHaveLength(10);
    const serialized = JSON.stringify(deck);
    expect(serialized).not.toContain("Аня");
    expect(serialized).not.toContain("Миша");
    expect(serialized).not.toContain("Аня и Миша");

    const all = deck.segments.flatMap((s) => s.slides);
    const extraIds = all
      .filter((slide) => !/^s(0[1-9]|10)$/.test(slide.id))
      .map((slide) => slide.id);
    expect(extraIds).toContain(DM_EXTRA_IDS.balance);
    expect(extraIds).toContain(DM_EXTRA_IDS.calendar);
    expect(extraIds).toContain(DM_EXTRA_IDS.hours);
    expect(serialized).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("keeps 10 primary slides in the 7-day link payload", () => {
    const dm = buildDemoDmDeck();
    const payload = buildLinkPayload(dm, dm.privacy);
    expect(payload.slides).toHaveLength(10);
    expect(payload.slides[0]?.id).toBe("s01");
    expect(payload.slides.map((s) => s.id)).toEqual([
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
  });

  it("formats superpower evidence by code without percent on seconds or chars", () => {
    const mirrorSlide = buildDemoDmDeck().segments[8]?.slides[0];
    if (mirrorSlide?.kind !== "mirror" || !mirrorSlide.data.cards[0]) {
      throw new Error("expected mirror card");
    }
    const base: MirrorCard = mirrorSlide.data.cards[0];

    const fastReply = superpowerFact({
      ...base,
      superpower: { code: "fastReply", label: "Быстрый ответ", evidence: -188 },
    });
    expect(fastReply.value).not.toContain("%");
    expect(fastReply.value).not.toContain("-");
    expect(fastReply.value).toContain("мин");

    const longMessages = superpowerFact({
      ...base,
      superpower: { code: "longMessages", label: "Длинные", evidence: 41 },
    });
    expect(longMessages.value).toBe("41 симв.");
    expect(longMessages.value).not.toContain("%");

    const universal = superpowerFact({
      ...base,
      superpower: { code: "universal", label: "Универсал", evidence: 0 },
    });
    expect(universal.value).toBe("");
  });
});
