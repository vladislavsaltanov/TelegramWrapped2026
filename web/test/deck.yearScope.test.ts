import { describe, expect, it } from "vitest";
import twoYearsFixture from "../../fixtures/synthetic/twoYears/result.json" with {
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
  return { summary, analysis, ...buildDeck(summary, undefined, analysis) };
}

describe("deck is scoped to the wrapped year", () => {
  it("twoYears: prologue and finale report one year, not the whole export", () => {
    const { summary, analysis, slides } = buildFromFixture(twoYearsFixture);
    const yearAgg = summary.aggregates.years[String(analysis.year)];
    expect(yearAgg).toBeDefined();
    if (!yearAgg) return;

    const prologue = slides[0];
    if (prologue?.kind !== "prologue") throw new Error("expected prologue");
    expect(prologue.data.msgCount).toBe(yearAgg.msgCount);
    expect(prologue.data.activeDays).toBe(yearAgg.activeDays);
    expect(prologue.data.activeDays).toBeLessThanOrEqual(366);
    expect(prologue.data.msgCount).toBeLessThan(summary.msgCount);

    const finale = slides[slides.length - 1];
    if (finale?.kind !== "finale") throw new Error("expected finale");
    const values = finale.data.summary.map((item) => item.value);
    expect(values).toContain(yearAgg.msgCount);
    expect(values).not.toContain(summary.msgCount);
  });

  it("twoYears: participants are ranked by the wrapped year", () => {
    const { summary, analysis, deck } = buildFromFixture(twoYearsFixture);
    const yearAgg = summary.aggregates.years[String(analysis.year)];
    if (!yearAgg) throw new Error("missing year aggregates");
    const yearTotal = Object.values(yearAgg.participants).reduce(
      (sum, item) => sum + item.msgCount,
      0,
    );
    const deckTotal = deck.participants.reduce(
      (sum, item) => sum + item.msgCount,
      0,
    );
    expect(deckTotal).toBe(yearTotal);
    expect(deckTotal).toBeLessThan(summary.msgCount);
  });

  it("twoYears: no record reveals the word of the year before the words slide", () => {
    const { deck, slides } = buildFromFixture(twoYearsFixture);
    const words = slides.find((slide) => slide.kind === "words");
    if (words?.kind !== "words") throw new Error("expected words slide");
    const topWord = words.data.topWords[0]?.w;
    expect(topWord).toBeTruthy();
    if (!topWord) return;

    const wordsIndex = slides.findIndex((slide) => slide.kind === "words");
    for (const [index, slide] of slides.entries()) {
      if (index >= wordsIndex) break;
      if (slide.kind === "record") {
        for (const record of slide.data.records) {
          expect(record.code).not.toBe("topWord");
          expect(record.value).not.toBe(topWord);
        }
      }
      if (slide.kind === "chapter") {
        expect(slide.data.record?.code).not.toBe("topWord");
        expect(slide.data.record?.value).not.toBe(topWord);
      }
    }
    expect(deck.segments).toHaveLength(10);
  });
});
