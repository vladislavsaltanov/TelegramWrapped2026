import type { Aggregates, YearAggregates } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import { buildThenNow } from "../src/categories/story/thenNow.ts";
import { findTypoOfYear } from "../src/categories/story/typoOfYear.ts";
import { findWordLifecycle } from "../src/categories/story/wordLifecycle.ts";
import type { MessageRecord, Pass1Result } from "../src/shared/pipeline.ts";

function makeRecord(
  id: number,
  day: string,
  text: string,
  authorId: string,
  authorName: string | null = null,
  hour = 12,
): MessageRecord {
  return {
    id,
    timestampSec: Date.parse(`${day}T00:00:00Z`) / 1000 + hour * 3600,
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

function makePass1(
  chatName: string,
  records: MessageRecord[],
  tz = "UTC",
): Pass1Result {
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
      tz,
      meId: null,
      firstMessageDay: records[0]?.day ?? null,
      lastMessageDay: records.at(-1)?.day ?? null,
    },
    aggregates: {
      meta: {
        tz,
        firstMessageDay: records[0]?.day ?? "",
        lastMessageDay: records.at(-1)?.day ?? "",
        chatKind: "group",
      },
      years,
    },
  };
}

describe("word lifecycle", () => {
  it("finds words born and died per §6.4", () => {
    const records: MessageRecord[] = [];
    let id = 1;
    const push = (
      day: string,
      text: string,
      authorId: string,
      count = 1,
    ): void => {
      for (let i = 0; i < count; i += 1) {
        records.push(makeRecord(id, day, text, authorId));
        id += 1;
      }
    };

    // Born: first used in April (after first 2 months), 15 uses by 2 authors.
    for (let i = 0; i < 15; i += 1) {
      push(
        `2026-04-${String(10 + i).padStart(2, "0")}`,
        "нейронка",
        i % 2 === 0 ? "a" : "b",
      );
    }
    // Used from January -> not born.
    for (let i = 0; i < 20; i += 1) {
      push(
        `2026-01-${String(10 + i).padStart(2, "0")}`,
        "раннее",
        i % 2 === 0 ? "a" : "b",
      );
    }
    // Only 14 uses -> not born.
    for (let i = 0; i < 14; i += 1) {
      push(
        `2026-05-${String(1 + i).padStart(2, "0")}`,
        "малое",
        i % 2 === 0 ? "a" : "b",
      );
    }
    // 15 uses by one author -> not born.
    for (let i = 0; i < 15; i += 1) {
      push(`2026-05-${String(1 + i).padStart(2, "0")}`, "соло", "a");
    }
    // Died: 15 uses in the first half, 0 in the last 3 months.
    for (let i = 0; i < 15; i += 1) {
      const month = 1 + (i % 6);
      push(
        `2026-${String(month).padStart(2, "0")}-10`,
        "умершее",
        i % 2 === 0 ? "a" : "b",
      );
    }
    // Alive: 15 uses in the first half + 2 in the last 3 months.
    for (let i = 0; i < 15; i += 1) {
      const month = 1 + (i % 6);
      push(
        `2026-${String(month).padStart(2, "0")}-11`,
        "живое",
        i % 2 === 0 ? "a" : "b",
      );
    }
    push("2026-11-05", "живое", "a", 2);
    // Only 14 in the first half -> not died.
    for (let i = 0; i < 14; i += 1) {
      const month = 1 + (i % 6);
      push(
        `2026-${String(month).padStart(2, "0")}-12`,
        "полумертв",
        i % 2 === 0 ? "a" : "b",
      );
    }

    const result = findWordLifecycle(makePass1("Слова", records), records);
    const bornWords = result.born.map((item) => item.w);
    const diedWords = result.died.map((item) => item.w);
    expect(bornWords).toEqual(["нейронка"]);
    expect(result.born[0]?.c).toBe(15);
    expect(bornWords).not.toContain("раннее");
    expect(bornWords).not.toContain("малое");
    expect(bornWords).not.toContain("соло");
    expect(diedWords).toContain("умершее");
    expect(diedWords).not.toContain("живое");
    expect(diedWords).not.toContain("полумертв");
  });

  it("returns empty lists for empty input", () => {
    const result = findWordLifecycle(makePass1("Пусто", []), []);
    expect(result).toEqual({ born: [], died: [] });
  });
});

describe("then/now windows", () => {
  function buildWindowChat(
    beforeCount: number,
    afterCount: number,
    tz = "UTC",
  ): MessageRecord[] {
    const records: MessageRecord[] = [];
    let id = 1;
    for (let i = 0; i < beforeCount; i += 1) {
      const first = i < Math.floor(beforeCount * 0.6);
      records.push(
        makeRecord(
          id,
          first ? "2026-01-15" : "2026-02-10",
          first ? "кофе утро 🔥🔥" : "кофе работа",
          first ? "a" : "b",
          first ? "Аня" : "Борис",
          first ? (tz === "UTC" ? 9 : 6) : 10,
        ),
      );
      id += 1;
    }
    const authors = ["a", "b", "c"];
    for (let i = 0; i < afterCount; i += 1) {
      const author = authors[i % authors.length] ?? "a";
      records.push(
        makeRecord(
          id,
          "2026-11-05",
          "итоги 😂",
          author,
          author,
          tz === "UTC" ? 22 : 19,
        ),
      );
      id += 1;
    }
    return records;
  }

  it("builds before/after snapshots with hour, length, emoji, words and people", () => {
    const records = buildWindowChat(100, 120);
    const result = buildThenNow(makePass1("Окна", records), records);
    expect(result).not.toBeNull();
    if (result === null) return;
    expect(result.before.peakHour).toBe(9);
    expect(result.before.activePeople).toBe(2);
    expect(result.before.medianLength).not.toBeNull();
    expect(result.before.topEmoji[0]).toEqual({ e: "🔥", c: 120 });
    expect(result.before.topWords[0]).toEqual({ w: "кофе", c: 100 });
    expect(result.after.peakHour).toBe(22);
    expect(result.after.activePeople).toBe(3);
    expect(result.after.topEmoji[0]).toEqual({ e: "😂", c: 120 });
    expect(result.after.topWords[0]).toEqual({ w: "итоги", c: 120 });
  });

  it("uses the local timezone for peak hour", () => {
    const records = buildWindowChat(100, 100, "Europe/Moscow");
    const result = buildThenNow(
      makePass1("Окна", records, "Europe/Moscow"),
      records,
    );
    expect(result?.before.peakHour).toBe(9);
    expect(result?.after.peakHour).toBe(22);
  });

  it("returns null when either window has fewer than 100 messages", () => {
    const records = buildWindowChat(99, 120);
    expect(buildThenNow(makePass1("Окна", records), records)).toBeNull();
    const other = buildWindowChat(100, 99);
    expect(buildThenNow(makePass1("Окна", other), other)).toBeNull();
  });
});

describe("typo of the year", () => {
  function buildTypoChat(
    correct: string,
    correctCount: number,
    typo: string,
    typoCount: number,
    typoAuthors = 2,
  ): MessageRecord[] {
    const records: MessageRecord[] = [];
    let id = 1;
    for (let i = 0; i < correctCount; i += 1) {
      records.push(
        makeRecord(id, "2026-03-01", correct, i % 2 === 0 ? "a" : "b"),
      );
      id += 1;
    }
    for (let i = 0; i < typoCount; i += 1) {
      const author = i % typoAuthors === 0 ? "a" : "b";
      records.push(makeRecord(id, "2026-04-01", typo, author));
      id += 1;
    }
    return records;
  }

  it("finds a repeated distortion of a frequent word", () => {
    const records = buildTypoChat("привет", 12, "превет", 6);
    const result = findTypoOfYear(makePass1("Опечатки", records), records);
    expect(result).not.toBeNull();
    expect(result?.typo).toBe("превет");
    expect(result?.correct).toBe("привет");
    expect(result?.repeatCount).toBe(6);
    expect(result?.correctCount).toBe(12);
    expect(result?.authors).toBe(2);
  });

  it("keeps display forms as written", () => {
    const records = buildTypoChat("Привет", 12, "превет", 6);
    const result = findTypoOfYear(makePass1("Опечатки", records), records);
    expect(result?.typo).toBe("превет");
    expect(result?.correct).toBe("Привет");
  });

  it("applies repeat, author, length and distance thresholds", () => {
    const lowRepeat = buildTypoChat("привет", 12, "превет", 4);
    expect(
      findTypoOfYear(makePass1("Опечатки", lowRepeat), lowRepeat),
    ).toBeNull();

    const oneAuthor = buildTypoChat("привет", 12, "превет", 6, 1);
    expect(
      findTypoOfYear(makePass1("Опечатки", oneAuthor), oneAuthor),
    ).toBeNull();

    const rareCorrect = buildTypoChat("привет", 9, "превет", 6);
    expect(
      findTypoOfYear(makePass1("Опечатки", rareCorrect), rareCorrect),
    ).toBeNull();

    const shortCorrect = buildTypoChat("слово", 12, "славо", 6);
    expect(
      findTypoOfYear(makePass1("Опечатки", shortCorrect), shortCorrect),
    ).toBeNull();

    const farTypo = buildTypoChat("привет", 12, "прывит", 6);
    expect(findTypoOfYear(makePass1("Опечатки", farTypo), farTypo)).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(findTypoOfYear(makePass1("Пусто", []), [])).toBeNull();
  });
});
