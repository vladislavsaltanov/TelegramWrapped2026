import { describe, expect, it } from "vitest";
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import { buildLinkPayload } from "../src/share/buildPayload.ts";
import { validateLinkPayload } from "../src/share/linkClient.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";

function parseFixture(fixture: unknown) {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (r) => messages.push(r),
  });
  parser.write(JSON.stringify(fixture));
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  return { summary, analysis };
}

describe("recordsLibrary wired into real buildDeckAnalysis + buildDeck (#60)", () => {
  it("populates all 46 items with deck-mapped participantIds and seeded featured 20", () => {
    for (const fixture of [groupFixture, dmFixture]) {
      const { summary, analysis } = parseFixture(fixture);
      const { deck } = buildDeck(summary, undefined, analysis);
      expect(deck.recordsLibrary).toBeDefined();
      const lib = deck.recordsLibrary;
      if (!lib) continue;
      expect(lib.items).toHaveLength(46);
      lib.items.forEach((item, idx) => {
        expect(item.num).toBe(idx + 1);
      });
      expect(lib.featuredNums.length).toBe(Math.min(20, lib.totalAvailable));
      const participantIds = new Set(deck.participants.map((p) => p.id));
      for (const item of lib.items) {
        if (item.participantId !== undefined) {
          expect(participantIds.has(item.participantId)).toBe(true);
        }
        for (const r of [...(item.facts ?? []), ...(item.rows ?? [])]) {
          if (r.participantId !== undefined)
            expect(participantIds.has(r.participantId)).toBe(true);
          if (r.targetParticipantId !== undefined)
            expect(participantIds.has(r.targetParticipantId)).toBe(true);
        }
        for (const o of item.guess?.options ?? []) {
          if (o.participantId !== undefined)
            expect(participantIds.has(o.participantId)).toBe(true);
        }
        if (item.guess) {
          expect(item.guess.options.map((o) => o.id)).toContain(
            item.guess.correctOptionId,
          );
        }
      }
    }
  });

  it("applies hideNames/hideDates on deck.recordsLibrary and never puts library into LinkPayload", () => {
    const { summary, analysis } = parseFixture(groupFixture);
    const names = summary.participants
      .map((p) => p.name)
      .filter((n): n is string => typeof n === "string" && n.length > 0);
    const privacy = { hideNames: true, hideQuotes: true, hideDates: true };
    const { deck } = buildDeck(summary, privacy, analysis);
    expect(deck.recordsLibrary).toBeDefined();
    const json = JSON.stringify(deck.recordsLibrary);
    for (const n of names) {
      expect(json).not.toContain(n);
    }
    expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}/u);

    const payload = buildLinkPayload(deck, privacy);
    const plain = JSON.parse(JSON.stringify(payload)) as Record<
      string,
      unknown
    >;
    expect("recordsLibrary" in plain).toBe(false);
    expect(JSON.stringify(plain)).not.toContain("noisyMinute");
    expect(validateLinkPayload(plain)).not.toBeNull();
  });
});
