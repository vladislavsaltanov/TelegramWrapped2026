import type {
  Aggregates,
  ChatKind,
  YearAggregates,
  YoyData,
} from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import twoYearsFixture from "../../fixtures/synthetic/twoYears/result.json" with {
  type: "json",
};
import { buildDeck } from "../src/deck/buildDeck.ts";
import { buildComparison } from "../src/deck/yoy.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import { buildLinkPayload } from "../src/share/buildPayload.ts";
import { buildAggregates } from "../src/stats/aggregates.ts";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

const ALL_DAYS: string[] = Array.from({ length: 365 }, (_, index) => {
  const date = new Date(Date.UTC(2001, 0, 1 + index));
  return `${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
});

function rangeDays(start = "01-01", end = "12-31"): string[] {
  return ALL_DAYS.filter((day) => day >= start && day <= end);
}

function spreadDays(days: readonly string[], count: number): string[] {
  const selected: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const day = days[Math.floor((index * days.length) / count)];
    if (day === undefined) continue;
    selected.push(day);
  }
  return selected;
}

interface ByDayOptions {
  start?: string;
  end?: string;
  msgCount: number;
  activeDays?: number;
  extra?: Record<string, number>;
}

function buildByDay(options: ByDayOptions): Record<string, number> {
  const result: Record<string, number> = {};
  const days = rangeDays(options.start, options.end);
  if (options.msgCount > 0) {
    const requested = options.activeDays ?? days.length;
    const active = Math.min(
      days.length,
      Math.max(1, Math.min(requested, options.msgCount)),
    );
    const selected = spreadDays(days, active);
    const base = Math.floor(options.msgCount / active);
    const remainder = options.msgCount % active;
    selected.forEach((monthDay, index) => {
      const count = base + (index < remainder ? 1 : 0);
      if (count > 0) {
        result[monthDay] = (result[monthDay] ?? 0) + count;
      }
    });
  }
  for (const [monthDay, count] of Object.entries(options.extra ?? {})) {
    if (count > 0) result[monthDay] = (result[monthDay] ?? 0) + count;
  }
  return result;
}

function makeYear(
  byDay: Record<string, number>,
  overrides: Partial<YearAggregates> = {},
): YearAggregates {
  let msgCount = 0;
  let activeDays = 0;
  for (const value of Object.values(byDay)) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      msgCount += value;
      activeDays += 1;
    }
  }
  const hourHist = new Array<number>(24).fill(0);
  if (msgCount > 0) hourHist[12] = msgCount;
  return {
    msgCount,
    activeDays,
    byDay: { ...byDay },
    hourHist,
    weekdayHist: new Array<number>(7).fill(0),
    participants: msgCount > 0 ? { p1: { msgCount } } : {},
    initiators:
      msgCount > 0 ? { p1: Math.max(1, Math.round(msgCount / 20)) } : {},
    replyLatency: { median: null, p90: null, n: 0 },
    longestGapDays: 2.5,
    maxStreakDays: 5,
    topWords: [],
    topEmoji: [],
    ...overrides,
  };
}

interface AggregatesOptions {
  current: YearAggregates;
  previous?: YearAggregates | null;
  year?: number;
  firstMessageDay?: string;
  lastMessageDay?: string;
  chatKind?: ChatKind;
}

function makeAggregates(options: AggregatesOptions): Aggregates {
  const year = options.year ?? 2026;
  const years: Record<string, YearAggregates> = {};
  if (options.previous !== undefined && options.previous !== null) {
    years[String(year - 1)] = options.previous;
  }
  years[String(year)] = options.current;
  return {
    meta: {
      tz: "UTC",
      firstMessageDay: options.firstMessageDay ?? `${year - 1}-01-01`,
      lastMessageDay: options.lastMessageDay ?? `${year}-12-31`,
      chatKind: options.chatKind ?? "group",
    },
    years,
  };
}

function fullYear(
  msgCount: number,
  activeDays: number,
  overrides: Partial<YearAggregates> = {},
): YearAggregates {
  return makeYear(buildByDay({ msgCount, activeDays }), overrides);
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) collectStrings(child, out);
  }
  return out;
}

function findRow(
  yoy: YoyData,
  cardCode: string,
  label: string,
): { current: string; previous: string; delta: string } {
  const card = yoy.cards.find((item) => item.code === cardCode);
  const row = card?.rows.find((item) => item.label === label);
  if (!row) throw new Error(`missing row ${cardCode}/${label}`);
  return row;
}

const FORBIDDEN_ROOTS = [
  "остыл",
  "холодн",
  "деград",
  "отдал",
  "стали писать больше",
  "лучше",
  "хуже",
] as const;

describe("YoY comparison (YOY_COMPARISON_SPEC)", () => {
  it("T1: full 2025 and 2026 compare whole years without an as-of label", () => {
    const yoy = buildComparison(
      makeAggregates({
        previous: fullYear(400, 200),
        current: fullYear(600, 300),
        firstMessageDay: "2025-01-01",
        lastMessageDay: "2026-12-31",
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    expect(yoy.windowLabel).not.toContain("по состоянию на");
    expect(yoy.windowLabel).toContain("2025");
    expect(yoy.windowLabel).toContain("2026");
    expect(yoy.footnote).toBe("зависит от сохранившейся истории");
    expect(yoy.cards.length).toBeGreaterThan(0);
    expect(yoy.cards.length).toBeLessThanOrEqual(3);
    expect(findRow(yoy, "volume", "Сообщений")).toEqual({
      label: "Сообщений",
      current: "600",
      previous: "400",
      delta: "+50%",
    });
  });

  it("T2: incomplete 2026 compares 01-01..12-21 in both years", () => {
    const previous = makeYear(
      buildByDay({
        start: "01-01",
        end: "12-21",
        msgCount: 400,
        activeDays: 200,
        extra: { "12-22": 50, "12-25": 20, "12-31": 30 },
      }),
    );
    const current = makeYear(
      buildByDay({
        start: "01-01",
        end: "12-21",
        msgCount: 450,
        activeDays: 150,
      }),
    );
    const yoy = buildComparison(
      makeAggregates({
        previous,
        current,
        firstMessageDay: "2025-01-01",
        lastMessageDay: "2026-12-21",
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    expect(yoy.windowLabel).toBe("по состоянию на 21 декабря");
    const messages = findRow(yoy, "volume", "Сообщений");
    expect(messages.current).toBe("450");
    expect(messages.previous).toBe("400");
    const active = findRow(yoy, "volume", "Активных дней");
    expect(active.current).toBe("150");
    expect(active.previous).toBe("200");
  });

  it("T3: hides comparison when created in 2026 or previous year is missing", () => {
    const current = fullYear(600, 300);
    const created = buildComparison(
      makeAggregates({
        previous: fullYear(400, 200),
        current,
        firstMessageDay: "2026-01-05",
        lastMessageDay: "2026-12-31",
      }),
      { year: 2026 },
    );
    expect(created).toBeNull();

    const missingPrevious = buildComparison(
      makeAggregates({
        previous: null,
        current,
        firstMessageDay: "2025-01-01",
        lastMessageDay: "2026-12-31",
      }),
      { year: 2026 },
    );
    expect(missingPrevious).toBeNull();
  });

  it("T4: started 12.03.2025 uses window from 12 March and hides short windows", () => {
    const previous = makeYear(
      buildByDay({
        start: "03-12",
        end: "12-21",
        msgCount: 400,
        activeDays: 200,
        extra: { "12-22": 50 },
      }),
    );
    const current = makeYear(
      buildByDay({
        start: "03-12",
        end: "12-21",
        msgCount: 500,
        activeDays: 150,
        extra: { "01-10": 80 },
      }),
    );
    const yoy = buildComparison(
      makeAggregates({
        previous,
        current,
        firstMessageDay: "2025-03-12",
        lastMessageDay: "2026-12-21",
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    expect(yoy.windowLabel).toContain("с 12 марта");
    expect(yoy.windowLabel).toContain("по состоянию на 21 декабря");
    const messages = findRow(yoy, "volume", "Сообщений");
    expect(messages.current).toBe("500");
    expect(messages.previous).toBe("400");

    const shortWindow = buildComparison(
      makeAggregates({
        previous: makeYear(
          buildByDay({ start: "11-15", msgCount: 400, activeDays: 150 }),
        ),
        current: makeYear(
          buildByDay({ start: "11-15", msgCount: 500, activeDays: 150 }),
        ),
        firstMessageDay: "2025-11-15",
        lastMessageDay: "2026-12-21",
      }),
      { year: 2026 },
    );
    expect(shortWindow).toBeNull();
  });

  it("T5: sparse previous history triggers R3 anomaly note with neutral wording", () => {
    const previous = makeYear(
      buildByDay({
        start: "09-01",
        end: "12-21",
        msgCount: 320,
        activeDays: 100,
      }),
    );
    const current = makeYear(
      buildByDay({
        start: "09-01",
        end: "12-21",
        msgCount: 360,
        activeDays: 30,
      }),
    );
    const yoy = buildComparison(
      makeAggregates({
        previous,
        current,
        firstMessageDay: "2025-09-01",
        lastMessageDay: "2026-12-21",
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    expect(yoy.anomalyNote).toBe(
      "в прошлом году история могла быть сохранена не полностью",
    );
    expect(yoy.footnote).toContain("зависит от сохранившейся истории");
    const json = JSON.stringify(yoy);
    expect(json).not.toContain("стали писать больше");
    for (const root of FORBIDDEN_ROOTS) {
      expect(json.toLowerCase()).not.toContain(root);
    }
  });

  it("T6: zero previous year yields «новое» and no percent, NaN or Infinity", () => {
    const previous = makeYear({});
    const current = makeYear(
      buildByDay({
        start: "01-01",
        end: "12-21",
        msgCount: 600,
        activeDays: 250,
      }),
    );
    const yoy = buildComparison(
      makeAggregates({
        previous,
        current,
        firstMessageDay: "2025-01-01",
        lastMessageDay: "2026-12-21",
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const messages = findRow(yoy, "volume", "Сообщений");
    expect(messages).toEqual({
      label: "Сообщений",
      current: "600",
      previous: "0",
      delta: "новое",
    });
    expect(findRow(yoy, "volume", "Активных дней").delta).toBe("новое");
    const json = JSON.stringify(yoy);
    expect(json).not.toContain("%");
    expect(json).not.toContain("NaN");
    expect(json).not.toContain("Infinity");
  });

  it("T7: hides when either window has too few messages or active days", () => {
    const cases: AggregatesOptions[] = [
      {
        previous: fullYear(thresholds.yoy.minMsgsWindow - 1, 200),
        current: fullYear(600, 300),
      },
      {
        previous: fullYear(400, 200),
        current: fullYear(thresholds.yoy.minMsgsWindow - 1, 200),
      },
      {
        previous: fullYear(400, thresholds.yoy.minActiveDays - 1),
        current: fullYear(600, 300),
      },
      {
        previous: fullYear(400, 200),
        current: fullYear(600, thresholds.yoy.minActiveDays - 1),
      },
    ];
    for (const input of cases) {
      expect(buildComparison(makeAggregates(input), { year: 2026 })).toBeNull();
    }
  });

  it("T8: DST crossing keeps hourly activity identical to Intl reference", () => {
    const tz = "Europe/Berlin";
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      hourCycle: "h23",
    });
    function intlHour(seconds: number): number {
      const part = formatter
        .formatToParts(new Date(seconds * 1000))
        .find((item) => item.type === "hour");
      return Number(part?.value ?? "-1");
    }

    const messages: Array<Record<string, unknown>> = [];
    const secondsByYear: Record<string, number[]> = { "2025": [], "2026": [] };
    let id = 1;
    for (const year of [2025, 2026]) {
      for (let index = 0; index < 400; index += 1) {
        const dayOffset = Math.floor((index * 364) / 399);
        const seconds =
          Date.UTC(year, 0, 1, 9, 30, 0) / 1000 + dayOffset * 86_400;
        secondsByYear[String(year)]?.push(seconds);
        messages.push({
          id: id++,
          type: "message",
          date: new Date(seconds * 1000).toISOString().slice(0, 19),
          date_unixtime: String(seconds),
          from: "Аня",
          from_id: "user1",
          text: "привет",
          text_entities: [{ type: "plain", text: "привет" }],
        });
      }
    }
    const aggregates = buildAggregates(messages, { tz, chatKind: "group" });
    const expectedHist: Record<string, number[]> = {
      "2025": new Array<number>(24).fill(0),
      "2026": new Array<number>(24).fill(0),
    };
    for (const year of ["2025", "2026"]) {
      for (const seconds of secondsByYear[year] ?? []) {
        const hour = intlHour(seconds);
        const hist = expectedHist[year];
        if (hist && hour >= 0 && hour < 24) hist[hour] = (hist[hour] ?? 0) + 1;
      }
    }
    expect(aggregates.years["2025"]?.hourHist).toEqual(expectedHist["2025"]);
    expect(aggregates.years["2026"]?.hourHist).toEqual(expectedHist["2026"]);
    const observedHours = new Set(
      (expectedHist["2026"] ?? [])
        .map((count, hour) => (count > 0 ? hour : -1))
        .filter((hour) => hour >= 0),
    );
    expect(observedHours.size).toBeGreaterThanOrEqual(2);

    function peakOf(hist: readonly number[]): number {
      let bestHour = 0;
      let bestCount = -1;
      hist.forEach((count, hour) => {
        if (count > bestCount) {
          bestCount = count;
          bestHour = hour;
        }
      });
      return bestHour;
    }
    const peak2025 = `${pad2(peakOf(expectedHist["2025"] ?? []))}:00`;
    const peak2026 = `${pad2(peakOf(expectedHist["2026"] ?? []))}:00`;

    const yoy = buildComparison(aggregates, { year: 2026 });
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const peak = findRow(yoy, "chronotype", "Час пика");
    expect(peak.current).toBe(peak2026);
    expect(peak.previous).toBe(peak2025);
    expect(peak.delta).toBe("примерно так же");
  });

  it("T9: composition compares only persistent participants and adds note", () => {
    const previous = fullYear(800, 200, {
      participants: {
        p1: { msgCount: 80 },
        p2: { msgCount: 80 },
        p3: { msgCount: 80 },
        p4: { msgCount: 80 },
        p5: { msgCount: 80 },
        l1: { msgCount: 100 },
        l2: { msgCount: 100 },
        l3: { msgCount: 100 },
        l4: { msgCount: 100 },
      },
      initiators: {
        p1: 10,
        p2: 8,
        p3: 6,
        p4: 4,
        p5: 2,
        l1: 50,
        l2: 50,
        l3: 50,
        l4: 50,
      },
    });
    const current = fullYear(700, 200, {
      participants: {
        p1: { msgCount: 80 },
        p2: { msgCount: 80 },
        p3: { msgCount: 80 },
        p4: { msgCount: 80 },
        p5: { msgCount: 80 },
        j1: { msgCount: 100 },
        j2: { msgCount: 100 },
        j3: { msgCount: 100 },
      },
      initiators: {
        p1: 12,
        p2: 9,
        p3: 5,
        p4: 7,
        p5: 1,
        j1: 99,
        j2: 99,
        j3: 99,
      },
    });
    const yoy = buildComparison(
      makeAggregates({
        previous,
        current,
        firstMessageDay: "2025-01-01",
        lastMessageDay: "2026-12-31",
      }),
      {
        year: 2026,
        names: ["Аня", "Борис", "Вера", "Гоша", "Дима", "Ева", "Женя", "Зоя"],
      },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    expect(yoy.footnote).toContain("состав участников изменился");
    const initiators = yoy.cards.find((card) => card.code === "initiators");
    expect(initiators).toBeDefined();
    if (!initiators) return;
    const labels = initiators.rows.map((row) => row.label);
    expect(labels).toHaveLength(5);
    expect(new Set(labels)).toEqual(
      new Set(["Аня", "Борис", "Вера", "Гоша", "Дима"]),
    );
    const json = JSON.stringify(yoy);
    for (const absent of ["Ева", "Женя", "Зоя", "l1", "l2", "l3", "l4"]) {
      expect(json).not.toContain(absent);
    }
    const anya = initiators.rows.find((row) => row.label === "Аня");
    expect(anya?.current).toBe("12");
    expect(anya?.previous).toBe("10");
    expect(anya?.delta).toBe("+2");
  });

  it("T10: leap day 29 February is excluded from both windows", () => {
    const previous = makeYear(
      buildByDay({
        msgCount: 300,
        activeDays: 200,
        extra: { "02-29": 50 },
      }),
    );
    const current = makeYear(
      buildByDay({
        msgCount: 400,
        activeDays: 200,
        extra: { "02-29": 77 },
      }),
    );
    const yoy = buildComparison(
      makeAggregates({
        year: 2025,
        previous,
        current,
        firstMessageDay: "2024-01-01",
        lastMessageDay: "2025-12-31",
      }),
      { year: 2025 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const messages = findRow(yoy, "volume", "Сообщений");
    expect(messages.current).toBe("400");
    expect(messages.previous).toBe("300");
    expect(messages.delta).toBe("+33%");
    const active = findRow(yoy, "volume", "Активных дней");
    expect(active.current).toBe("200");
    expect(active.previous).toBe("200");
  });

  it("T11: delta inside NOISE_BAND is «примерно так же» without arrows", () => {
    const yoy = buildComparison(
      makeAggregates({
        previous: fullYear(500, 200),
        current: fullYear(510, 200),
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const rows = yoy.cards.find((card) => card.code === "volume")?.rows ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.delta).toBe("примерно так же");
      expect(row.delta).not.toMatch(/[+\-↑↓]/);
    }
  });

  it("R7: uses «в N раз» at 200% and absolute numbers below the percent base", () => {
    const yoy = buildComparison(
      makeAggregates({
        previous: fullYear(300, 100),
        current: fullYear(900, 100),
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const messages = findRow(yoy, "volume", "Сообщений");
    expect(messages.delta).toBe("в 3 раз");
    expect(messages.delta).not.toContain("%");
    const average = findRow(yoy, "volume", "В среднем в активный день");
    expect(average.current).toBe("9");
    expect(average.previous).toBe("3");
    expect(average.delta).toBe("+6");
  });

  it("T12: no forbidden evaluative or anomaly wording in any slide string", () => {
    const previous = fullYear(400, 200, {
      topWords: [
        { w: "созвон", c: 30 },
        { w: "кофе", c: 12 },
      ],
      topEmoji: [{ e: "🔥", c: 10 }],
      maxStreakDays: 12,
      longestGapDays: 4.5,
      hourHist: hourHistAt(21, 400),
    });
    const current = fullYear(600, 250, {
      topWords: [
        { w: "созвон", c: 28 },
        { w: "мем", c: 25 },
        { w: "катка", c: 18 },
      ],
      topEmoji: [
        { e: "🔥", c: 9 },
        { e: "😂", c: 12 },
      ],
      maxStreakDays: 30,
      longestGapDays: 1.2,
      hourHist: hourHistAt(23, 600),
    });
    const yoy = buildComparison(
      makeAggregates({
        previous,
        current,
        firstMessageDay: "2025-01-01",
        lastMessageDay: "2026-12-21",
      }),
      { year: 2026 },
    );
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const allText = collectStrings(yoy).join(" ").toLowerCase();
    for (const root of FORBIDDEN_ROOTS) {
      expect(allText).not.toContain(root);
    }
    expect(allText).not.toContain("стали писать больше");
  });

  it("T13: hideNames scrubs names and name-words and labels people neutrally", () => {
    const previous = fullYear(800, 200, {
      hourHist: new Array<number>(24).fill(0),
      participants: {
        p1: { msgCount: 80 },
        p2: { msgCount: 80 },
        p3: { msgCount: 80 },
        p4: { msgCount: 80 },
        p5: { msgCount: 80 },
        l1: { msgCount: 100 },
        l2: { msgCount: 100 },
        l3: { msgCount: 100 },
        l4: { msgCount: 100 },
      },
      initiators: { p1: 10, p2: 8 },
      topWords: [
        { w: "Борис", c: 20 },
        { w: "созвон", c: 30 },
      ],
    });
    const current = fullYear(700, 200, {
      hourHist: new Array<number>(24).fill(0),
      participants: {
        p1: { msgCount: 80 },
        p2: { msgCount: 80 },
        p3: { msgCount: 80 },
        p4: { msgCount: 80 },
        p5: { msgCount: 80 },
        j1: { msgCount: 100 },
        j2: { msgCount: 100 },
        j3: { msgCount: 100 },
      },
      initiators: { p1: 12, p2: 9 },
      topWords: [
        { w: "Аня", c: 40 },
        { w: "Анечка", c: 25 },
        { w: "кофе", c: 30 },
        { w: "новоеслово", c: 10 },
      ],
    });
    const yoy = buildComparison(makeAggregates({ previous, current }), {
      year: 2026,
      hideNames: true,
      names: ["Аня", "Борис", "Вера", "Гоша", "Дима", "Ева", "Женя", "Зоя"],
    });
    expect(yoy).not.toBeNull();
    if (!yoy) return;
    const json = JSON.stringify(yoy);
    for (const name of ["Аня", "Анечка", "Борис", "Вера", "Гоша", "Дима"]) {
      expect(json).not.toContain(name);
    }
    const words = yoy.cards.find((card) => card.code === "words");
    expect(words).toBeDefined();
    const newWord = words?.rows.find((row) => row.label === "новоеслово");
    expect(newWord?.delta).toBe("новое");
    const initiators = yoy.cards.find((card) => card.code === "initiators");
    expect(initiators).toBeDefined();
    for (const row of initiators?.rows ?? []) {
      expect(row.label).toMatch(/^(Человек|Person) \d+$/);
    }
  });

  it("integrates YoY into buildDeck words slide from twoYears fixture", () => {
    const parser = new TelegramStreamParser({ tz: "UTC" });
    parser.write(JSON.stringify(twoYearsFixture));
    const summary = parser.end();
    const { slides } = buildDeck(summary);
    const words = slides.find((slide) => slide.kind === "words");
    expect(words?.kind).toBe("words");
    if (words?.kind !== "words") return;
    expect(words.data.yoy).toBeDefined();
    if (!words.data.yoy) return;
    expect(words.data.yoy.windowLabel).not.toContain("по состоянию на");
    expect(words.data.yoy.cards.length).toBeGreaterThan(0);
    expect(words.data.yoy.cards.length).toBeLessThanOrEqual(3);
    const allowed = new Set([
      "volume",
      "chronotype",
      "words",
      "initiators",
      "records",
    ]);
    for (const card of words.data.yoy.cards) {
      expect(allowed.has(card.code)).toBe(true);
    }
    const messages = findRow(words.data.yoy, "volume", "Сообщений");
    expect(messages.current).toBe("350");
    expect(messages.previous).toBe("350");
    expect(JSON.stringify(words.data.yoy)).not.toMatch(/NaN|Infinity/);
  });

  it("scrubs YoY in deck and payload when hideNames is enabled", () => {
    const parser = new TelegramStreamParser({ tz: "UTC" });
    parser.write(JSON.stringify(twoYearsFixture));
    const summary = parser.end();
    const year2026 = summary.aggregates.years["2026"];
    const year2025 = summary.aggregates.years["2025"];
    if (!year2026 || !year2025) throw new Error("missing fixture years");
    year2026.topWords.push({ w: "Аня", c: 40 }, { w: "кофе", c: 30 });
    year2025.topWords.push({ w: "Борис", c: 35 }, { w: "созвон", c: 25 });
    const privacy = {
      hideNames: true,
      hideQuotes: true,
      hideDates: false,
    };
    const { deck, slides } = buildDeck(summary, privacy);
    const words = slides.find((slide) => slide.kind === "words");
    expect(words?.kind === "words" ? words.data.yoy : undefined).toBeDefined();
    const payload = buildLinkPayload(deck, privacy);
    const json = JSON.stringify({ deck, payload });
    for (const name of ["Аня", "Борис", "Вера", "Гоша"]) {
      expect(json).not.toContain(name);
    }
    const payloadWords = payload.slides.find((slide) => slide.kind === "words");
    expect(
      payloadWords?.kind === "words" ? payloadWords.data.yoy : undefined,
    ).toBeDefined();
  });
});

function hourHistAt(peakHour: number, total: number): number[] {
  const hist = new Array<number>(24).fill(0);
  const other = (total * 0.3) / 23;
  for (let hour = 0; hour < 24; hour += 1) {
    hist[hour] = hour === peakHour ? total * 0.7 : other;
  }
  return hist;
}
