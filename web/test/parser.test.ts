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
