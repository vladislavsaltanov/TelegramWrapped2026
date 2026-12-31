import { describe, expect, it } from "vitest";
import { groupMonthlyTopByQuarter } from "../src/deck/wordQuarters.ts";
import { texts } from "../src/ui/texts.ts";

describe("groupMonthlyTopByQuarter", () => {
  const entries = [
    {
      month: "2026-01",
      words: [
        { w: "январь", c: 10 },
        { w: "зима", c: 4 },
      ],
    },
    { month: "2026-02", words: [{ w: "февраль", c: 8 }] },
    {
      month: "2026-03",
      words: [
        { w: "март", c: 12 },
        { w: "зима", c: 2 },
      ],
    },
    { month: "2026-04", words: [{ w: "апрель", c: 6 }] },
    { month: "2026-06", words: [{ w: "июнь", c: 9 }] },
    { month: "2026-07", words: [{ w: "июль", c: 5 }] },
    { month: "2026-09", words: [{ w: "сентябрь", c: 7 }] },
    { month: "2026-10", words: [{ w: "октябрь", c: 3 }] },
    { month: "2026-12", words: [{ w: "декабрь", c: 11 }] },
  ];

  it("groups months into four quarter buckets and keeps the later months", () => {
    const quarters = groupMonthlyTopByQuarter(entries, 10);
    expect(quarters).toHaveLength(4);
    expect(quarters.map((q) => q.quarter)).toEqual([0, 1, 2, 3]);
    expect(quarters[0]?.words.map((w) => w.w)).toEqual([
      "март",
      "январь",
      "февраль",
      "зима",
    ]);
    expect(quarters[0]?.words.find((w) => w.w === "зима")?.c).toBe(6);
    expect(quarters[1]?.words.map((w) => w.w)).toEqual(["июнь", "апрель"]);
    expect(quarters[2]?.words.map((w) => w.w)).toEqual(["сентябрь", "июль"]);
    expect(quarters[3]?.words.map((w) => w.w)).toEqual(["декабрь", "октябрь"]);
  });

  it("limits words per quarter, handles empty input and ignores malformed months", () => {
    const many = Array.from({ length: 15 }, (_, index) => ({
      month: "2026-05",
      words: [{ w: `слово${index}`, c: 100 - index }],
    }));
    const limited = groupMonthlyTopByQuarter(many, 10);
    expect(limited[1]?.words).toHaveLength(10);
    expect(limited[0]?.words).toEqual([]);
    expect(limited[3]?.words).toEqual([]);

    const empty = groupMonthlyTopByQuarter(undefined);
    expect(empty.map((q) => q.words)).toEqual([[], [], [], []]);

    const malformed = groupMonthlyTopByQuarter([
      { month: "bad", words: [{ w: "x", c: 1 }] },
      { month: "2026-13", words: [{ w: "y", c: 1 }] },
    ]);
    expect(malformed.every((q) => q.words.length === 0)).toBe(true);
  });

  it("exposes four Russian quarter labels", () => {
    expect(texts.slides.monthlyQuarters).toEqual([
      "1–3 месяц",
      "4–6 месяц",
      "7–9 месяц",
      "10–12 месяц",
    ]);
    expect(texts.slides.conditionalType).toBe("Тип в чате");
    expect("conditionalTypeNote" in texts.slides).toBe(false);
  });
});
