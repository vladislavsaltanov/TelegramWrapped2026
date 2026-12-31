import { describe, expect, it } from "vitest";
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import textArrayFixture from "../../fixtures/synthetic/textArray/result.json" with {
  type: "json",
};
import twoYearsFixture from "../../fixtures/synthetic/twoYears/result.json" with {
  type: "json",
};
import { parseTelegramChunks } from "../src/parser/parseTelegram.ts";
import {
  buildAggregates,
  LocalTimeBucketer,
  MessageAggregator,
} from "../src/stats/index.ts";
import { weightedWordScore } from "../src/text/wordWeight.ts";

interface SyntheticOptions {
  id?: number | string;
  author?: string;
  text?: unknown;
  textEntities?: unknown;
  replyTo?: number | string;
  type?: string;
  extra?: Record<string, unknown>;
}

let syntheticId = 1;

function ts(
  year: number,
  month: number,
  day: number,
  hour = 0,
  min = 0,
  sec = 0,
): number {
  return Date.UTC(year, month - 1, day, hour, min, sec) / 1000;
}

function syntheticMessage(
  seconds: number,
  options: SyntheticOptions = {},
): Record<string, unknown> {
  const author = options.author ?? "user1001";
  const message: Record<string, unknown> = {
    id: options.id ?? syntheticId++,
    type: options.type ?? "message",
    date: "2026-01-01T00:00:00",
    date_unixtime: String(seconds),
    from: author,
    from_id: author,
    text: options.text ?? "",
  };
  if (options.textEntities !== undefined) {
    message.text_entities = options.textEntities;
  }
  if (options.replyTo !== undefined) {
    message.reply_to_message_id = options.replyTo;
  }
  if (options.extra) Object.assign(message, options.extra);
  return message;
}

function rawMessages(fixture: {
  messages: unknown;
}): Array<Record<string, unknown>> {
  return fixture.messages as Array<Record<string, unknown>>;
}

describe("yearly aggregates", () => {
  it("builds group fixture aggregates and keeps yearly sums consistent", async () => {
    const summary = await parseTelegramChunks([JSON.stringify(groupFixture)], {
      tz: "UTC",
    });
    const aggregates = summary.aggregates;
    const messages = rawMessages(groupFixture).filter(
      (message) => message.type === "message",
    );
    expect(aggregates.meta).toEqual({
      tz: "UTC",
      firstMessageDay: summary.firstMessageDay,
      lastMessageDay: summary.lastMessageDay,
      chatKind: "group",
    });
    expect(Object.keys(aggregates.years)).toEqual(["2026"]);
    const year = aggregates.years["2026"];
    if (!year) throw new Error("2026 aggregate missing");
    expect(year.msgCount).toBe(messages.length);
    expect(year.activeDays).toBe(summary.activeDays);
    expect(year.hourHist).toHaveLength(24);
    expect(year.weekdayHist).toHaveLength(7);
    expect(year.hourHist.reduce((sum, value) => sum + value, 0)).toBe(
      year.msgCount,
    );
    expect(year.weekdayHist.reduce((sum, value) => sum + value, 0)).toBe(
      year.msgCount,
    );
    expect(
      Object.values(year.byDay).reduce((sum, value) => sum + value, 0),
    ).toBe(year.msgCount);
    expect(
      Object.keys(year.byDay).every((key) => /^\d{2}-\d{2}$/.test(key)),
    ).toBe(true);
    for (const participant of summary.participants) {
      expect(year.participants[participant.id]?.msgCount).toBe(
        participant.msgCount,
      );
    }
    expect(year.replyLatency.n).toBeGreaterThan(0);
    expect(year.replyLatency.median).toBeGreaterThanOrEqual(0);
    expect(year.replyLatency.p90).toBeGreaterThanOrEqual(
      year.replyLatency.median ?? 0,
    );
    expect(year.longestGapDays).toBeGreaterThan(0);
    expect(year.maxStreakDays).toBeGreaterThan(0);
    expect(year.maxStreakDays).toBeLessThanOrEqual(year.activeDays);
    expect(year.topWords.length).toBeGreaterThan(0);
    expect(year.topWords.length).toBeLessThanOrEqual(50);
    for (const word of year.topWords) {
      expect(word.c).toBeGreaterThanOrEqual(5);
      expect(word.w).not.toMatch(/^\p{N}+$/u);
      expect([...word.w].length).toBeGreaterThanOrEqual(3);
    }
    for (let i = 1; i < year.topWords.length; i += 1) {
      const previous = year.topWords[i - 1];
      const current = year.topWords[i];
      if (previous && current) {
        expect(
          weightedWordScore(previous.w, previous.c),
        ).toBeGreaterThanOrEqual(weightedWordScore(current.w, current.c));
      }
    }
    expect(year.topEmoji.length).toBeGreaterThan(0);
    for (let i = 1; i < year.topEmoji.length; i += 1) {
      const previous = year.topEmoji[i - 1];
      const current = year.topEmoji[i];
      if (previous && current)
        expect(previous.c).toBeGreaterThanOrEqual(current.c);
    }
  });

  it("builds the same aggregates from streamed messages as the parser for DM", async () => {
    const summary = await parseTelegramChunks([JSON.stringify(dmFixture)], {
      tz: "UTC",
    });
    const expected = buildAggregates(rawMessages(dmFixture), {
      tz: "UTC",
      chatKind: "dm",
    });
    expect(summary.aggregates).toEqual(expected);
    expect(summary.aggregates.meta.chatKind).toBe("dm");
    const year = summary.aggregates.years["2026"];
    if (!year) throw new Error("2026 aggregate missing");
    expect(year.msgCount).toBe(300);
    expect(Object.keys(year.participants)).toHaveLength(2);
    expect(year.replyLatency.n).toBeGreaterThan(0);
  });

  it("splits twoYears fixture into separate yearly aggregates", async () => {
    const summary = await parseTelegramChunks(
      [JSON.stringify(twoYearsFixture)],
      { tz: "UTC" },
    );
    const aggregates = summary.aggregates;
    expect(aggregates.meta.firstMessageDay).toBe("2025-01-01");
    expect(aggregates.meta.lastMessageDay).toBe("2026-12-31");
    expect(Object.keys(aggregates.years)).toEqual(["2025", "2026"]);
    for (const key of ["2025", "2026"]) {
      const year = aggregates.years[key];
      if (!year) throw new Error(`${key} aggregate missing`);
      expect(year.msgCount).toBe(350);
      expect(Object.keys(year.participants)).toHaveLength(4);
      expect(year.replyLatency).toEqual({ median: null, p90: null, n: 0 });
      expect(year.hourHist.reduce((sum, value) => sum + value, 0)).toBe(350);
      expect(year.byDay).toBeDefined();
    }
  });

  it("buckets hours and days across the Europe/Berlin DST change", () => {
    const aggregator = new MessageAggregator("Europe/Berlin");
    const timestamps = [
      ts(2026, 3, 28, 23, 30), // 2026-03-29 00:30 CET
      ts(2026, 3, 29, 0, 59, 59), // 01:59:59 CET
      ts(2026, 3, 29, 1, 0, 0), // 03:00:00 CEST
      ts(2026, 3, 29, 1, 30, 0), // 03:30:00 CEST
    ];
    for (const seconds of timestamps)
      aggregator.addMessage(syntheticMessage(seconds));
    const aggregates = aggregator.finish("group");
    const year = aggregates.years["2026"];
    if (!year) throw new Error("2026 aggregate missing");
    expect(year.msgCount).toBe(4);
    expect(year.byDay["03-29"]).toBe(4);
    expect(year.hourHist[0]).toBe(1);
    expect(year.hourHist[1]).toBe(1);
    expect(year.hourHist[2]).toBe(0);
    expect(year.hourHist[3]).toBe(2);
    expect(year.weekdayHist[0]).toBe(4); // 2026-03-29 is Sunday

    const bucketer = new LocalTimeBucketer("Europe/Berlin");
    expect(bucketer.get(timestamps[1] ?? 0).hour).toBe(1);
    expect(bucketer.get(timestamps[2] ?? 0).hour).toBe(3);
    expect(bucketer.get(timestamps[0] ?? 0).dayKey).toBe("2026-03-29");
  });

  it("keeps the 15-minute cache correct on a 45-minute offset boundary", () => {
    const before = ts(2025, 12, 31, 18, 14, 59); // 2025-12-31 23:59:59 +05:45
    const after = ts(2025, 12, 31, 18, 15, 0); // 2026-01-01 00:00:00 +05:45
    const early = before - 1000; // same 15-minute bucket as before
    const bucketer = new LocalTimeBucketer("Asia/Kathmandu");
    expect(bucketer.get(early)).toMatchObject({
      year: 2025,
      dayKey: "2025-12-31",
      monthDay: "12-31",
      hour: 23,
    });
    expect(bucketer.get(before)).toMatchObject({
      year: 2025,
      dayKey: "2025-12-31",
      monthDay: "12-31",
      hour: 23,
    });
    expect(bucketer.get(after)).toMatchObject({
      year: 2026,
      dayKey: "2026-01-01",
      monthDay: "01-01",
      hour: 0,
      weekday: 4,
    });

    const aggregates = buildAggregates(
      [syntheticMessage(before), syntheticMessage(after)],
      { tz: "Asia/Kathmandu", chatKind: "dm" },
    );
    expect(aggregates.meta).toEqual({
      tz: "Asia/Kathmandu",
      firstMessageDay: "2025-12-31",
      lastMessageDay: "2026-01-01",
      chatKind: "dm",
    });
    expect(aggregates.years["2025"]?.byDay["12-31"]).toBe(1);
    expect(aggregates.years["2025"]?.hourHist[23]).toBe(1);
    expect(aggregates.years["2026"]?.byDay["01-01"]).toBe(1);
    expect(aggregates.years["2026"]?.hourHist[0]).toBe(1);
  });

  it("counts session initiators after gaps strictly greater than 3 hours", () => {
    const base = ts(2026, 1, 1, 10, 0);
    const messages = [
      syntheticMessage(base, { author: "userA" }),
      syntheticMessage(base + 30 * 60, { author: "userB" }),
      syntheticMessage(base + 4 * 3600, { author: "userB" }),
      syntheticMessage(base + 7 * 3600, { author: "userA" }), // exactly 3h
      syntheticMessage(base + 10 * 3600 + 1, { author: "userA" }), // >3h
    ];
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "dm",
    });
    expect(aggregates.years["2026"]?.initiators).toEqual({
      userA: 2,
      userB: 1,
    });
  });

  it("keeps a session alive across a year boundary", () => {
    const messages = [
      syntheticMessage(ts(2025, 12, 31, 23, 0), { author: "userA" }),
      syntheticMessage(ts(2026, 1, 1, 0, 30), { author: "userB" }),
      syntheticMessage(ts(2026, 1, 1, 4, 0), { author: "userA" }),
    ];
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "dm",
    });
    expect(aggregates.years["2025"]?.initiators).toEqual({ userA: 1 });
    expect(aggregates.years["2026"]?.initiators).toEqual({ userA: 1 });
  });

  it("finds the longest gap and longest consecutive-day streak", () => {
    const base = ts(2026, 1, 1);
    const messages = [
      syntheticMessage(base, { author: "userA" }),
      syntheticMessage(base + 2.5 * 86_400, { author: "userB" }),
      syntheticMessage(base + 2.5 * 86_400 + 3600, { author: "userA" }),
      syntheticMessage(base + 2.5 * 86_400 + 3600 + 7 * 86_400, {
        author: "userA",
      }),
    ];
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "dm",
    });
    const year = aggregates.years["2026"];
    if (!year) throw new Error("2026 aggregate missing");
    expect(year.longestGapDays).toBeCloseTo(7, 10);
    expect(year.activeDays).toBe(3);
    expect(year.maxStreakDays).toBe(1);

    const streakMessages = [1, 2, 3, 5, 6].map((day) =>
      syntheticMessage(ts(2026, 1, day, 12, 0), { author: "userA" }),
    );
    const streak = buildAggregates(streakMessages, {
      tz: "UTC",
      chatKind: "solo",
    }).years["2026"];
    expect(streak?.activeDays).toBe(5);
    expect(streak?.maxStreakDays).toBe(3);
  });

  it("computes reply latency median/p90 with cap, missing target and self-reply filters", () => {
    const base = ts(2026, 1, 1);
    const messages = [
      syntheticMessage(base, { id: 1, author: "userA" }),
      syntheticMessage(base + 10, { id: 2, author: "userB", replyTo: 1 }),
      syntheticMessage(base + 40, { id: 3, author: "userA", replyTo: 2 }),
      syntheticMessage(base + 90, { id: 4, author: "userB", replyTo: 3 }),
      syntheticMessage(base + 100, { id: 5, author: "userA", replyTo: 1 }),
      syntheticMessage(base + 110, { id: 6, author: "userB", replyTo: 999 }),
      syntheticMessage(base + 90 + 86_400, {
        id: 7,
        author: "userA",
        replyTo: 4,
      }),
      syntheticMessage(base + 86_491, {
        id: 8,
        author: "userA",
        replyTo: 2,
      }),
    ];
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "dm",
    });
    expect(aggregates.years["2026"]?.replyLatency).toEqual({
      median: 40,
      p90: 86_400,
      n: 4,
    });
  });

  it("counts top words with normalization, entity filtering and K limits", () => {
    const messages: Array<Record<string, unknown>> = [];
    for (let i = 0; i < 5; i += 1) {
      const text: unknown[] = [
        { type: "bold", text: "Привет" },
        { type: "plain", text: " кофе часто 2026 да" },
        { type: "link", text: " https://example.com/секрет" },
      ];
      if (i < 4) text.push({ type: "plain", text: " ёлка" });
      messages.push(syntheticMessage(ts(2026, 1, i + 1, 12), { text }));
    }
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "group",
    });
    expect(aggregates.years["2026"]?.topWords).toEqual([
      { w: "привет", c: 5 },
      { w: "часто", c: 5 },
      { w: "кофе", c: 5 },
    ]);

    const manyWords: Array<Record<string, unknown>> = [];
    const letters = "абвгдежзийклмнопрстуфхцчшщъыьэюя";
    const vocabulary = Array.from(
      { length: 60 },
      (_, i) =>
        `слово${letters[i % letters.length] ?? ""}${letters[Math.floor(i / letters.length) % letters.length] ?? ""}`,
    );
    for (let i = 0; i < 5; i += 1) {
      manyWords.push(
        syntheticMessage(ts(2026, 2, i + 1, 12), {
          text: vocabulary.join(" "),
        }),
      );
    }
    const capped = buildAggregates(manyWords, {
      tz: "UTC",
      chatKind: "group",
    });
    expect(capped.years["2026"]?.topWords).toHaveLength(50);
  });

  it("counts grapheme emoji via Extended_Pictographic and reads text arrays", () => {
    const texts = ["🔥 👨‍👩‍👧‍👦 👍🏽 ❤️", "🔥 😂", "🔥 😂", "🔥 😂", "🔥 😂"];
    const messages = texts.map((text, index) =>
      syntheticMessage(ts(2026, 1, index + 1, 12), {
        text: [
          "Всем привет ",
          { type: "italic", text },
          { type: "unknown_field", nested: { a: 1 } },
        ],
        extra: { future_field: { nested: [1, "x"] } },
      }),
    );
    messages.push(
      syntheticMessage(ts(2026, 1, 6, 12), {
        type: "service",
        author: "userA",
        text: "привет привет 🔥",
      }),
    );
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "group",
    });
    const year = aggregates.years["2026"];
    if (!year) throw new Error("2026 aggregate missing");
    expect(year.msgCount).toBe(5);
    expect(year.topWords).toEqual([
      { w: "привет", c: 5 },
      { w: "всем", c: 5 },
    ]);
    expect(year.topEmoji.slice(0, 2)).toEqual([
      { e: "🔥", c: 5 },
      { e: "😂", c: 4 },
    ]);
    const counts = Object.fromEntries(year.topEmoji.map(({ e, c }) => [e, c]));
    expect(counts["👨‍👩‍👧‍👦"]).toBe(1);
    expect(counts["👍🏽"]).toBe(1);
    expect(counts["❤️"]).toBe(1);
  });

  it("parses fixture text arrays and ignores unknown fields", async () => {
    const summary = await parseTelegramChunks(
      [JSON.stringify(textArrayFixture)],
      { tz: "UTC" },
    );
    expect(summary.msgCount).toBe(120);
    expect(summary.aggregates.years["2026"]?.msgCount).toBe(120);
    expect(summary.aggregates.years["2026"]?.topWords.length).toBeGreaterThan(
      0,
    );
    expect(summary.aggregates.years["2026"]?.topEmoji.length).toBeGreaterThan(
      0,
    );
  });
});
