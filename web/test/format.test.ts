import { describe, expect, it } from "vitest";
import { initialsFor } from "../src/ui/deck/format.ts";

describe("initialsFor", () => {
  it("uses first letters of two words and skips conjunctions and punctuation", () => {
    expect(initialsFor("Аня и Миша", "✦")).toBe("АМ");
    expect(initialsFor("Демо-чат «Пятница»", "✦")).toBe("ДП");
    expect(initialsFor("Иван & Пётр", "✦")).toBe("ИП");
  });

  it("takes up to two letters from a single name", () => {
    expect(initialsFor("Аня", "✦")).toBe("АН");
    expect(initialsFor("  Демо-чат  ", "✦")).toBe("ДЕ");
  });

  it("falls back for empty or punctuation-only labels", () => {
    expect(initialsFor("", "✦")).toBe("✦");
    expect(initialsFor("   ", "✦")).toBe("✦");
    expect(initialsFor("и", "✦")).toBe("✦");
    expect(initialsFor("«»", "✦")).toBe("✦");
    expect(initialsFor(null, "✦")).toBe("✦");
  });
});
