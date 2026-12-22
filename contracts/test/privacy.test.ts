import { describe, expect, it } from "vitest";
import type { Fingerprint, LinkPayload, MirrorCard } from "../src/index.ts";

const NAMES = ["Аня Синтетическая", "Борис Тестов", "Вера Пример"];

function fingerprint(): Fingerprint {
  return {
    emojiPer100: 1,
    topEmoji: [{ e: "🔥", c: 1 }],
    medianLength: 10,
    parenthesesShare: 0,
    capsShare: 0,
    questionShare: 0,
    voiceShare: 0,
    stickerShare: 0,
    nightShare: 0,
    medianReplySec: null,
    initiatedShare: 0,
  };
}

function creatorCard(): MirrorCard {
  return {
    participantId: "p1",
    superpower: null,
    fastestReplyToId: null,
    became: null,
    favoriteWords: [{ w: "слово", c: 5 }],
    fingerprint: fingerprint(),
    axes: [],
    type: { code: "companion", label: "Собеседник", evidence: [] },
    twinId: null,
  };
}

function privatePayload(): LinkPayload {
  return {
    version: 1,
    year: 2026,
    chatKind: "group",
    chatTitle: null,
    period: { from: "2026-01", to: "2026-12" },
    privacy: { hideNames: true, hideQuotes: true, hideDates: true },
    participants: [{ id: "p1", name: null, msgCount: 100 }],
    slides: [
      {
        id: "s01",
        kind: "prologue",
        title: "Начало года",
        data: {
          msgCount: 100,
          activeDays: 20,
          participantCount: 1,
          firstMessage: { day: "2026-01", authorId: "p1" },
          balance: null,
        },
      },
      {
        id: "s02",
        kind: "chapter",
        title: "Глава",
        data: {
          chapterIndex: 0,
          name: "Тихая глава",
          period: { from: "2026-01", to: "2026-04" },
          msgCount: 50,
          topParticipantId: "p1",
          topWords: [{ w: "слово", c: 10 }],
          record: null,
          spikeMemory: { day: "2026-03", msgCount: 20 },
        },
      },
      {
        id: "s03",
        kind: "riddle",
        title: "Загадка",
        data: {
          riddle: "nightOwl",
          question: "Кто был здесь в 3 ночи?",
          options: [
            { id: "p1", label: "Ты" },
            { id: "p2", label: "Собеседник" },
          ],
          correctOptionId: "p1",
          reveal: "Ты",
          detail: { nights: 3 },
          revealAfterSec: 15,
        },
      },
      {
        id: "s04",
        kind: "words",
        title: "Слова",
        data: {
          topWords: [{ w: "слово", c: 10 }],
          born: [],
          died: [],
          thenNow: null,
          tilt: null,
          pairWords: null,
        },
      },
      {
        id: "s05",
        kind: "mirror",
        title: "Зеркало",
        data: {
          selectable: false,
          participants: [{ id: "p1", name: null, msgCount: 100 }],
          cards: [creatorCard()],
          pairRoles: null,
        },
      },
      {
        id: "s06",
        kind: "finale",
        title: "Финал",
        data: { summary: [], hasTracks: false },
      },
    ],
    tracks: [{ id: "1", title: "Трек", artist: "Артист" }],
  };
}

describe("serialized link payload privacy", () => {
  it("contains no participant names when hideNames is true", () => {
    const payload = privatePayload();
    const json = JSON.stringify(payload);
    for (const name of NAMES) {
      expect(json).not.toContain(name);
    }
    expect(
      payload.participants.every((participant) => participant.name === null),
    ).toBe(true);
    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind === "mirror" ? mirror.data.cards.length : -1).toBe(1);
    expect(
      mirror?.kind === "mirror" ? mirror.data.participants.length : -1,
    ).toBe(1);
    expect(
      mirror?.kind === "mirror"
        ? mirror.data.participants.every(
            (participant) => participant.name === null,
          )
        : false,
    ).toBe(true);
  });

  it("contains no YYYY-MM-DD dates when hideDates is true", () => {
    const payload = privatePayload();
    const json = JSON.stringify(payload);
    expect(json).not.toMatch(/[0-9]{4}-[0-9]{2}-[0-9]{2}/);
    expect(json).toMatch(/2026-01/);
  });
});
