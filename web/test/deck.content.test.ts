import { describe, expect, it } from "vitest";
import nightFixture from "../../fixtures/synthetic/night/result.json" with {
  type: "json",
};
import spikeFixture from "../../fixtures/synthetic/spike/result.json" with {
  type: "json",
};
import topicsFixture from "../../fixtures/synthetic/topics/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";

function buildFromFixture(fixture: unknown) {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (record) => {
      messages.push(record);
    },
  });
  const text = JSON.stringify(fixture);
  for (let offset = 0; offset < text.length; offset += 64 * 1024) {
    parser.write(text.slice(offset, offset + 64 * 1024));
  }
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  const built = buildDeck(summary, undefined, analysis);
  return {
    ...built,
    allSlides: built.deck.segments.flatMap((segment) => segment.slides),
  };
}

function slideOf(slides: ReturnType<typeof buildDeck>["slides"], id: string) {
  const slide = slides.find((item) => item.id === id);
  if (!slide) throw new Error(`missing slide ${id}`);
  return slide;
}

describe("deck content on synthetic fixtures", () => {
  it("topics: real chapters with expected boundaries and titles, seeded real riddles", () => {
    const { slides, allSlides } = buildFromFixture(topicsFixture);
    const chapterSlides = ["s02", "s04", "s07"].map((id) =>
      slideOf(slides, id),
    );
    for (const slide of chapterSlides) {
      expect(slide.kind).toBe("chapter");
      expect(slide.title.toLowerCase()).not.toContain("заглушка");
    }
    const chapters = chapterSlides.map((slide) => {
      if (slide.kind !== "chapter") throw new Error("expected chapter");
      return slide.data;
    });
    expect(chapters.map((chapter) => chapter.name)).toEqual([
      "дедлайн проект",
      "лобби рейд",
      "семинар сессия",
    ]);
    expect(chapters[0]?.period.from).toBe("2026-01-01");
    expect(chapters[0]?.period.to).toBe("2026-04-29");
    expect(chapters[1]?.period.from).toBe("2026-04-30");
    expect(chapters[1]?.period.to).toBe("2026-09-02");
    expect(chapters[2]?.period.from).toBe("2026-09-03");
    expect(chapters[2]?.period.to).toBe("2026-12-31");
    expect(chapters.map((chapter) => chapter.msgCount)).toEqual([
      238, 252, 240,
    ]);

    const riddleSlides = allSlides.filter((slide) => slide.kind === "riddle");
    expect(riddleSlides.length).toBeGreaterThanOrEqual(1);
    expect(riddleSlides.length).toBeLessThanOrEqual(3);
    const kindsSeen = new Set<string>();
    for (const r of riddleSlides) {
      if (r.kind !== "riddle") continue;
      kindsSeen.add(r.data.riddle);
      expect(r.data.detail.placeholder).toBeUndefined();
      expect(r.data.options.some((o) => o.id === r.data.correctOptionId)).toBe(
        true,
      );
    }
    expect(kindsSeen.size).toBe(riddleSlides.length);
  });

  it("spike: real spike day with expected date, volume and words, not a record", () => {
    const { slides, allSlides } = buildFromFixture(spikeFixture);
    const spike = slideOf(slides, "s05");
    expect(spike.kind).toBe("spikeDay");
    if (spike.kind !== "spikeDay") throw new Error("expected spikeDay");
    expect(spike.title).toBe("Всплеск года");
    expect(spike.data.isFallback).toBe(false);
    expect(spike.data.day).toBe("2026-03-14");
    expect(spike.data.msgCount).toBe(80);
    expect(spike.data.participantIds.length).toBe(4);
    expect(spike.data.unusualWords.length).toBe(3);
    expect(spike.data.unusualWords[0]?.w).toBe("пишите");

    for (const id of ["s02", "s04", "s07"]) {
      const slide = slideOf(slides, id);
      expect(slide.kind).toBe("chapter");
      expect(slide.title.toLowerCase()).not.toContain("заглушка");
    }
    for (const slide of allSlides) {
      expect(slide.title.toLowerCase()).not.toContain("заглушка");
    }
    const riddleSlides = allSlides.filter((slide) => slide.kind === "riddle");
    expect(riddleSlides.length).toBeLessThanOrEqual(3);
  });

  it("night: seeded riddles from pool and real chapter slides, no placeholders", () => {
    const { slides, allSlides } = buildFromFixture(nightFixture);
    // night fixture has nightOwl + fingerprint passing thresholds; seed decides 1+1 or 2+0.
    const riddleSlides = allSlides.filter((slide) => slide.kind === "riddle");
    expect(riddleSlides.length).toBe(2);
    const nightRiddle = riddleSlides.find(
      (slide) => slide.kind === "riddle" && slide.data.riddle === "nightOwl",
    );
    expect(nightRiddle?.kind).toBe("riddle");
    if (nightRiddle?.kind === "riddle") {
      expect(nightRiddle.data.options.length).toBe(4);
      const correct = nightRiddle.data.options.find(
        (option) => option.id === nightRiddle.data.correctOptionId,
      );
      expect(correct?.label).toBe("Гоша");
      expect(nightRiddle.data.reveal).toContain("Гоша");
    }
    for (const id of ["s02", "s04", "s07"]) {
      const slide = slideOf(slides, id);
      expect(slide.kind).toBe("chapter");
      expect(slide.title.toLowerCase()).not.toContain("заглушка");
    }
    // Both s03 and s06 primaries are either real riddle or real record — never placeholder.
    for (const id of ["s03", "s06"]) {
      const slot = slideOf(slides, id);
      if (slot.kind === "record") {
        expect(slot.data.records.length).toBeGreaterThanOrEqual(1);
      } else {
        expect(slot.kind).toBe("riddle");
      }
    }
  });
});
