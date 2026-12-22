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
    participants: [
      { id: "p1", name: null, msgCount: 100 },
      { id: "p2", name: null, msgCount: 60 },
      { id: "p3", name: null, msgCount: 40 },
    ],
    slides: [
      {
        id: "s01",
        kind: "prologue",
        title: "Начало года",
        data: {
          msgCount: 200,
          activeDays: 20,
          participantCount: 3,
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
        kind: "record",
        title: "Рекорд вместо загадки",
        data: {
          records: [
            {
              code: "nightOwl",
              label: "Кто был здесь в 3 ночи",
              value: 3,
              participantId: "p1",
            },
          ],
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
          participants: [
            { id: "p1", name: null, msgCount: 100 },
            { id: "p2", name: null, msgCount: 60 },
            { id: "p3", name: null, msgCount: 40 },
          ],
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
    for (const child of Object.values(value))
      collectParticipantRefs(child, refs);
  }
}

describe("serialized link payload privacy", () => {
  it("contains no participant names when hideNames is true", () => {
    const payload = privatePayload();
    const json = JSON.stringify(payload);
    for (const name of NAMES) {
      expect(json).not.toContain(name);
    }
    expect(payload.participants.length).toBe(3);
    expect(
      payload.participants.every((participant) => participant.name === null),
    ).toBe(true);
    const mirror = payload.slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind === "mirror" ? mirror.data.cards.length : -1).toBe(1);
    expect(
      mirror?.kind === "mirror" ? mirror.data.participants.length : -1,
    ).toBe(3);
    expect(
      mirror?.kind === "mirror"
        ? mirror.data.participants.every(
            (participant) => participant.name === null,
          )
        : false,
    ).toBe(true);
    expect(payload.slides.some((slide) => slide.kind === "riddle")).toBe(false);
    expect(payload.slides.some((slide) => slide.kind === "record")).toBe(true);
  });

  it("every participant referenced by a slide exists in participants", () => {
    const payload = privatePayload();
    const refs = new Set<string>();
    collectParticipantRefs(payload.slides, refs);
    const ids = new Set(
      payload.participants.map((participant) => participant.id),
    );
    expect(refs.size).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ids.has(ref)).toBe(true);
    }
  });

  it("contains no YYYY-MM-DD dates when hideDates is true", () => {
    const payload = privatePayload();
    const json = JSON.stringify(payload);
    expect(json).not.toMatch(/[0-9]{4}-[0-9]{2}-[0-9]{2}/);
    expect(json).toMatch(/2026-01/);
  });
});
