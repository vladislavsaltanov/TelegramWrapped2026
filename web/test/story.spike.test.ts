import type { Aggregates, YearAggregates } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import spikeFixture from "../../fixtures/synthetic/spike/result.json" with {
  type: "json",
};
import { findSpikeDay } from "../src/categories/story/spikeDay.ts";
import { addDays } from "../src/categories/story/util.ts";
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
  hour = 12,
): MessageRecord {
  return {
    id,
    timestampSec: Date.parse(`${day}T00:00:00Z`) / 1000 + hour * 3600,
    day,
    authorId,
    authorName: authorId,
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

const COMMON_WORDS = new Set([
  "привет",
  "дела",
  "норм",
  "понял",
  "согласен",
  "сегодня",
  "завтра",
  "вечером",
  "кофе",
  "иду",
  "давай",
  "смешно",
  "ага",
  "точно",
  "хорошо",
  "обсудим",
]);

describe("story spike day", () => {
  it("finds 2026-03-14 in the spike fixture with participants and unusual words", () => {
    const records = fixtureRecords(spikeFixture as RawFixture);
    const result = findSpikeDay(
      makePass1("Синтетика: всплеск", records),
      records,
    );
    expect(result.day).toBe("2026-03-14");
    expect(result.msgCount).toBe(80);
    expect(result.isFallback).toBe(false);
    expect(result.ratio).toBeGreaterThanOrEqual(3);
    expect(result.participantIds).toHaveLength(4);
    expect(result.participantIds).toEqual(
      expect.arrayContaining(["user1001", "user1002", "user1003", "user1004"]),
    );
    expect(result.unusualWords).toHaveLength(3);
    for (const word of result.unusualWords) {
      expect(COMMON_WORDS.has(word.w)).toBe(false);
      expect(word.c).toBeGreaterThan(0);
    }
    expect(result.secondSpike).toBeNull();
  });

  it("C3: falls back to the loudest day in an even chat", () => {
    const records = fixtureRecords(groupFixture as RawFixture);
    const counts = new Map<string, number>();
    for (const record of records) {
      counts.set(record.day, (counts.get(record.day) ?? 0) + 1);
    }
    let loudestDay = "";
    let loudestCount = -1;
    for (const [day, count] of [...counts.entries()].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      if (count > loudestCount) {
        loudestCount = count;
        loudestDay = day;
      }
    }
    const result = findSpikeDay(
      makePass1("Синтетическая группа", records),
      records,
    );
    expect(result.isFallback).toBe(true);
    expect(result.day).toBe(loudestDay);
    expect(result.msgCount).toBe(loudestCount);
    expect(result.secondSpike).toBeNull();
  });

  it("requires >=50 messages and >=3x the neighbor median", () => {
    function buildChat(targetCount: number, baseline: number): MessageRecord[] {
      const records: MessageRecord[] = [];
      let id = 1;
      const start = "2026-05-01";
      for (let offset = 0; offset < 92; offset += 1) {
        const day = addDays(start, offset);
        const isTarget = day === "2026-06-15";
        const count = isTarget ? targetCount : baseline;
        for (let i = 0; i < count; i += 1) {
          records.push(
            makeRecord(
              id,
              day,
              i % 2 === 0 ? "кофе утро" : "работа проект",
              i % 2 === 0 ? "a" : "b",
            ),
          );
          id += 1;
        }
      }
      return records;
    }

    const belowMin = buildChat(49, 10);
    const belowMinResult = findSpikeDay(
      makePass1("Мало сообщений", belowMin),
      belowMin,
    );
    expect(belowMinResult.isFallback).toBe(true);
    expect(belowMinResult.day).toBe("2026-06-15");
    expect(belowMinResult.msgCount).toBe(49);

    const lowRatio = buildChat(50, 20);
    const lowRatioResult = findSpikeDay(
      makePass1("Слабый всплеск", lowRatio),
      lowRatio,
    );
    expect(lowRatioResult.isFallback).toBe(true);
    expect(lowRatioResult.day).toBe("2026-06-15");

    const qualifies = buildChat(60, 20);
    const qualifiesResult = findSpikeDay(
      makePass1("Всплеск", qualifies),
      qualifies,
    );
    expect(qualifiesResult.isFallback).toBe(false);
    expect(qualifiesResult.day).toBe("2026-06-15");
    expect(qualifiesResult.msgCount).toBe(60);
    expect(qualifiesResult.ratio).toBeGreaterThanOrEqual(3);
  });

  it("finds a second spike only >=30 days away from the first", () => {
    function buildChat(secondDay: string): MessageRecord[] {
      const records: MessageRecord[] = [];
      let id = 1;
      for (let offset = 0; offset < 92; offset += 1) {
        const day = addDays("2026-03-01", offset);
        let count = 5;
        if (day === "2026-03-20") count = 80;
        if (day === secondDay) count = 60;
        for (let i = 0; i < count; i += 1) {
          records.push(
            makeRecord(
              id,
              day,
              i % 2 === 0 ? "кофе утро" : "работа проект",
              i % 2 === 0 ? "a" : "b",
            ),
          );
          id += 1;
        }
      }
      return records;
    }

    const farRecords = buildChat("2026-04-29");
    const far = findSpikeDay(makePass1("Два всплеска", farRecords), farRecords);
    expect(far.day).toBe("2026-03-20");
    expect(far.secondSpike?.day).toBe("2026-04-29");

    const closeRecords = buildChat("2026-03-30");
    const close = findSpikeDay(
      makePass1("Близкие всплески", closeRecords),
      closeRecords,
    );
    expect(close.day).toBe("2026-03-20");
    expect(close.secondSpike).toBeNull();
  });

  it("handles empty input", () => {
    const result = findSpikeDay(makePass1("Пусто", []), []);
    expect(result.day).toBeNull();
    expect(result.msgCount).toBe(0);
    expect(result.isFallback).toBe(true);
    expect(result.unusualWords).toEqual([]);
    expect(result.secondSpike).toBeNull();
  });
});
