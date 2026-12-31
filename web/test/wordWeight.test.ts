import { describe, expect, it } from "vitest";
import {
  compareWeightedWords,
  weightedWordScore,
  wordLengthWeight,
} from "../src/text/wordWeight.ts";

describe("word length weighting", () => {
  it("gives 5+ letter words more weight than 3-letter words", () => {
    expect(wordLengthWeight("кот")).toBe(1);
    expect(wordLengthWeight("кофе")).toBeGreaterThan(1);
    expect(wordLengthWeight("привет")).toBeGreaterThan(
      wordLengthWeight("кофе"),
    );
    expect(wordLengthWeight("привет")).toBeGreaterThan(wordLengthWeight("кот"));
  });

  it("ranks a 5+ letter word above a 3-letter word with the same count", () => {
    const sorted = [
      { w: "кот", c: 10 },
      { w: "привет", c: 10 },
      { w: "кофе", c: 10 },
    ].sort(compareWeightedWords);
    expect(sorted.map((item) => item.w)).toEqual(["привет", "кофе", "кот"]);
    expect(weightedWordScore("привет", 10)).toBeGreaterThan(
      weightedWordScore("кот", 10),
    );
  });

  it("falls back to raw count and then alphabetically on equal scores", () => {
    expect(
      compareWeightedWords({ w: "дом", c: 5 }, { w: "лес", c: 5 }),
    ).toBeLessThan(0);
    expect(
      compareWeightedWords({ w: "привет", c: 10 }, { w: "кот", c: 5 }),
    ).toBeLessThan(0);
  });
});
