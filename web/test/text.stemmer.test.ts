import { describe, expect, it } from "vitest";
import { stemEn } from "../src/text/stemmerEn.ts";
import { stemRu } from "../src/text/stemmerRu.ts";

describe("Snowball Russian stemmer", () => {
  it("matches the official Snowball sample vocabulary", () => {
    const cases: Array<[string, string]> = [
      ["важнейшими", "важн"],
      ["важности", "важност"],
      ["валялась", "валя"],
      ["падающего", "пада"],
      ["пакетом", "пакет"],
      ["вагонов", "вагон"],
      ["вагона", "вагон"],
      ["вагон", "вагон"],
      ["валерию", "валер"],
      ["пакостей", "пакост"],
      ["падчерицей", "падчериц"],
      ["падает", "пада"],
      ["важничал", "важнича"],
      ["вальсишку", "вальсишк"],
      ["падаль", "падал"],
      ["валяется", "валя"],
      ["важничала", "важнича"],
      ["падающего", "пада"],
    ];
    for (const [word, expected] of cases) {
      expect(stemRu(word), word).toBe(expected);
    }
  });

  it("normalizes ё and leaves non-Russian tokens unchanged", () => {
    expect(stemRu("ёжик")).toBe(stemRu("ежик"));
    expect(stemRu("2026")).toBe("2026");
    expect(stemRu("hello")).toBe("hello");
    expect(stemRu("")).toBe("");
  });
});

describe("Snowball English stemmer", () => {
  it("matches reference Porter2/Snowball outputs", () => {
    const cases: Array<[string, string]> = [
      ["running", "run"],
      ["jumps", "jump"],
      ["consigned", "consign"],
      ["generously", "generous"],
      ["happily", "happili"],
      ["skies", "sky"],
      ["dying", "die"],
      ["hying", "hie"],
      ["agreement", "agreement"],
      ["communication", "communic"],
      ["flies", "fli"],
      ["ties", "tie"],
      ["cries", "cri"],
      ["rational", "ration"],
      ["national", "nation"],
      ["adding", "add"],
      ["add", "add"],
      ["pasting", "paste"],
      ["pasted", "paste"],
      ["skis", "ski"],
      ["news", "news"],
      ["atlas", "atlas"],
    ];
    for (const [word, expected] of cases) {
      expect(stemEn(word), word).toBe(expected);
    }
  });

  it("handles short words and non-Latin tokens", () => {
    expect(stemEn("is")).toBe("is");
    expect(stemEn("go")).toBe("go");
    expect(stemEn("2026")).toBe("2026");
    expect(stemEn("привет")).toBe("привет");
    expect(stemEn("")).toBe("");
  });
});
