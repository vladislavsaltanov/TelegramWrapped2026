import type { Aggregates, YearAggregates } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import topicsFixture from "../../fixtures/synthetic/topics/result.json" with {
  type: "json",
};
import { findChapters } from "../src/categories/story/chapters.ts";
import { addDays, daysBetween } from "../src/categories/story/util.ts";
import type { MessageRecord, Pass1Result } from "../src/shared/pipeline.ts";

interface RawFixtureMessage {
  id: number;
  type?: string;
  date_unixtime?: string | number;
  from?: string;
  from_id?: string;
  text?: string | Array<{ text?: string } | string>;
}

interface RawFixture {
  name?: string;
  type?: string;
  messages: RawFixtureMessage[];
}

function fixtureText(raw: RawFixtureMessage): string {
  if (typeof raw.text === "string") return raw.text;
  if (!Array.isArray(raw.text)) return "";
  return raw.text
    .map((part) => (typeof part === "string" ? part : (part.text ?? "")))
    .join("");
}

function fixtureRecords(fixture: RawFixture): MessageRecord[] {
  const records: MessageRecord[] = [];
  for (const raw of fixture.messages) {
    if (raw.type !== "message") continue;
    const timestampSec = Number(raw.date_unixtime);
    const day = new Date(timestampSec * 1000).toISOString().slice(0, 10);
    const fromName = typeof raw.from === "string" ? raw.from : null;
    const authorId =
      typeof raw.from_id === "string"
        ? raw.from_id
        : fromName !== null
          ? `name:${fromName}`
          : "unknown";
    records.push({
      id: raw.id,
      timestampSec,
      day,
      authorId,
      authorName: fromName,
      text: fixtureText(raw),
      replyToId: null,
      edited: false,
      editedSec: null,
      mediaType: null,
      voiceDurationSec: null,
      reactions: null,
      hasPhoto: false,
      forwardedFromId: null,
    });
  }
  return records;
}

function makeRecord(
  id: number,
  day: string,
  text: string,
  authorId: string,
  authorName: string | null = null,
): MessageRecord {
  return {
    id,
    timestampSec: Date.parse(`${day}T12:00:00Z`) / 1000,
    day,
    authorId,
    authorName,
    text,
    replyToId: null,
    edited: false,
    editedSec: null,
    mediaType: null,
    voiceDurationSec: null,
    reactions: null,
    hasPhoto: false,
    forwardedFromId: null,
  };
}

function emptyYear(): YearAggregates {
  return {
    msgCount: 0,
    activeDays: 0,
    byDay: {},
    hourHist: [],
    weekdayHist: [],
    participants: {},
    initiators: {},
    replyLatency: { median: null, p90: null, n: 0 },
    longestGapDays: 0,
    maxStreakDays: 0,
    topWords: [],
    topEmoji: [],
  };
}

function makePass1(chatName: string, records: MessageRecord[]): Pass1Result {
  const years: Aggregates["years"] = {};
  for (const record of records) {
    const year = record.day.slice(0, 4);
    let aggregate = years[year];
    if (aggregate === undefined) {
      aggregate = emptyYear();
      years[year] = aggregate;
    }
    aggregate.msgCount += 1;
  }
  return {
    meta: {
      chatId: null,
      chatName,
      chatType: "private_supergroup",
      chatKind: "group",
      tz: "UTC",
      meId: null,
      firstMessageDay: records[0]?.day ?? null,
      lastMessageDay: records.at(-1)?.day ?? null,
    },
    aggregates: {
      meta: {
        tz: "UTC",
        firstMessageDay: records[0]?.day ?? "",
        lastMessageDay: records.at(-1)?.day ?? "",
        chatKind: "group",
      },
      years,
    },
  };
}

const WORK_WORDS = new Set([
  "созвон",
  "задача",
  "дедлайн",
  "отчет",
  "проект",
  "документ",
  "клиент",
  "план",
  "встреча",
  "правка",
]);
const GAME_WORDS = new Set([
  "катка",
  "рейд",
  "босс",
  "сервер",
  "патч",
  "билд",
  "тиммейт",
  "лобби",
  "стрим",
  "клан",
]);
const STUDY_WORDS = new Set([
  "пара",
  "лаба",
  "зачет",
  "препод",
  "сессия",
  "конспект",
  "лекция",
  "семинар",
  "курсовая",
  "экзамен",
]);

describe("story chapters", () => {
  it("C1: finds May and September boundaries in the topics fixture (±2 weeks)", () => {
    const records = fixtureRecords(topicsFixture as RawFixture);
    const pass1 = makePass1("Синтетика: три темы", records);
    const result = findChapters(pass1, records);
    expect(result.isFallback).toBe(false);
    expect(result.chapters).toHaveLength(3);
    expect(result.boundaries).toHaveLength(2);

    const secondStart = result.chapters[1]?.period.from ?? "";
    const thirdStart = result.chapters[2]?.period.from ?? "";
    expect(
      Math.abs(daysBetween("2026-05-01", secondStart)),
    ).toBeLessThanOrEqual(14);
    expect(Math.abs(daysBetween("2026-09-01", thirdStart))).toBeLessThanOrEqual(
      14,
    );

    const [first, second, third] = result.chapters;
    expect(first?.period.from).toBe("2026-01-01");
    expect(third?.period.to).toBe("2026-12-31");
    expect(first?.period.to).toBe(addDays(secondStart, -1));
    expect(second?.period.to).toBe(addDays(thirdStart, -1));
    expect(
      (first?.msgCount ?? 0) + (second?.msgCount ?? 0) + (third?.msgCount ?? 0),
    ).toBe(records.length);
    expect(first?.record).toBeNull();
    expect(first?.spikeMemory).toBeNull();
    expect(first?.topParticipantId).not.toBeNull();

    for (const word of (first?.name ?? "").split(" ")) {
      expect(WORK_WORDS.has(word.toLowerCase())).toBe(true);
    }
    for (const word of (second?.name ?? "").split(" ")) {
      expect(GAME_WORDS.has(word.toLowerCase())).toBe(true);
    }
    for (const word of (third?.name ?? "").split(" ")) {
      expect(STUDY_WORDS.has(word.toLowerCase())).toBe(true);
    }
  });

  it("C2: an even chat falls back to equal parts with neutral names", () => {
    const records = fixtureRecords(groupFixture as RawFixture);
    const pass1 = makePass1("Синтетическая группа", records);
    const result = findChapters(pass1, records);
    expect(result.isFallback).toBe(true);
    expect(result.boundaries).toEqual([]);
    expect(result.chapters.map((chapter) => chapter.name)).toEqual([
      "Глава I",
      "Глава II",
      "Глава III",
    ]);
    const lengths = result.chapters.map(
      (chapter) => daysBetween(chapter.period.from, chapter.period.to) + 1,
    );
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
    expect(lengths.reduce((sum, value) => sum + value, 0)).toBe(365);
    expect(
      result.chapters.reduce((sum, chapter) => sum + chapter.msgCount, 0),
    ).toBe(records.length);
  });

  it("falls back when data spans less than 6 months", () => {
    const records: MessageRecord[] = [];
    let id = 1;
    for (let day = 0; day < 90; day += 1) {
      const date = addDays("2026-01-01", day);
      const text = day < 45 ? "созвон задача дедлайн" : "катка рейд босс";
      records.push(makeRecord(id, date, text, id % 2 === 0 ? "a" : "b"));
      id += 1;
    }
    const result = findChapters(makePass1("Короткий чат", records), records);
    expect(result.isFallback).toBe(true);
    expect(result.chapters.map((chapter) => chapter.name)).toEqual([
      "Глава I",
      "Глава II",
      "Глава III",
    ]);
  });

  it("excludes participant names from chapter titles", () => {
    const records: MessageRecord[] = [];
    let id = 1;
    for (let week = 0; week < 52; week += 1) {
      const day = addDays("2026-01-01", week * 7);
      const firstTopic = week < 17 ? "работа" : week < 34 ? "игра" : "учеба";
      for (let i = 0; i < 4; i += 1) {
        const author = i % 2 === 0 ? "user1" : "user2";
        const authorName = i % 2 === 0 ? "Аня" : "Борис";
        records.push(
          makeRecord(
            id,
            day,
            `аня ${firstTopic} ${firstTopic}`,
            author,
            authorName,
          ),
        );
        id += 1;
      }
    }
    const result = findChapters(makePass1("Чат с именем", records), records);
    expect(result.isFallback).toBe(false);
    for (const chapter of result.chapters) {
      expect(chapter.name.toLowerCase()).not.toContain("аня");
      expect(chapter.name.toLowerCase()).not.toContain("борис");
    }
    // Chapter titles are one capitalized word, so compare case-insensitively.
    expect(result.chapters[0]?.name.toLowerCase()).toContain("работа");
    expect(result.chapters[1]?.name.toLowerCase()).toContain("игра");
    expect(result.chapters[2]?.name.toLowerCase()).toContain("учеба");
  });

  it("chapter titles are a single word, not a joined stem salad", () => {
    const records: MessageRecord[] = [];
    let id = 1;
    for (let week = 0; week < 52; week += 1) {
      const day = addDays("2026-01-01", week * 7);
      const firstTopic = week < 17 ? "работа" : week < 34 ? "игра" : "учеба";
      for (let i = 0; i < 4; i += 1) {
        const author = i % 2 === 0 ? "user1" : "user2";
        const authorName = i % 2 === 0 ? "Аня" : "Борис";
        records.push(
          makeRecord(
            id,
            day,
            `аня ${firstTopic} ${firstTopic}`,
            author,
            authorName,
          ),
        );
        id += 1;
      }
    }
    const result = findChapters(makePass1("Чат с именем", records), records);
    expect(result.isFallback).toBe(false);
    for (const chapter of result.chapters) {
      expect(chapter.name.split(/\s+/)).toHaveLength(1);
    }
  });

  it("handles empty input without throwing", () => {
    const result = findChapters(makePass1("Пусто", []), []);
    expect(result.isFallback).toBe(true);
    expect(result.chapters).toHaveLength(3);
    expect(result.chapters.every((chapter) => chapter.msgCount === 0)).toBe(
      true,
    );
    expect(
      result.chapters.every((chapter) => chapter.topParticipantId === null),
    ).toBe(true);
  });
});
