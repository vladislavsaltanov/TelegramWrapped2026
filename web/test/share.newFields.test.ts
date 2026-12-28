import type { Deck, MirrorData, WordsData } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import { buildLinkPayload } from "../src/share/buildPayload.ts";
import { validateLinkPayload } from "../src/share/linkClient.ts";

const NAMES = ["Аня Синтетическая", "Борис Тестов"];

function fingerprint() {
  return {
    emojiPer100: 5,
    topEmoji: [{ e: "🔥", c: 2 }],
    medianLength: 20,
    parenthesesShare: 0.1,
    capsShare: 0,
    questionShare: 0.2,
    voiceShare: 0,
    stickerShare: 0,
    nightShare: 0.1,
    medianReplySec: 30,
    initiatedShare: 0.5,
  };
}

function makeDeck(): Deck {
  const wordsData: WordsData = {
    topWords: [{ w: "привет", c: 40 }],
    born: [],
    died: [],
    thenNow: null,
    tilt: {
      code: "friendly",
      label: "Дружеский",
      share: 0.6,
      signs: ["тёплый тон"],
      confidenceNote: "по выборке из 40",
      shares: { work: 0.1, friendly: 0.6, gaming: 0.3 },
    },
    pairWords: null,
    monthlyTop: [
      {
        month: "2026-03",
        words: [
          { w: "март", c: 9 },
          { w: "снег", c: 5 },
          { w: "кот", c: 4 },
        ],
      },
      {
        month: "2026-04",
        words: [
          { w: "весна", c: 8 },
          { w: "дождь", c: 6 },
          { w: "бар", c: 3 },
        ],
      },
    ],
    mood: {
      sampleSize: 40,
      note: "по выборке из 40",
      labels: [
        { label: "joy", value: 0.5 },
        { label: "amusement", value: 0.3 },
      ],
    },
  };
  const mirrorData: MirrorData = {
    selectable: true,
    participants: [
      { id: "p1", name: NAMES[0] ?? null, msgCount: 100 },
      { id: "p2", name: NAMES[1] ?? null, msgCount: 80 },
    ],
    pairRoles: null,
    cards: [
      {
        participantId: "p1",
        superpower: null,
        fastestReplyToId: null,
        became: null,
        favoriteWords: null,
        fingerprint: fingerprint(),
        axes: [],
        type: { code: "companion", label: "Собеседник", evidence: [] },
        twinId: null,
        highlights: [
          {
            code: "mood",
            label: "Настроение",
            value: `Тепло и радость с ${NAMES[1]}`,
            detail: `По выборке из 40`,
          },
          { code: "twin", label: "Двойник", value: NAMES[1] ?? "—" },
        ],
      },
    ],
  };
  return {
    version: 1,
    mode: "group",
    year: 2026,
    chatTitle: "Тестовый чат",
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants: [
      { id: "p1", name: NAMES[0] ?? null, msgCount: 100 },
      { id: "p2", name: NAMES[1] ?? null, msgCount: 80 },
    ],
    chapters: [],
    segments: [
      {
        id: "s08",
        index: 7,
        durationSec: 30,
        slides: [
          { id: "s08", kind: "words", title: "Слова года", data: wordsData },
        ],
      },
      {
        id: "s09",
        index: 8,
        durationSec: 30,
        slides: [
          { id: "s09", kind: "mirror", title: "Зеркало", data: mirrorData },
        ],
      },
    ],
    tracks: [],
  };
}

describe("new optional rubric fields in links and privacy", () => {
  it("keeps highlights, monthlyTop, mood and tilt shares and passes client validation", () => {
    const deck = makeDeck();
    const payload = buildLinkPayload(deck, deck.privacy);
    const wordsSlide = payload.slides.find((s) => s.kind === "words");
    const mirrorSlide = payload.slides.find((s) => s.kind === "mirror");
    expect(
      wordsSlide?.kind === "words" && wordsSlide.data.monthlyTop,
    ).toHaveLength(2);
    expect(
      mirrorSlide?.kind === "mirror" && mirrorSlide.data.cards[0]?.highlights,
    ).toHaveLength(2);
    expect(validateLinkPayload(payload)).not.toBeNull();

    // Old payloads without optional fields remain valid
    const clean = JSON.parse(JSON.stringify(payload));
    delete clean.slides[0].data.monthlyTop;
    delete clean.slides[0].data.mood;
    delete clean.slides[0].data.tilt.shares;
    delete clean.slides[1].data.cards[0].highlights;
    expect(validateLinkPayload(clean)).not.toBeNull();
  });

  it("scrubs names inside highlights and monthlyTop under hideNames and stays schema-valid", () => {
    const deck = makeDeck();
    const payload = buildLinkPayload(deck, {
      hideNames: true,
      hideQuotes: true,
      hideDates: true,
    });
    const raw = JSON.stringify(payload);
    for (const name of NAMES) expect(raw).not.toContain(name);
    expect(validateLinkPayload(payload)).not.toBeNull();

    // Client validator rejects malformed optional shapes (empty month top / >7 highlights)
    const broken = JSON.parse(
      JSON.stringify(buildLinkPayload(makeDeck(), makeDeck().privacy)),
    );
    broken.slides[0].data.monthlyTop[0].words = [{ w: "а", c: 1 }];
    expect(validateLinkPayload(broken)).toBeNull();

    const seven = JSON.parse(
      JSON.stringify(buildLinkPayload(makeDeck(), makeDeck().privacy)),
    );
    seven.slides[1].data.cards[0].highlights = Array.from(
      { length: 7 },
      (_, i) => ({
        code: `h${i}`,
        label: "L",
        value: "V",
      }),
    );
    expect(validateLinkPayload(seven)).not.toBeNull();

    const tooMany = JSON.parse(
      JSON.stringify(buildLinkPayload(makeDeck(), makeDeck().privacy)),
    );
    tooMany.slides[1].data.cards[0].highlights = Array.from(
      { length: 8 },
      (_, i) => ({
        code: `h${i}`,
        label: "L",
        value: "V",
      }),
    );
    expect(validateLinkPayload(tooMany)).toBeNull();
  });
});
