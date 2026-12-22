import { describe, expect, it } from "vitest";
import { WordCache } from "../src/text/cache.ts";
import {
  buildTypoGluer,
  createDeletionIndex,
  isOneEditApart,
  lookupOneEdit,
} from "../src/text/typo.ts";
import { collectWordStats, extractWordKeys } from "../src/text/words.ts";

describe("typo distance and deletion index", () => {
  it("detects exactly one letter substitution, insertion or deletion", () => {
    expect(isOneEditApart("привет", "превет")).toBe(true);
    expect(isOneEditApart("привет", "привт")).toBe(true);
    expect(isOneEditApart("привет", "привеет")).toBe(true);
    expect(isOneEditApart("привет", "прывет")).toBe(true);
    expect(isOneEditApart("привет", "привет")).toBe(false);
    expect(isOneEditApart("привет", "приветик")).toBe(false);
    expect(isOneEditApart("привет", "прывит")).toBe(false);
    expect(isOneEditApart("телефон", "тилифон")).toBe(false);
  });

  it("looks up one-edit neighbours through the deleted-letter index", () => {
    const index = createDeletionIndex(["привет", "телефон"]);
    expect(lookupOneEdit("превет", index)).toContain("привет");
    expect(lookupOneEdit("привт", index)).toContain("привет");
    expect(lookupOneEdit("тилифон", index)).not.toContain("телефон");
    expect(lookupOneEdit("превет", index)).not.toContain("телефон");
  });
});

describe("typo gluing", () => {
  it("glues rare typos to frequent words using thresholds", () => {
    const counts = new Map<string, number>([
      ["привет", 12],
      ["превет", 2],
      ["приветт", 1],
      ["привт", 2],
      ["приветик", 2],
      ["телефон", 9],
      ["тилифон", 2],
      ["слово", 20],
      ["славо", 2],
    ]);
    const result = buildTypoGluer(counts);
    expect(result.skippedForTime).toBe(false);
    expect(result.map.get("превет")).toBe("привет");
    expect(result.map.get("приветт")).toBe("привет");
    // Rare word shorter than 6 letters (even though distance is 1).
    expect(result.map.has("привт")).toBe(false);
    // Not rare enough (>2).
    expect(result.map.has("приветик")).toBe(false);
    // Frequent word count < 10.
    expect(result.map.has("тилифон")).toBe(false);
    // Rare word shorter than 6 letters.
    expect(result.map.has("славо")).toBe(false);
  });

  it("caps rare candidates at typoMaxRareWords", () => {
    const counts = new Map<string, number>([
      ["привет", 50],
      ["превет", 2],
      ["привот", 2],
      ["привят", 2],
      ["привем", 2],
    ]);
    const result = buildTypoGluer(counts, { maxRareWords: 2 });
    expect(result.rareConsidered).toBe(2);
    expect(result.map.size).toBe(2);
    for (const target of result.map.values()) expect(target).toBe("привет");
  });

  it("uses the default 20000 rare-word budget", () => {
    const counts = new Map<string, number>([["привет", 50]]);
    for (let i = 0; i < 20005; i += 1) {
      counts.set(`редкоеслово${i}`, 1);
    }
    const result = buildTypoGluer(counts);
    expect(result.rareConsidered).toBe(20000);
    expect(result.skippedForTime).toBe(false);
  });

  it("treats worker time limit as an emergency exit", () => {
    const counts = new Map<string, number>([
      ["привет", 50],
      ["превет", 2],
      ["привот", 2],
      ["привят", 2],
    ]);
    let tick = 0;
    const result = buildTypoGluer(counts, {
      timeLimitMs: 15,
      now: () => {
        tick += 10;
        return tick;
      },
    });
    expect(result.skippedForTime).toBe(true);
    expect(result.rareConsidered).toBeLessThan(3);
    expect(result.rareConsidered).toBeGreaterThanOrEqual(0);
  });
});

describe("word stats pipeline", () => {
  it("caches unique words for normalization and stemming", () => {
    const cache = new WordCache();
    const first = cache.get("Привееет");
    const second = cache.get("Привееет");
    expect(first).toBe(second);
    expect(first.norm).toBe("привеет");
    expect(cache.size).toBe(1);
    expect(cache.stem("машины")).toBe("машин");
    expect(cache.stem("машины")).toBe("машин");
  });

  it("counts words with display forms as written and filters tops", () => {
    const result = collectWordStats([
      { text: "Привет привет ПРИВЕТ 2026 и", authorId: "a", day: "2026-01-01" },
      { text: "го го привет ёжик", authorId: "b", day: "2026-01-02" },
    ]);
    expect(result.totalWords).toBe(8);
    const byWord = new Map(result.stats.map((s) => [s.word, s]));
    expect(byWord.get("привет")?.count).toBe(4);
    expect(byWord.get("привет")?.authors.size).toBe(2);
    expect(byWord.get("привет")?.firstDay).toBe("2026-01-01");
    expect(byWord.get("привет")?.lastDay).toBe("2026-01-02");
    expect(byWord.has("и")).toBe(false);
    expect(byWord.has("2026")).toBe(false);
    expect(byWord.has("го")).toBe(false);
    const hedgehog = result.stats.find((s) => s.key === "ежик");
    expect(hedgehog?.word).toBe("ёжик");
    expect(hedgehog?.norm).toBe("ежик");
  });

  it("respects minLength, numeric and stop-word options", () => {
    const result = collectWordStats([{ text: "го 2026 и привет" }], {
      minLength: 2,
      excludeNumeric: false,
      excludeStopWords: false,
      stem: false,
    });
    const words = result.stats.map((s) => s.word);
    expect(words).toContain("го");
    expect(words).toContain("2026");
    expect(words).toContain("привет");
    // Single-letter tokens are not words_in.
    expect(words).not.toContain("и");
    expect(result.totalWords).toBe(3);
  });

  it("applies typo gluing to counts but keeps words as written", () => {
    const messages = [];
    for (let i = 0; i < 10; i += 1) {
      messages.push({
        text: "привет",
        authorId: i % 2 === 0 ? "a" : "b",
        day: "2026-02-01",
      });
    }
    messages.push({ text: "превет", authorId: "a", day: "2026-02-02" });
    const result = collectWordStats(messages);
    expect(result.typoMap.get("превет")).toBe("привет");
    const word = result.stats.find((s) => s.word === "привет");
    expect(word?.count).toBe(11);
    expect(word?.authors.size).toBe(2);
    expect(result.topWords[0]).toEqual({ w: "привет", c: 11 });
    expect(result.stats.some((s) => s.word === "превет")).toBe(false);
    // "Who said first" must not use gluing.
    expect(extractWordKeys("превет")).toEqual(["превет"]);
  });

  it("can skip typo gluing on the emergency time limit", () => {
    let tick = 0;
    const messages = [];
    for (let i = 0; i < 10; i += 1) {
      messages.push({ text: "привет", authorId: "a", day: "2026-02-01" });
    }
    messages.push({ text: "превет", authorId: "b", day: "2026-02-02" });
    const result = collectWordStats(messages, {
      timeLimitMs: 1,
      now: () => {
        tick += 10;
        return tick;
      },
    });
    expect(result.skippedTypoForTime).toBe(true);
    expect(result.typoMap.size).toBe(0);
    expect(result.stats.some((s) => s.word === "превет")).toBe(true);
  });

  it("fixes keyboard layout only when it yields a known chat word", () => {
    const result = collectWordStats([
      { text: "привет привет ghbdtn", authorId: "a" },
      { text: "ghbdtn", authorId: "b" },
    ]);
    const word = result.stats.find((s) => s.key === "привет");
    expect(word?.count).toBe(4);
    expect(result.stats.some((s) => s.key === "ghbdtn")).toBe(false);
  });

  it("excludes given names from stats", () => {
    const result = collectWordStats(
      [{ text: "аня привет аня", authorId: "a" }],
      { excludeWords: ["Аня"] },
    );
    expect(result.stats.some((s) => s.word === "аня")).toBe(false);
    expect(result.stats.some((s) => s.word === "привет")).toBe(true);
  });
});
