import { describe, expect, it } from "vitest";
import { buildAggregates } from "../src/stats/index.ts";
import { isLaughterWord, stripWordNoise } from "../src/text/noise.ts";
import { isStopWord } from "../src/text/stopwords.ts";
import { tokenizeWords } from "../src/text/tokenize.ts";

describe("word noise filtering", () => {
  it("drops links, bare domains, e-mails and @mentions before tokenizing", () => {
    const tokens = tokenizeWords(
      "смотри https://cloudflare.com/path и t.me/chat, пиши на a@b.com или @username — норм",
    );
    expect(tokens).not.toContain("https");
    expect(tokens).not.toContain("cloudflare");
    expect(tokens).not.toContain("com");
    expect(tokens).not.toContain("chat");
    expect(tokens).not.toContain("username");
    expect(tokens).toContain("смотри");
    expect(tokens).toContain("норм");
    expect(tokens).toContain("пиши");
  });

  it("keeps normal punctuation, decimals and abbreviations intact", () => {
    expect(stripWordNoise("Привет. Как дела? Всё ок, т.д. и 3.14")).toBe(
      "Привет. Как дела? Всё ок, т.д. и 3.14",
    );
    expect(tokenizeWords("Привет. Как дела? 3.14")).toEqual([
      "Привет",
      "Как",
      "дела",
      "14",
    ]);
  });

  it("recognises laughter bursts but not ordinary words", () => {
    for (const word of [
      "ахахах",
      "хахахах",
      "хаха",
      "пхаха",
      "хыхыхы",
      "лол",
      "кек",
      "ыыы",
      "бугага",
    ]) {
      expect(isLaughterWord(word)).toBe(true);
    }
    for (const word of ["халат", "ухо", "смех", "логика", "кекс", "план"]) {
      expect(isLaughterWord(word)).toBe(false);
    }
  });

  it("keeps links, laughter and short filler out of the yearly top words", () => {
    const messages = [
      "https://cloudflare.com/abc discord.gg/xyz пиши на test@example.com",
      "ахахахах хахаха это меня как просто сука бля отпуск",
      "кофемашина кофемашина кофемашина отпуск отпуск",
      "кофемашина отпуск кофемашина отпуск кофемашина",
    ].map((text, index) => ({
      id: index + 1,
      type: "message",
      date_unixtime: String(1_767_225_600 + index * 3600),
      text,
      from_id: "user1",
    }));
    const aggregates = buildAggregates(messages, {
      tz: "UTC",
      chatKind: "group",
    });
    const words = aggregates.years["2026"]?.topWords ?? [];
    const list = words.map((item) => item.w);
    expect(list).toContain("кофемашина");
    expect(list).toContain("отпуск");
    for (const banned of [
      "com",
      "cloudflare",
      "discord",
      "gg",
      "xyz",
      "ахахахах",
      "хахаха",
      "это",
      "меня",
      "как",
      "просто",
      "сука",
      "бля",
    ]) {
      expect(list).not.toContain(banned);
    }
    expect(isStopWord("просто")).toBe(true);
    expect(isStopWord("сука")).toBe(true);
  });
});
