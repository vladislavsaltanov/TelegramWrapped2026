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
  return buildDeck(summary, undefined, analysis);
}

function slideOf(slides: ReturnType<typeof buildDeck>["slides"], id: string) {
  const slide = slides.find((item) => item.id === id);
  if (!slide) throw new Error(`missing slide ${id}`);
  return slide;
}

describe("deck content on synthetic fixtures", () => {
  it("topics: real chapters with expected boundaries and titles, real crown word riddle", () => {
    const { slides } = buildFromFixture(topicsFixture);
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

    const riddle = slideOf(slides, "s03");
    expect(riddle.kind).toBe("riddle");
    if (riddle.kind !== "riddle") throw new Error("expected riddle");
    expect(riddle.data.riddle).toBe("crownWord");
    expect(riddle.data.question).toContain("лобби");
    expect(riddle.data.reveal).toContain("Аня");
    expect(riddle.data.reveal).toContain("79");
    const correct = riddle.data.options.find(
      (option) => option.id === riddle.data.correctOptionId,
    );
    expect(correct?.label).toBe("Аня");
  });

  it("spike: real spike day with expected date, volume and words, not a record", () => {
    const { slides } = buildFromFixture(spikeFixture);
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
    const riddle = slideOf(slides, "s03");
    expect(riddle.kind).toBe("riddle");
    if (riddle.kind === "riddle") {
      expect(riddle.data.riddle).toBe("crownWord");
    }
  });

  it("night: real night-owl riddle and real chapter slides, not records", () => {
    const { slides } = buildFromFixture(nightFixture);
    const riddle = slideOf(slides, "s06");
    expect(riddle.kind).toBe("riddle");
    if (riddle.kind !== "riddle") throw new Error("expected riddle");
    expect(riddle.data.riddle).toBe("nightOwl");
    expect(riddle.data.options.length).toBe(4);
    const correct = riddle.data.options.find(
      (option) => option.id === riddle.data.correctOptionId,
    );
    expect(correct?.label).toBe("Гоша");
    expect(riddle.data.reveal).toContain("Гоша");
    expect(riddle.data.reveal).toContain("12");
    expect(riddle.data.reveal).toContain("18");

    for (const id of ["s02", "s04", "s07"]) {
      const slide = slideOf(slides, id);
      expect(slide.kind).toBe("chapter");
      expect(slide.title.toLowerCase()).not.toContain("заглушка");
    }
    // night fixture has too few repeats for crownWord, so s03 is a real record fallback.
    expect(slideOf(slides, "s03").kind).toBe("record");
  });
});
