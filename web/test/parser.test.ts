import { describe, expect, it } from "vitest";
import fullFixture from "../../fixtures/synthetic/full/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import textArrayFixture from "../../fixtures/synthetic/textArray/result.json" with {
  type: "json",
};
import { buildProbeDeck } from "../src/deck/buildDeck.ts";
import {
  ChatSelectionRequiredError,
  parseTelegramChunks,
  TelegramStreamParser,
} from "../src/parser/parseTelegram.ts";

function chunkString(text: string, size: number): string[] {
  const chunks: string[] = [];
  for (let offset = 0; offset < text.length; offset += size) {
    chunks.push(text.slice(offset, offset + size));
  }
  return chunks;
}

function msgOkCount(fixture: { messages: Array<{ type: string }> }): number {
  return fixture.messages.filter((message) => message.type === "message")
    .length;
}

describe("Telegram stream parser", () => {
  it("parses a single-chat export chunk by chunk", async () => {
    const text = JSON.stringify(groupFixture);
    const summary = await parseTelegramChunks(chunkString(text, 1024), {
      tz: "UTC",
    });
    expect(summary.msgCount).toBe(msgOkCount(groupFixture));
    expect(summary.chat.type).toBe("private_supergroup");
    expect(summary.chat.kind).toBe("group");
    expect(summary.participantCount).toBe(4);
    expect(summary.activeDays).toBeGreaterThan(300);
    expect(summary.firstMessage?.day).toMatch(/^2026-01-/);
    expect(summary.lastMessageDay).toMatch(/^2026-12-/);
    expect(summary.participants[0]?.msgCount).toBeGreaterThan(0);
  });

  it("requires chat selection for a full-account export", async () => {
    const text = JSON.stringify(fullFixture);
    try {
      await parseTelegramChunks(chunkString(text, 4096), { tz: "UTC" });
      throw new Error("expected ChatSelectionRequiredError");
    } catch (error) {
      expect(error).toBeInstanceOf(ChatSelectionRequiredError);
      if (error instanceof ChatSelectionRequiredError) {
        expect(error.chats.map((chat) => chat.index)).toEqual([0, 1]);
        expect(error.chats.length).toBe(2);
      }
    }
  });

  it("parses a full-account export after chat selection", async () => {
    const text = JSON.stringify(fullFixture);
    const firstChat = fullFixture.chats.list[0];
    const secondChat = fullFixture.chats.list[1];
    if (!firstChat || !secondChat) throw new Error("fixture chats missing");
    const first = await parseTelegramChunks(chunkString(text, 4096), {
      tz: "UTC",
      chatIndex: 0,
    });
    expect(first.msgCount).toBe(msgOkCount(firstChat));
    expect(first.chat.id).toBe("1000000001");
    expect(first.meId).toBe("user1001");

    const second = await parseTelegramChunks(chunkString(text, 4096), {
      tz: "UTC",
      chatIndex: 1,
    });
    expect(second.msgCount).toBe(msgOkCount(secondChat));
    expect(second.chat.kind).toBe("dm");
  });

  it("parses text as an array and ignores unknown fields", async () => {
    const parser = new TelegramStreamParser({ tz: "UTC" });
    const text = JSON.stringify(textArrayFixture);
    for (const chunk of chunkString(text, 2048)) parser.write(chunk);
    const summary = parser.end();
    expect(summary.msgCount).toBe(120);
    expect(summary.chat.kind).toBe("group");
  });

  it("rejects a document without a chat", () => {
    const parser = new TelegramStreamParser({ tz: "UTC" });
    parser.write('{"hello":"world"}');
    expect(() => parser.end()).toThrow("NO_CHAT_FOUND");
  });

  it("builds a single prologue slide deck", async () => {
    const summary = await parseTelegramChunks(
      chunkString(JSON.stringify(groupFixture), 4096),
      { tz: "UTC" },
    );
    const { deck, slide } = buildProbeDeck(summary);
    expect(deck.segments.length).toBe(1);
    expect(slide.kind).toBe("prologue");
    if (slide.kind !== "prologue") throw new Error("unexpected slide");
    expect(slide.data.msgCount).toBe(summary.msgCount);
    expect(slide.data.participantCount).toBe(4);
    expect(deck.participants.length).toBe(4);
    expect(deck.chatTitle).toBe("Синтетическая группа");
  });
});

describe("parser metadata for records library (urls, hashtags, custom emoji, service calls)", () => {
  const baseDate = "2026-03-01T12:00:00";
  const baseTs = "1772366400";

  it("extracts entity urls (url and text_link href), hashtags and custom emoji count", () => {
    const entities1 = [
      {
        type: "text_link",
        text: "смотри тут",
        href: "https://music.example.com/track/42",
      },
      { type: "plain", text: " " },
      { type: "url", text: "example.org/page" },
      { type: "plain", text: " " },
      { type: "hashtag", text: "#Музыка" },
      { type: "custom_emoji", text: "✨", custom_emoji_id: "991" },
      { type: "custom_emoji", text: "🔥", custom_emoji_id: "992" },
    ];
    const entities2 = [
      {
        type: "text_link",
        text: "альбом",
        href: "https://music.example.com/album/7",
      },
      { type: "hashtag", text: "#Альбом" },
    ];
    const fixture = {
      name: "Синтетический чат",
      type: "private_supergroup",
      id: 777,
      messages: [
        {
          id: 1,
          type: "message",
          date: baseDate,
          date_unixtime: baseTs,
          from: "Аня",
          from_id: "user101",
          text: "fallback",
          text_entities: entities1,
        },
        {
          id: 2,
          type: "message",
          date: baseDate,
          date_unixtime: String(Number(baseTs) + 60),
          from: "Борис",
          from_id: "user102",
          text: entities2,
        },
        {
          id: 3,
          type: "service",
          action: "phone_call",
          date: baseDate,
          date_unixtime: String(Number(baseTs) + 120),
          from: "Аня",
          from_id: "user101",
          duration_seconds: 754,
        },
        {
          id: 4,
          type: "service",
          action: "invite_members",
          date: baseDate,
          date_unixtime: String(Number(baseTs) + 180),
          from: "Борис",
          from_id: "user102",
        },
      ],
    };
    const records: import("../src/shared/pipeline.ts").MessageRecord[] = [];
    const parser = new TelegramStreamParser({
      tz: "UTC",
      onMessageRecord: (r) => records.push(r),
    });
    parser.write(JSON.stringify(fixture));
    const summary = parser.end();

    expect(summary.msgCount).toBe(2);
    expect(records).toHaveLength(2);
    expect(records[0]?.urls).toEqual([
      "https://music.example.com/track/42",
      "example.org/page",
    ]);
    expect(records[0]?.hashtags).toEqual(["музыка"]);
    expect(records[0]?.customEmojiCount).toBe(2);
    expect(records[1]?.urls).toEqual(["https://music.example.com/album/7"]);
    expect(records[1]?.hashtags).toEqual(["альбом"]);
    expect(records[1]?.customEmojiCount).toBe(0);

    expect(summary.calls).toHaveLength(1);
    expect(summary.calls?.[0]).toMatchObject({
      durationSec: 754,
      day: "2026-03-01",
      authorName: "Аня",
    });
  });

  it("omits summary.calls when there are no phone_call service records and keeps minimal records free of extra fields", () => {
    const parser = new TelegramStreamParser({
      tz: "UTC",
      minimalRecords: true,
    });
    parser.write(
      JSON.stringify({
        name: "Чат",
        type: "private_chat",
        id: 1,
        messages: [
          {
            id: 1,
            type: "message",
            date: "2026-01-01T00:00:00",
            date_unixtime: "1767225600",
            from: "Аня",
            from_id: "user1",
            text: "привет",
          },
          {
            id: 2,
            type: "service",
            action: "create_group",
            date: "2026-01-01T00:01:00",
            date_unixtime: "1767225660",
          },
        ],
      }),
    );
    const summary = parser.end();
    expect("calls" in summary).toBe(false);
  });
});
