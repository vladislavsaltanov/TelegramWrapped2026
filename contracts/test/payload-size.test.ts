import { describe, expect, it } from "vitest";
import type {
  DeckSlide,
  Fingerprint,
  LinkPayload,
  MirrorCard,
  MirrorData,
  WordCount,
} from "../src/index.ts";

const LINK_MAX_BYTES = 204800;
/** version(1) + iv(12) + AES-GCM tag(16) */
const ENCRYPTION_OVERHEAD = 1 + 12 + 16;

function repeated(prefix: string, length: number, seed: number): string {
  let text = "";
  let index = 0;
  while (text.length < length) {
    text += `${prefix}${seed}-${index}-`;
    index += 1;
  }
  return text.slice(0, length);
}

function makeWords(participantIndex: number, count: number): WordCount[] {
  const words: WordCount[] = [];
  for (let i = 0; i < count; i += 1) {
    const suffix = String(i).padStart(3, "0");
    const stem = `слово${participantIndex}х${suffix}абвгдежзиклмнопрстуфхцчшщ`;
    words.push({ w: stem.slice(0, 16), c: count - i });
  }
  return words;
}

function makeFingerprint(): Fingerprint {
  return {
    emojiPer100: 12.5,
    topEmoji: [
      { e: "🔥", c: 20 },
      { e: "😂", c: 15 },
    ],
    medianLength: 42,
    parenthesesShare: 0.25,
    capsShare: 0.05,
    questionShare: 0.12,
    voiceShare: 0.03,
    stickerShare: 0.07,
    nightShare: 0.18,
    medianReplySec: 120,
    initiatedShare: 0.4,
  };
}

function makeCard(participantIndex: number): MirrorCard {
  const id = `p${participantIndex + 1}`;
  return {
    participantId: id,
    superpower: {
      code: "emoji",
      label: repeated("Суперсила", 100, participantIndex),
      evidence: 3.5,
    },
    fastestReplyToId: participantIndex === 0 ? null : "p1",
    became: {
      before: {
        medianLength: 30,
        peakHour: 21,
        topEmoji: [{ e: "🔥", c: 3 }],
        newWord: "словоновое",
      },
      after: {
        medianLength: 45,
        peakHour: 22,
        topEmoji: [{ e: "😂", c: 5 }],
        newWord: "словодругое",
      },
    },
    favoriteWords: makeWords(participantIndex, 5),
    fingerprint: makeFingerprint(),
    axes: [
      { code: "initiative", value: 0.8 },
      { code: "speed", value: 0.6 },
      { code: "volume", value: 0.7 },
      { code: "night", value: 0.2 },
      { code: "regularity", value: 0.5 },
      { code: "expressiveness", value: 0.9 },
      { code: "focus", value: 0.4 },
    ],
    type: {
      code: "memeologist",
      label: repeated("Условный тип", 100, participantIndex),
      evidence: [
        { code: "expressiveness", value: 0.9 },
        { code: "volume", value: 0.7 },
      ],
    },
    twinId:
      participantIndex === 0 ? null : `p${((participantIndex + 1) % 50) + 1}`,
  };
}

function makeWorstCasePayload(): LinkPayload {
  const participants = Array.from({ length: 50 }, (_, index) => ({
    id: `p${index + 1}`,
    name: repeated("Участник", 128, index),
    msgCount: 10_000 - index,
  }));
  const cards = Array.from({ length: 50 }, (_, index) => makeCard(index));
  const mirror: MirrorData = {
    selectable: true,
    participants,
    cards,
    pairRoles: null,
  };
  const riddleSlide = (id: string, titleSeed: number): DeckSlide => ({
    id,
    kind: "riddle",
    title: repeated("Загадка", 500, titleSeed),
    data: {
      riddle: "crownWord",
      question: repeated("Кто первым сказал", 500, titleSeed),
      options: [
        { id: "p1", label: repeated("Вариант", 200, 1) },
        { id: "p2", label: repeated("Вариант", 200, 2) },
        { id: "p3", label: repeated("Вариант", 200, 3) },
        { id: "p4", label: repeated("Вариант", 200, 4) },
      ],
      correctOptionId: "p2",
      reveal: repeated("Раскрытие", 500, titleSeed),
      detail: {
        word: "слово",
        firstDay: "2026-03-14",
        repeats: 1234,
        isDm: false,
      },
      revealAfterSec: 15,
    },
  });
  const chapter = (
    index: number,
    id: string,
    titleSeed: number,
  ): DeckSlide => ({
    id,
    kind: "chapter",
    title: repeated("Глава", 500, titleSeed),
    data: {
      chapterIndex: index,
      name: repeated("Название главы", 200, titleSeed),
      period: { from: "2026-01-01", to: "2026-04-30" },
      msgCount: 12345,
      topParticipantId: "p1",
      topWords: makeWords(titleSeed, 50),
      record: {
        code: "loudestDay",
        label: repeated("Рекорд", 200, titleSeed),
        value: 500,
        participantId: "p3",
      },
      spikeMemory: { day: "2026-03-14", msgCount: 80 },
    },
  });
  const slides: DeckSlide[] = [
    {
      id: "s01",
      kind: "prologue",
      title: repeated("Пролог", 500, 0),
      data: {
        msgCount: 100_000,
        activeDays: 365,
        participantCount: 50,
        firstMessage: { day: "2026-01-01", authorId: "p1" },
        balance: null,
      },
    },
    chapter(0, "s02", 1),
    riddleSlide("s03", 2),
    chapter(1, "s04", 3),
    {
      id: "s05",
      kind: "spikeDay",
      title: repeated("Всплеск", 500, 4),
      data: {
        day: "2026-03-14",
        msgCount: 80,
        participantIds: participants.map((participant) => participant.id),
        unusualWords: makeWords(4, 10),
        isFallback: false,
      },
    },
    riddleSlide("s06", 5),
    chapter(2, "s07", 6),
    {
      id: "s08",
      kind: "words",
      title: repeated("Слова года", 500, 7),
      data: {
        topWords: makeWords(7, 100),
        born: makeWords(10, 20),
        died: makeWords(11, 20),
        thenNow: {
          before: {
            peakHour: 21,
            medianLength: 30,
            topEmoji: [{ e: "🔥", c: 10 }],
            topWords: makeWords(8, 50),
            activePeople: 50,
          },
          after: {
            peakHour: 22,
            medianLength: 45,
            topEmoji: [{ e: "😂", c: 20 }],
            topWords: makeWords(9, 50),
            activePeople: 50,
          },
        },
        tilt: {
          code: "friendly",
          label: repeated("Дружеский", 100, 8),
          share: 0.65,
          signs: [repeated("признак", 100, 9)],
          confidenceNote: "на глаз алгоритма",
        },
        pairWords: null,
      },
    },
    {
      id: "s09",
      kind: "mirror",
      title: repeated("Зеркало", 500, 9),
      data: mirror,
    },
    {
      id: "s10",
      kind: "finale",
      title: repeated("Финал", 500, 10),
      data: {
        summary: Array.from({ length: 10 }, (_, index) => ({
          label: repeated("Итог", 200, index),
          value: "значение",
        })),
        hasTracks: true,
      },
    },
  ];
  const tracks = Array.from({ length: 10 }, (_, index) => ({
    id: String(3135556 + index),
    title: repeated("Трек", 256, index),
    artist: repeated("Артист", 256, index),
  }));
  return {
    version: 1,
    year: 2026,
    chatKind: "group",
    chatTitle: repeated("Название чата", 256, 0),
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants,
    slides,
    tracks,
  };
}

async function gzipSize(text: string): Promise<number> {
  const input = new TextEncoder().encode(text);
  const stream = new Blob([input])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const compressed = await new Response(stream).arrayBuffer();
  return compressed.byteLength;
}

describe("link payload size", () => {
  it("fits 200 KB with mirror for 50 participants and two riddles", async () => {
    const payload = makeWorstCasePayload();
    const json = JSON.stringify(payload);
    const compressed = await gzipSize(json);
    const encrypted = compressed + ENCRYPTION_OVERHEAD;
    console.log(
      `payload worst case: raw=${json.length} B, gzip=${compressed} B, encrypted=${encrypted} B`,
    );
    expect(payload.participants.length).toBe(50);
    expect(
      payload.slides.filter((slide) => slide.kind === "riddle").length,
    ).toBe(2);
    expect(payload.tracks.length).toBe(10);
    expect(encrypted).toBeLessThanOrEqual(LINK_MAX_BYTES);
  });
});
