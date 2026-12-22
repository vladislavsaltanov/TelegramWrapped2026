import { describe, expect, it } from "vitest";
import channelFixture from "../../fixtures/synthetic/channel/result.json" with {
  type: "json",
};
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import soloFixture from "../../fixtures/synthetic/solo/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";

function analyzeFixture(fixture: unknown) {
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
  return { summary, analysis };
}

describe("release gate: no stub slides", () => {
  it("fails if any slide is still marked as заглушка", () => {
    const fixtures: Array<[string, unknown]> = [
      ["group", groupFixture],
      ["dm", dmFixture],
      ["solo", soloFixture],
      ["channel", channelFixture],
    ];
    const stubSlides: string[] = [];
    for (const [name, fixture] of fixtures) {
      const { summary, analysis } = analyzeFixture(fixture);
      const { deck } = buildDeck(summary, undefined, analysis);
      for (const segment of deck.segments) {
        for (const slide of segment.slides) {
          const text = `${slide.title} ${slide.subtitle ?? ""} ${JSON.stringify(slide.data)}`;
          if (text.toLowerCase().includes("заглушка")) {
            stubSlides.push(`${name}/${slide.id}/${slide.kind}`);
          }
        }
      }
    }
    expect(stubSlides).toEqual([]);
  });
});
