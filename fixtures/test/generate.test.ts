import { describe, expect, it } from "vitest";
import {
  generateFixtures,
  generateMillionWordsFixture,
  type TgChat,
  type TgMessage,
} from "../src/generate.ts";

function textOf(message: TgMessage): string {
  if (typeof message.text === "string") {
    return message.text;
  }
  return message.text.map((entity) => entity.text).join("");
}

function messageCount(chat: TgChat): number {
  return chat.messages.filter((message) => message.type === "message").length;
}

function localDay(message: TgMessage): string {
  return new Date(Number(message.date_unixtime) * 1000)
    .toISOString()
    .slice(0, 10);
}

describe("synthetic fixtures", () => {
  it("is deterministic for a seed", () => {
    const first = generateFixtures(12345);
    const second = generateFixtures(12345);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.stringify(generateFixtures(54321))).not.toBe(
      JSON.stringify(first),
    );
  });

  it("covers group, dm, solo and channel chats", () => {
    const fixtures = generateFixtures();
    expect(fixtures.group.type).toBe("private_supergroup");
    expect(
      new Set(fixtures.group.messages.map((m) => m.from_id)).size,
    ).toBeGreaterThanOrEqual(3);
    expect(fixtures.dm.type).toBe("personal_chat");
    expect(new Set(fixtures.dm.messages.map((m) => m.from_id)).size).toBe(2);
    expect(fixtures.solo.type).toBe("saved_messages");
    expect(new Set(fixtures.solo.messages.map((m) => m.from_id)).size).toBe(1);
    expect(fixtures.channel.type).toBe("public_channel");
    expect(fixtures.group.messages.some((m) => m.type === "service")).toBe(
      true,
    );
    expect(fixtures.group.messages.some((m) => "future_field" in m)).toBe(true);
  });

  it("includes reactions, voice messages and edits in every chat", () => {
    const fixtures = generateFixtures();
    const chats = [
      fixtures.group,
      fixtures.dm,
      fixtures.solo,
      fixtures.channel,
      fixtures.topics,
      fixtures.spike,
      fixtures.night,
      fixtures.twoYears,
      fixtures.textArray,
    ];
    for (const chat of chats) {
      const messages = chat.messages.filter((m) => m.type === "message");
      expect(messages.some((m) => Array.isArray(m.reactions))).toBe(true);
      expect(
        messages.some(
          (m) =>
            m.media_type === "voice_message" &&
            typeof m.duration_seconds === "string",
        ),
      ).toBe(true);
      expect(
        messages.some(
          (m) =>
            typeof m.edited === "string" &&
            typeof m.edited_unixtime === "string" &&
            Number(m.edited_unixtime) > Number(m.date_unixtime),
        ),
      ).toBe(true);
    }
  });

  it("has topic shifts in three blocks", () => {
    const topics = generateFixtures().topics;
    const texts = topics.messages
      .filter((m) => m.type === "message")
      .map((m) => `${localDay(m)} ${textOf(m)}`);
    const blocks = [
      texts.filter((line) => line.slice(0, 7) <= "2026-04"),
      texts.filter(
        (line) =>
          line.slice(0, 7) >= "2026-05" && line.slice(0, 7) <= "2026-08",
      ),
      texts.filter((line) => line.slice(0, 7) >= "2026-09"),
    ];
    expect(blocks.every((block) => block.length > 100)).toBe(true);
    expect(blocks[0]?.some((line) => line.includes("созвон"))).toBe(true);
    expect(blocks[1]?.some((line) => line.includes("катка"))).toBe(true);
    expect(blocks[2]?.some((line) => line.includes("пара"))).toBe(true);
  });

  it("has a spike day and night messages", () => {
    const fixtures = generateFixtures();
    const spikeByDay = new Map<string, number>();
    for (const message of fixtures.spike.messages) {
      if (message.type !== "message") continue;
      const day = localDay(message);
      spikeByDay.set(day, (spikeByDay.get(day) ?? 0) + 1);
    }
    expect(spikeByDay.get("2026-03-14")).toBe(80);

    const nightMessages = fixtures.night.messages.filter((message) => {
      if (message.type !== "message") return false;
      const hour = new Date(Number(message.date_unixtime) * 1000).getUTCHours();
      return hour >= 0 && hour < 5;
    });
    expect(nightMessages.length).toBeGreaterThanOrEqual(50);
  });

  it("spans two calendar years", () => {
    const twoYears = generateFixtures().twoYears;
    const years = new Set(
      twoYears.messages.map((m) => localDay(m).slice(0, 4)),
    );
    expect([...years].sort()).toEqual(["2025", "2026"]);
  });

  it("includes text as an array and split files", () => {
    const fixtures = generateFixtures();
    expect(
      fixtures.textArray.messages.every((message) =>
        Array.isArray(message.text),
      ),
    ).toBe(true);
    expect(
      fixtures.textArray.messages.some(
        (m) => Array.isArray(m.text) && m.text.length > 1,
      ),
    ).toBe(true);
    expect(fixtures.split.map((file) => file.name)).toEqual([
      "messages.json",
      "messages2.json",
    ]);
    const merged = fixtures.split.flatMap((file) => file.chat.messages);
    expect(merged.map((m) => m.id)).toEqual(
      fixtures.dm.messages.map((m) => m.id),
    );
  });

  it("builds a full-account export", () => {
    const full = generateFixtures().full;
    expect(full.personal_information.user_id).toBe(1001);
    expect(full.chats.list.length).toBe(2);
    expect(full.chats.list.map((chat) => chat.type)).toEqual([
      "private_supergroup",
      "personal_chat",
    ]);
  });

  it("generates one million words deterministically", () => {
    const chat = generateMillionWordsFixture();
    expect(messageCount(chat)).toBe(10_000);
    let words = 0;
    for (const message of chat.messages) {
      words += textOf(message).split(" ").length;
    }
    expect(words).toBe(1_000_000);
    expect(JSON.stringify(generateMillionWordsFixture())).toBe(
      JSON.stringify(chat),
    );
  });
});
