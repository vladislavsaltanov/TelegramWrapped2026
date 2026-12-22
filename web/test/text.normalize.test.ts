import { describe, expect, it } from "vitest";
import {
  analyzeText,
  isStopWord,
  normalizeWord,
  STOP_WORDS,
  stemWord,
  tokenizeWords,
} from "../src/text/index.ts";
import {
  fixLayoutOrTranslit,
  toRussianLayout,
  transliterateToCyrillic,
} from "../src/text/layout.ts";

describe("text normalization and tokenization", () => {
  it("normalizes case, ё and stretched letters", () => {
    expect(normalizeWord("Привеееет")).toBe("привеет");
    expect(normalizeWord("ЁЛКА")).toBe("елка");
    expect(normalizeWord("ёжик")).toBe("ежик");
    expect(normalizeWord("аааа")).toBe("аа");
    expect(normalizeWord("привет")).toBe("привет");
  });

  it("tokenizes words as written with Unicode letters and digits", () => {
    expect(tokenizeWords("Привет, мир! 2026 ёжик a я")).toEqual([
      "Привет",
      "мир",
      "2026",
      "ёжик",
    ]);
    expect(tokenizeWords("café naïve GO 42")).toEqual([
      "café",
      "naïve",
      "GO",
      "42",
    ]);
    expect(tokenizeWords("🔥🔥 ... --")).toEqual([]);
  });

  it("knows RU and EN stop words", () => {
    expect(STOP_WORDS.has("и")).toBe(true);
    expect(STOP_WORDS.has("the")).toBe(true);
    expect(isStopWord("и")).toBe(true);
    expect(isStopWord("И")).toBe(true);
    expect(isStopWord("the")).toBe(true);
    expect(isStopWord("привет")).toBe(false);
    expect(isStopWord("кофе")).toBe(false);
  });

  it("analyzeText filters numbers, stop words and short words", () => {
    expect(analyzeText("Привет, это 2026 год и ёжик!")).toEqual([
      "привет",
      "год",
      "ежик",
    ]);
    expect(analyzeText("машины едут")).toEqual(["машины", "едут"]);
    expect(analyzeText("важнейшими словами", { stem: true })).toEqual([
      "важн",
      "слов",
    ]);
    expect(analyzeText("го го привет")).toEqual(["привет"]);
  });

  it("stemWord detects language and leaves numbers/mixed tokens alone", () => {
    expect(stemWord("машины")).toBe("машин");
    expect(stemWord("running")).toBe("run");
    expect(stemWord("running", "en")).toBe("run");
    expect(stemWord("2026")).toBe("2026");
    expect(stemWord("2026г")).toBe("2026г");
  });

  it("fixes layout and translit only when the result is a known word", () => {
    expect(toRussianLayout("ghbdtn")).toBe("привет");
    expect(transliterateToCyrillic("privet")).toBe("привет");
    expect(transliterateToCyrillic("shchuka")).toBe("щука");
    const known = new Set(["привет", "го"]);
    expect(fixLayoutOrTranslit("ghbdtn", known)).toBe("привет");
    expect(fixLayoutOrTranslit("privet", known)).toBe("привет");
    expect(fixLayoutOrTranslit("go", known)).toBe("го");
    expect(fixLayoutOrTranslit("ghbdtn", new Set(["другое"]))).toBe("ghbdtn");
    expect(fixLayoutOrTranslit("привет", known)).toBe("привет");
  });
});
