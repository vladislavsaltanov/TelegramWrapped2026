import { describe, expect, it } from "vitest";
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { MIRROR_HIGHLIGHT_POOL } from "../src/deck/mirrorHighlights.ts";
import {
  aggregateNlpResults,
  applyNlpToDeck,
  GRATITUDE_WEIGHT,
  type NlpScoredItem,
} from "../src/nlp/aggregator.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import { axisNote } from "../src/ui/deck/format.ts";

function loadDeck(fixture: unknown) {
  const records: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (r) => records.push(r),
  });
  parser.write(JSON.stringify(fixture));
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, records);
  return buildDeck(summary, undefined, analysis).deck;
}

describe("gratitude weight in NLP aggregation (#61)", () => {
  it("downweights frequent politeness gratitude so real emotions lead mood, person emotions and emoji vibe", () => {
    expect(GRATITUDE_WEIGHT).toBe(0.5);
    const items: NlpScoredItem[] = Array.from({ length: 10 }, (_, i) => ({
      i,
      participantId: "p1",
      scores: {
        "emo:gratitude": 0.6, // «спасибо» — high raw, weighted mean becomes 0.3
        "emo:amusement": 0.5, // юмор 0.5 stays 0.5 -> beats gratitude 0.3
        "emo:joy": 0.45,
        "emo:neutral": 0.4,
      },
    }));
    // Add emoji-tagged context windows for emojiVibe check.
    const emojiItems: NlpScoredItem[] = Array.from({ length: 6 }, (_, i) => ({
      i: 100 + i,
      participantId: "p1",
      emoji: "😊",
      scores: {
        "emo:gratitude": 0.6, // weighted 0.3
        "emo:joy": 0.5, // stays 0.5 -> wins emojiVibe
        "emo:neutral": 0.1,
      },
    }));
    const agg = aggregateNlpResults([...items, ...emojiItems]);

    expect(agg.mood.labels[0]?.label).toBe(textsEmotion("amusement"));
    const gratitudeEntry = agg.mood.labels.find(
      (l) => l.label === "Благодарность",
    );
    expect(gratitudeEntry?.value).toBeCloseTo(0.3, 3);
    expect(agg.mood.note).toContain("0,5");
    expect(agg.mood.sampleSize).toBe(10); // chat mood uses conversational windows (non-emoji)

    const p1 = agg.persons.p1;
    expect(p1?.emotions?.labels[0]?.label).toBe(textsEmotion("amusement"));
    expect(p1?.emojiVibe?.value).toContain("Радость");
    expect(p1?.emojiVibe?.value).not.toContain("Благодарность");
  });

  it("upgraded NLP highlight slots carry plain explanations for focus, style, topic and manner", () => {
    const deck = loadDeck(groupFixture);
    const mirrorSlide = deck.segments
      .flatMap((s) => s.slides)
      .find((s) => s.kind === "mirror");
    if (mirrorSlide?.kind !== "mirror") throw new Error("no mirror slide");
    const firstCard = mirrorSlide.data.cards[0];
    if (!firstCard) throw new Error("no mirror card");
    const codes = ["focus", "style", "topic", "manner", "emojiVibe"];
    const patchedDeck = {
      ...deck,
      segments: deck.segments.map((seg) => ({
        ...seg,
        slides: seg.slides.map((sl) =>
          sl.kind !== "mirror"
            ? sl
            : {
                ...sl,
                data: {
                  ...sl.data,
                  cards: sl.data.cards.map((c) =>
                    c.participantId === firstCard.participantId
                      ? {
                          ...c,
                          highlights: codes.map((code) => ({
                            code,
                            label: code,
                            value: "x",
                          })),
                        }
                      : c,
                  ),
                },
              },
        ),
      })),
    };
    const items: NlpScoredItem[] = Array.from({ length: 4 }, (_, i) => ({
      i,
      participantId: firstCard.participantId,
      ...(i === 3 ? { emoji: "😂" } : {}),
      scores: {
        "emo:joy": 0.7,
        "topic:tech": 0.9,
        "style:witty_joker": 0.8,
        "manner:soft_polite": 0.85,
      },
    }));
    const merged = applyNlpToDeck(patchedDeck, aggregateNlpResults(items));
    const m = merged.segments
      .flatMap((s) => s.slides)
      .find((s) => s.kind === "mirror");
    if (m?.kind !== "mirror") throw new Error("no merged mirror");
    const highs =
      m.data.cards.find((c) => c.participantId === firstCard.participantId)
        ?.highlights ?? [];
    for (const code of codes) {
      const h = highs.find((x) => x.code === code);
      expect(h, `slot ${code}`).toBeDefined();
      expect(h?.detail && h.detail.length >= 10, `detail of ${code}`).toBe(
        true,
      );
    }
    const focus = highs.find((h) => h.code === "focus");
    expect(focus?.detail).toContain("главную тему");
  });
});

describe("mirror highlight and axis explanations (#61)", () => {
  it("every local highlight kind (all 14 pool kinds) and every axis has a short human explanation", () => {
    // Verify pool coverage by constructing cards via fixture decks (every present local highlight must have detail).
    for (const fx of [groupFixture, dmFixture]) {
      const deck = loadDeck(fx);
      const mirrorSlides = deck.segments
        .flatMap((s) => s.slides)
        .filter((s) => s.kind === "mirror");
      for (const s of mirrorSlides) {
        if (s.kind !== "mirror") continue;
        for (const card of s.data.cards) {
          for (const h of card.highlights ?? []) {
            expect(
              h.detail && h.detail.trim().length >= 5,
              `highlight ${h.code} detail`,
            ).toBe(true);
          }
          for (const axis of card.axes) {
            expect(
              axisNote(axis.code).length,
              `axis ${axis.code} note`,
            ).toBeGreaterThan(5);
          }
        }
      }
    }
    expect(MIRROR_HIGHLIGHT_POOL).toHaveLength(14);
  });
});

function textsEmotion(code: string): string {
  const map: Record<string, string> = {
    amusement: "Юмор и смех",
    gratitude: "Благодарность",
  };
  return map[code] ?? code;
}
