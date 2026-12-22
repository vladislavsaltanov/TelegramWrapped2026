import { describe, expect, it } from "vitest";
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import splitMessages from "../../fixtures/synthetic/split/messages.json" with {
  type: "json",
};
import splitMessages2 from "../../fixtures/synthetic/split/messages2.json" with {
  type: "json",
};
import {
  parseTelegramChunks,
  parseTelegramSplitChunks,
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

describe("split-file parser", () => {
  it("parses messages.json + messages2.json as one chat", async () => {
    const parts = [
      chunkString(JSON.stringify(splitMessages), 1024),
      chunkString(JSON.stringify(splitMessages2), 1024),
    ];
    const splitSummary = await parseTelegramSplitChunks(parts, { tz: "UTC" });
    const combinedSummary = await parseTelegramChunks(
      [JSON.stringify(dmFixture)],
      { tz: "UTC" },
    );
    expect(splitSummary).toEqual(combinedSummary);
    expect(splitSummary.msgCount).toBe(
      msgOkCount(splitMessages) + msgOkCount(splitMessages2),
    );
    expect(splitSummary.msgCount).toBe(300);
    expect(splitSummary.chat.id).toBe("1000000002");
    expect(splitSummary.chat.kind).toBe("dm");
    expect(splitSummary.aggregates.years["2026"]?.msgCount).toBe(300);
  });

  it("supports async part iterables and manual nextDocument()", async () => {
    async function* parts(): AsyncGenerator<string[]> {
      yield chunkString(JSON.stringify(splitMessages), 2048);
      yield chunkString(JSON.stringify(splitMessages2), 2048);
    }
    const fromAsync = await parseTelegramSplitChunks(parts(), { tz: "UTC" });
    expect(fromAsync.msgCount).toBe(300);

    const parser = new TelegramStreamParser({ tz: "UTC" });
    const manualParts = [splitMessages, splitMessages2];
    for (let index = 0; index < manualParts.length; index += 1) {
      const part = manualParts[index];
      if (!part) continue;
      if (index > 0) parser.nextDocument();
      for (const chunk of chunkString(JSON.stringify(part), 2048)) {
        parser.write(chunk);
      }
    }
    expect(parser.end().msgCount).toBe(300);
  });
});
