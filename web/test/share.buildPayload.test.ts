import type {
  Deck,
  DeckParticipant,
  DeckSlide,
  DeckTrack,
  Fingerprint,
  LinkPayload,
  MirrorCard,
  PrivacyToggles,
} from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import {
  assertPayloadSize,
  buildLinkPayload,
  buildLinkPayloadChecked,
  hideDatesInString,
  LINK_CIPHERTEXT_OVERHEAD,
  MAX_LINK_BYTES,
  measureEncryptedPayloadSize,
  PayloadTooLargeError,
} from "../src/share/buildPayload.ts";
import { deckMusicSeed, fnv1a32, mulberry32 } from "../src/shared/seed.ts";

const NAMES = ["Аня Синтетическая", "Борис Тестов", "Вера Пример"];

function fingerprint(seed = 1): Fingerprint {
  return {
    emojiPer100: 10 + seed,
    topEmoji: [
      { e: "🔥", c: 5 },
      { e: "😂", c: 3 },
      { e: "👍", c: 2 },
    ],
    medianLength: 20 + seed,
    parenthesesShare: 0.1,
    capsShare: 0.05,
    questionShare: 0.2,
    voiceShare: 0.02,
    stickerShare: 0.03,
    nightShare: 0.1,
    medianReplySec: 60,
    initiatedShare: 0.3,
  };
}

function makeCard(participantId: string): MirrorCard {
  return {
    participantId,
    superpower: {
      code: "initiator",
      label: "Зажигалка",
      evidence: 0.5,
    },
    fastestReplyToId: "p2",
    became: {
      before: {
        medianLength: 10,
        peakHour: 10,
        topEmoji: [{ e: "🔥", c: 2 }],
        newWord: null,
      },
      after: {
        medianLength: 12,
        peakHour: 20,
        topEmoji: [{ e: "😂", c: 2 }],
        newWord: "слово",
      },
    },
    favoriteWords: [
      { w: "Вера", c: 5 },
      { w: "слово", c: 4 },
    ],
    fingerprint: fingerprint(),
    axes: [
      { code: "initiative", value: 0.5 },
      { code: "volume", value: 0.3 },
    ],
    type: {
      code: "instigator",
      label: "Заводила · условный тип",
      evidence: [{ code: "initiative", value: 0.5 }],
    },
    twinId: "p2",
  };
}

function makeRiddle(id: string, riddle: "crownWord" | "nightOwl"): DeckSlide {
  const options = [
    { id: "p1", label: NAMES[0] ?? "p1" },
    { id: "p2", label: NAMES[1] ?? "p2" },
    { id: "p3", label: NAMES[2] ?? "p3" },
  ];
  return {
    id,
    kind: "riddle",
    title: `Загадка ${NAMES[0]}`,
    data: {
      riddle,
      question: `Кто ${NAMES[0]}?`,
      options,
      correctOptionId: "p1",
      reveal: `${NAMES[0]} — ответ`,
      detail:
        riddle === "crownWord"
          ? {
              word: "Вера",
              firstAuthorId: "p1",
              firstDay: "2026-01-20",
              totalCount: 25,
              repeatCount: 24,
            }
          : {
              winnerId: "p2",
              nights: 5,
              nightMessages: 20,
              totalNightMessages: 55,
            },
      revealAfterSec: 15,
    },
  };
}

function makeDeck(overrides: Partial<Deck> = {}): Deck {
  const participants: DeckParticipant[] = [
    { id: "p1", name: NAMES[0] ?? null, msgCount: 100 },
    { id: "p2", name: NAMES[1] ?? null, msgCount: 60 },
    { id: "p3", name: NAMES[2] ?? null, msgCount: 40 },
  ];
  const tracks: DeckTrack[] = Array.from({ length: 12 }, (_, i) => ({
    id: String(i + 1),
    title: i === 0 ? `Песня ${NAMES[0]}` : `Трек ${i + 1}`,
    artist: i === 0 ? (NAMES[1] ?? "Артист") : `Артист ${i + 1}`,
    preview: "https://example.invalid/preview.mp3",
  })) as DeckTrack[];
  const deck: Deck = {
    version: 1,
    mode: "group",
    year: 2026,
    chatTitle: `Чат ${NAMES[0]}`,
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants,
    chapters: [
      {
        index: 0,
        name: `Глава ${NAMES[0]}`,
        period: { from: "2026-01-01", to: "2026-04-30" },
        msgCount: 100,
        segmentId: "s02",
      },
    ],
    segments: [
      {
        id: "s01",
        index: 0,
        durationSec: 30,
        slides: [
          {
            id: "s01",
            kind: "prologue",
            title: `Начало с ${NAMES[0]}`,
            data: {
              msgCount: 200,
              activeDays: 100,
              participantCount: 3,
              firstMessage: { day: "2026-01-05", authorId: "p1" },
              balance: null,
            },
          },
        ],
      },
      {
        id: "s02",
        index: 1,
        durationSec: 30,
        slides: [
          {
            id: "s02",
            kind: "chapter",
            title: "Глава 1",
            data: {
              chapterIndex: 0,
              name: `${NAMES[0]} и ${NAMES[1]}`,
              period: { from: "2026-01-01", to: "2026-04-30" },
              msgCount: 100,
              topParticipantId: "p1",
              topWords: [
                { w: "Аня", c: 5 },
                { w: "слово", c: 10 },
              ],
              record: {
                code: "nightOwl",
                label: `Рекорд ${NAMES[2]}`,
                value: NAMES[2] ?? "—",
                participantId: "p2",
              },
              spikeMemory: { day: "2026-03-14", msgCount: 20 },
            },
          },
        ],
      },
      {
        id: "s03",
        index: 2,
        durationSec: 30,
        slides: [makeRiddle("s03", "crownWord")],
      },
      {
        id: "s04",
        index: 3,
        durationSec: 30,
        slides: [
          {
            id: "s04",
            kind: "spikeDay",
            title: "День всплеска",
            data: {
              day: "2026-03-14",
              msgCount: 80,
              participantIds: ["p1", "p2", "p3"],
              unusualWords: [
                { w: "Борис", c: 2 },
                { w: "уникальное", c: 1 },
              ],
              isFallback: false,
            },
          },
        ],
      },
      {
        id: "s05",
        index: 4,
        durationSec: 30,
        slides: [
          {
            id: "s05",
            kind: "words",
            title: `Слова ${NAMES[0]}`,
            data: {
              topWords: [
                { w: "Вера", c: 5 },
                { w: "слово", c: 10 },
              ],
              born: [{ w: "Аня", c: 3 }],
              died: [{ w: "Борис", c: 2 }],
              thenNow: {
                before: {
                  peakHour: 10,
                  medianLength: 20,
                  topEmoji: [{ e: "🔥", c: 2 }],
                  topWords: [{ w: "Вера", c: 1 }],
                  activePeople: 2,
                },
                after: {
                  peakHour: 20,
                  medianLength: 25,
                  topEmoji: [{ e: "😂", c: 3 }],
                  topWords: [{ w: "Аня", c: 1 }],
                  activePeople: 3,
                },
              },
              tilt: {
                code: "work",
                label: "Рабочий",
                share: 0.5,
                signs: ["слово «Аня»", "будни днём"],
                confidenceNote: "на глаз алгоритма",
              },
              pairWords: {
                shared: [
                  { w: "Вера", c: 2 },
                  { w: "общее", c: 3 },
                ],
                personal: [
                  {
                    participantId: "p1",
                    words: [
                      { w: "Аня", c: 1 },
                      { w: "личное", c: 2 },
                    ],
                  },
                  {
                    participantId: "p2",
                    words: [{ w: "Борис", c: 2 }],
                  },
                ],
              },
            },
          },
        ],
      },
      {
        id: "s06",
        index: 5,
        durationSec: 30,
        slides: [makeRiddle("s06", "nightOwl")],
      },
      {
        id: "s07",
        index: 6,
        durationSec: 30,
        slides: [
          {
            id: "s07",
            kind: "mirror",
            title: "Зеркало",
            data: {
              selectable: true,
              participants: participants.map((p) => ({ ...p })),
              cards: [makeCard("p1"), makeCard("p2"), makeCard("p3")],
              pairRoles: null,
            },
          },
        ],
      },
      {
        id: "s08",
        index: 7,
        durationSec: 30,
        slides: [
          {
            id: "s08",
            kind: "finale",
            title: "Финал 2026-03-14",
            data: {
              summary: [
                { label: "Лучший друг Ани", value: NAMES[0] ?? "" },
                { label: "Сообщений", value: 200 },
              ],
              hasTracks: true,
            },
          },
        ],
      },
      {
        id: "s09",
        index: 8,
        durationSec: 30,
        slides: [
          {
            id: "s09",
            kind: "record",
            title: "Рекорд",
            data: {
              records: [
                {
                  code: "record1",
                  label: `Рекорд ${NAMES[2]}`,
                  value: NAMES[2] ?? "—",
                  participantId: "p1",
                },
              ],
            },
          },
        ],
      },
    ],
    tracks,
    ...overrides,
  };
  return deck;
}

function collectParticipantRefs(value: unknown, refs: Set<string>): void {
  if (typeof value === "string") {
    if (/^p[0-9]{1,3}$/.test(value)) refs.add(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectParticipantRefs(item, refs);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) {
      collectParticipantRefs(child, refs);
    }
  }
}

function assertRefsExist(payload: LinkPayload): void {
  const refs = new Set<string>();
  collectParticipantRefs(payload.slides, refs);
  const ids = new Set(payload.participants.map((p) => p.id));
  for (const ref of refs) expect(ids.has(ref)).toBe(true);
}

async function gzipSize(payload: unknown): Promise<number> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const copy = new Uint8Array(bytes);
  const stream = new Blob([copy.buffer])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer()).byteLength;
}

describe("buildLinkPayload privacy", () => {
  it("hideNames removes all participant names, riddles, and scrubs C8 places", () => {
    const deck = makeDeck();
    const privacy: PrivacyToggles = {
      hideNames: true,
      hideQuotes: true,
      hideDates: false,
    };
    const payload = buildLinkPayload(deck, privacy);
    const json = JSON.stringify(payload);
    for (const name of NAMES) {
      expect(json).not.toContain(name);
    }
    for (const part of [
      "Аня",
      "Синтетическая",
      "Борис",
      "Тестов",
      "Вера",
      "Пример",
    ]) {
      expect(json).not.toContain(part);
    }
    expect(payload.chatTitle).toBeNull();
    expect(payload.participants).toHaveLength(3);
    expect(payload.participants.every((p) => p.name === null)).toBe(true);

    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind === "mirror" ? mirror.data.selectable : true).toBe(
      false,
    );
    expect(mirror?.kind === "mirror" ? mirror.data.cards.length : -1).toBe(1);
    expect(
      mirror?.kind === "mirror" ? mirror.data.cards[0]?.participantId : null,
    ).toBe("p1");
    expect(
      mirror?.kind === "mirror" ? mirror.data.participants.length : -1,
    ).toBe(3);
    expect(
      mirror?.kind === "mirror"
        ? mirror.data.participants.every((p) => p.name === null)
        : false,
    ).toBe(true);
    expect(
      mirror?.kind === "mirror" ? mirror.data.cards[0]?.favoriteWords : null,
    ).toEqual([{ w: "слово", c: 4 }]);

    expect(payload.slides.some((slide) => slide.kind === "riddle")).toBe(false);
    const recordSlides = payload.slides.filter(
      (slide) => slide.kind === "record",
    );
    expect(recordSlides.length).toBeGreaterThanOrEqual(2);
    const recordCodes: string[] = [];
    const replacedIds = new Set(["s03", "s06"]);
    for (const slide of payload.slides) {
      if (slide.kind === "record") {
        for (const record of slide.data.records) {
          recordCodes.push(record.code);
          if (replacedIds.has(slide.id)) {
            expect(record.participantId).toBeNull();
            expect(typeof record.value).toBe("number");
          }
        }
      }
      if (slide.kind === "chapter" && slide.data.record) {
        recordCodes.push(slide.data.record.code);
      }
    }
    expect(new Set(recordCodes).size).toBe(recordCodes.length);

    const chapter = payload.slides.find((slide) => slide.kind === "chapter");
    if (chapter?.kind === "chapter") {
      expect(chapter.data.name).toBe("Глава 1");
      expect(chapter.data.topWords.map((w) => w.w)).toEqual(["слово"]);
      expect(chapter.data.record?.label).toBe("Рекорд");
      expect(chapter.data.record?.value).toBe("—");
    }
    const spike = payload.slides.find((slide) => slide.kind === "spikeDay");
    if (spike?.kind === "spikeDay") {
      expect(spike.data.unusualWords.map((w) => w.w)).toEqual(["уникальное"]);
    }
    const words = payload.slides.find((slide) => slide.kind === "words");
    if (words?.kind === "words") {
      expect(words.data.topWords.map((w) => w.w)).toEqual(["слово"]);
      expect(words.data.born).toEqual([]);
      expect(words.data.died).toEqual([]);
      expect(words.data.thenNow?.before.topWords).toEqual([]);
      expect(words.data.thenNow?.after.topWords).toEqual([]);
      expect(words.data.pairWords?.shared.map((w) => w.w)).toEqual(["общее"]);
      expect(words.data.pairWords?.personal).toHaveLength(2);
      expect(words.data.pairWords?.personal[0]?.words.map((w) => w.w)).toEqual([
        "личное",
      ]);
      expect(words.data.pairWords?.personal[1]?.words).toEqual([]);
      expect(words.data.tilt?.signs.join(" ")).not.toContain("Аня");
    }
    const finale = payload.slides.find((slide) => slide.kind === "finale");
    if (finale?.kind === "finale") {
      expect(JSON.stringify(finale.data)).not.toContain("Аня");
    }
    assertRefsExist(payload);
  });

  it("hideNames can keep a chosen creator card", () => {
    const payload = buildLinkPayload(
      makeDeck(),
      { hideNames: true, hideQuotes: true, hideDates: false },
      { creatorId: "p2" },
    );
    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(
      mirror?.kind === "mirror"
        ? mirror.data.cards.map((card) => card.participantId)
        : [],
    ).toEqual(["p2"]);
  });

  it("keeps names, riddles and all cards when hideNames is false", () => {
    const payload = buildLinkPayload(makeDeck());
    expect(payload.chatTitle).toBe(`Чат ${NAMES[0]}`);
    expect(payload.participants[0]?.name).toBe(NAMES[0]);
    expect(
      payload.slides.filter((slide) => slide.kind === "riddle"),
    ).toHaveLength(2);
    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind === "mirror" ? mirror.data.cards.length : 0).toBe(3);
    expect(mirror?.kind === "mirror" ? mirror.data.selectable : false).toBe(
      true,
    );
    assertRefsExist(payload);
  });

  it("hideDates reduces period and every slide date to YYYY-MM", () => {
    const payload = buildLinkPayload(makeDeck(), {
      hideNames: false,
      hideQuotes: true,
      hideDates: true,
    });
    const json = JSON.stringify(payload);
    expect(json).not.toMatch(/[0-9]{4}-[0-9]{2}-[0-9]{2}/);
    expect(json).toContain("2026-01");
    expect(json).toContain("2026-12");
    expect(payload.period).toEqual({ from: "2026-01", to: "2026-12" });
    const prologue = payload.slides.find((slide) => slide.kind === "prologue");
    expect(
      prologue?.kind === "prologue" ? prologue.data.firstMessage?.day : null,
    ).toBe("2026-01");
    const chapter = payload.slides.find((slide) => slide.kind === "chapter");
    expect(chapter?.kind === "chapter" ? chapter.data.period.from : null).toBe(
      "2026-01",
    );
    expect(
      chapter?.kind === "chapter" ? chapter.data.spikeMemory?.day : null,
    ).toBe("2026-03");
    const spike = payload.slides.find((slide) => slide.kind === "spikeDay");
    expect(spike?.kind === "spikeDay" ? spike.data.day : null).toBe("2026-03");
    const riddle = payload.slides.find((slide) => slide.kind === "riddle");
    expect(riddle?.kind === "riddle" ? riddle.data.detail.firstDay : null).toBe(
      "2026-01",
    );
    const finale = payload.slides.find((slide) => slide.kind === "finale");
    expect(finale?.title).toBe("Финал 2026-03");
    expect(hideDatesInString("2026-03-14 и 2026-03")).toBe("2026-03 и 2026-03");

    const full = buildLinkPayload(makeDeck(), {
      hideNames: false,
      hideQuotes: true,
      hideDates: false,
    });
    expect(full.period).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(JSON.stringify(full)).toMatch(/2026-01-05/);
  });

  it("trims tracks to 10 and keeps only id/title/artist", () => {
    const payload = buildLinkPayload(makeDeck());
    expect(payload.tracks).toHaveLength(10);
    for (const track of payload.tracks) {
      expect(Object.keys(track).sort()).toEqual(["artist", "id", "title"]);
    }
  });

  it("normalizes DM riddles to 2 options and prunes dangling participant refs", () => {
    const base = makeDeck();
    const chapterSlide = base.segments[1]?.slides[0];
    const mirrorSlide = base.segments[6]?.slides[0];
    const wordsSlide = base.segments[4]?.slides[0];
    if (chapterSlide?.kind === "chapter") {
      chapterSlide.data.topParticipantId = "p99";
      if (chapterSlide.data.record)
        chapterSlide.data.record.participantId = "p99";
    }
    if (mirrorSlide?.kind === "mirror") {
      mirrorSlide.data.cards[0] = {
        ...(mirrorSlide.data.cards[0] as MirrorCard),
        twinId: "p99",
        fastestReplyToId: "p99",
      };
      mirrorSlide.data.cards[1] = {
        ...(mirrorSlide.data.cards[1] as MirrorCard),
        participantId: "p99",
      };
    }
    if (wordsSlide?.kind === "words" && wordsSlide.data.pairWords) {
      wordsSlide.data.pairWords.personal.push({
        participantId: "p99",
        words: [{ w: "слово", c: 1 }],
      });
    }
    const riddleSlide = base.segments[2]?.slides[0];
    if (riddleSlide?.kind === "riddle") {
      riddleSlide.data.options.push({ id: "p99", label: "Призрак" });
    }
    const spikeSlide = base.segments[3]?.slides[0];
    if (spikeSlide?.kind === "spikeDay") {
      spikeSlide.data.participantIds.push("p99");
    }

    const dmDeck = makeDeck({ mode: "dm" });
    const dmPayload = buildLinkPayload(dmDeck);
    const dmRiddle = dmPayload.slides.find((slide) => slide.kind === "riddle");
    expect(dmRiddle?.kind === "riddle" ? dmRiddle.data.options.length : 0).toBe(
      2,
    );

    const payload = buildLinkPayload(base);
    assertRefsExist(payload);
    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(
      mirror?.kind === "mirror"
        ? mirror.data.cards.some((card) => card.participantId === "p99")
        : true,
    ).toBe(false);
  });
});

describe("seeded music seed in payload", () => {
  it("stores the same seed used for the deck background and varies by chat", () => {
    const deck = makeDeck();
    const payload = buildLinkPayload(deck, deck.privacy);
    expect(payload.musicSeed).toBe(deckMusicSeed(deck));
    expect(payload.musicSeed).toBeGreaterThanOrEqual(0);

    const other = makeDeck({ chatTitle: "Другой чат" });
    const otherPayload = buildLinkPayload(other, other.privacy);
    expect(otherPayload.musicSeed).toBe(deckMusicSeed(other));
    expect(otherPayload.musicSeed).not.toBe(payload.musicSeed);
  });
});

describe("encrypted payload size", () => {
  it("worst case 50 participants, 2 riddles, 10 tracks fits in 200 KB", async () => {
    const participants: DeckParticipant[] = Array.from(
      { length: 50 },
      (_, i) => ({
        id: `p${i + 1}`,
        name: `Участник Синтетический ${i + 1}`,
        msgCount: 500 - i * 5,
      }),
    );
    const cards: MirrorCard[] = participants.map((p, i) => ({
      participantId: p.id,
      superpower: {
        code: "initiator",
        label: "Зажигалка",
        evidence: 0.5,
      },
      fastestReplyToId: `p${((i + 1) % 50) + 1}`,
      became: {
        before: {
          medianLength: 20,
          peakHour: 10,
          topEmoji: [{ e: "🔥", c: 5 }],
          newWord: null,
        },
        after: {
          medianLength: 25,
          peakHour: 20,
          topEmoji: [{ e: "😂", c: 4 }],
          newWord: "слово",
        },
      },
      favoriteWords: Array.from({ length: 5 }, (_, k) => ({
        w: `слово${k}`,
        c: 100 - k,
      })),
      fingerprint: {
        ...fingerprint(i),
        topEmoji: Array.from({ length: 20 }, (_, k) => ({
          e: "🔥",
          c: 20 - k,
        })),
      },
      axes: [
        { code: "initiative", value: 0.5 },
        { code: "replySpeed", value: 0.5 },
        { code: "volume", value: 0.5 },
        { code: "night", value: 0.5 },
        { code: "regularity", value: 0.5 },
        { code: "expressiveness", value: 0.5 },
        { code: "focus", value: 0.5 },
      ],
      type: {
        code: "instigator",
        label: "Заводила · условный тип",
        evidence: [{ code: "initiative", value: 0.5 }],
      },
      twinId: `p${((i + 2) % 50) + 1}`,
    }));
    const tracks: DeckTrack[] = Array.from({ length: 10 }, (_, i) => ({
      id: String(i + 1),
      title: `Длинное название трека номер ${i + 1}`,
      artist: `Длинное имя артиста номер ${i + 1}`,
    }));
    const topWords = Array.from({ length: 100 }, (_, i) => ({
      w: `длинноеслово${i}`,
      c: 100 - i,
    }));
    const deck: Deck = {
      version: 1,
      mode: "group",
      year: 2026,
      chatTitle: "Большой синтетический чат",
      period: { from: "2026-01-01", to: "2026-12-31" },
      privacy: { hideNames: false, hideQuotes: true, hideDates: false },
      participants,
      chapters: [],
      segments: [
        {
          id: "s01",
          index: 0,
          durationSec: 30,
          slides: [
            {
              id: "s01",
              kind: "prologue",
              title: "Пролог",
              data: {
                msgCount: 10_000,
                activeDays: 300,
                participantCount: 50,
                firstMessage: { day: "2026-01-01", authorId: "p1" },
                balance: null,
              },
            },
          ],
        },
        {
          id: "s02",
          index: 1,
          durationSec: 30,
          slides: [makeRiddle("s02", "crownWord")],
        },
        {
          id: "s03",
          index: 2,
          durationSec: 30,
          slides: [
            {
              id: "s03",
              kind: "words",
              title: "Слова",
              data: {
                topWords,
                born: topWords.slice(0, 50),
                died: topWords.slice(0, 50),
                thenNow: {
                  before: {
                    peakHour: 10,
                    medianLength: 20,
                    topEmoji: [{ e: "🔥", c: 5 }],
                    topWords,
                    activePeople: 50,
                  },
                  after: {
                    peakHour: 20,
                    medianLength: 25,
                    topEmoji: [{ e: "😂", c: 4 }],
                    topWords,
                    activePeople: 50,
                  },
                },
                tilt: {
                  code: "work",
                  label: "Рабочий",
                  share: 1,
                  signs: ["будни днём"],
                  confidenceNote: "на глаз алгоритма",
                },
                pairWords: null,
              },
            },
          ],
        },
        {
          id: "s04",
          index: 3,
          durationSec: 30,
          slides: [makeRiddle("s04", "nightOwl")],
        },
        {
          id: "s05",
          index: 4,
          durationSec: 30,
          slides: [
            {
              id: "s05",
              kind: "mirror",
              title: "Зеркало",
              data: {
                selectable: true,
                participants,
                cards,
                pairRoles: null,
              },
            },
          ],
        },
        {
          id: "s06",
          index: 5,
          durationSec: 30,
          slides: [
            {
              id: "s06",
              kind: "finale",
              title: "Финал",
              data: {
                summary: [{ label: "Сообщений", value: 10_000 }],
                hasTracks: true,
              },
            },
          ],
        },
      ],
      tracks,
    };
    const payload = await buildLinkPayloadChecked(deck);
    const size = await measureEncryptedPayloadSize(payload);
    expect(LINK_CIPHERTEXT_OVERHEAD).toBe(29);
    expect(MAX_LINK_BYTES).toBe(204_800);
    expect(size).toBe((await gzipSize(payload)) + 29);
    expect(size).toBeLessThanOrEqual(MAX_LINK_BYTES);
  });

  it("rejects an oversized payload", async () => {
    const payload = buildLinkPayload(makeDeck());
    const alphabet =
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/";
    let state = 0x9e3779b9;
    const chars: string[] = [];
    for (let i = 0; i < 400_000; i += 1) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      chars.push(alphabet[(state >>> 0) % alphabet.length] ?? "a");
    }
    const oversized = {
      ...payload,
      slides: [
        {
          ...payload.slides[0],
          title: chars.join(""),
        },
        ...payload.slides.slice(1),
      ],
    };
    await expect(assertPayloadSize(oversized)).rejects.toBeInstanceOf(
      PayloadTooLargeError,
    );
  });
});

describe("deterministic hashes and music seed", () => {
  it("keeps stable FNV-1a and mulberry32 values", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(fnv1a32("a")).toBe(0xe40c292c);
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let i = 0; i < 10; i += 1) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("derives music seed from chat title and period without user-specific fields", () => {
    const input = {
      chatTitle: "Синтетика",
      year: 2026,
      period: { from: "2026-01-01", to: "2026-12-31" },
    };
    expect(deckMusicSeed(input)).toBe(
      fnv1a32("Синтетика||2026-01-01..2026-12-31|"),
    );
    expect(deckMusicSeed(input)).toBe(deckMusicSeed({ ...input }));
  });
});

describe("deterministic hashes and music seed", () => {
  it("keeps stable FNV-1a and mulberry32 values", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(fnv1a32("a")).toBe(0xe40c292c);
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let i = 0; i < 10; i += 1) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("derives music seed from chat title and period without user-specific fields", () => {
    const input = {
      chatTitle: "Синтетика",
      year: 2026,
      period: { from: "2026-01-01", to: "2026-12-31" },
    };
    expect(deckMusicSeed(input)).toBe(
      fnv1a32("Синтетика||2026-01-01..2026-12-31|"),
    );
    expect(deckMusicSeed(input)).toBe(deckMusicSeed({ ...input }));
  });
});
