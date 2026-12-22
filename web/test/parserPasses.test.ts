import { describe, expect, it } from "vitest";
import { parseTelegramChunks } from "../src/parser/parseTelegram.ts";
import {
  createTelegramParserPasses,
  TelegramParserPasses,
} from "../src/parser/passes.ts";
import type { MessageRecord, Pass2Record } from "../src/shared/pipeline.ts";
import { normalizeWord, stemWord } from "../src/text/index.ts";

interface FixtureMessage {
  id: number;
  type: string;
  date_unixtime: string;
  from?: string;
  from_id?: string;
  text: unknown;
  text_entities?: unknown;
  reply_to_message_id?: number;
  edited?: string;
  edited_unixtime?: string;
  media_type?: string;
  duration_seconds?: string | number;
  photo?: string;
  file?: string;
  reactions?: unknown;
  forwarded_from_id?: string | number;
  [key: string]: unknown;
}

function ts(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): string {
  return String(Date.UTC(year, month - 1, day, hour, minute) / 1000);
}

function makeChat(messages: FixtureMessage[]) {
  return {
    name: "Синтетический чат",
    type: "personal_chat",
    id: 1000000123,
    messages,
  };
}

const chatMessages: FixtureMessage[] = [
  {
    id: 1,
    type: "service",
    date_unixtime: ts(2026, 1, 1, 9),
    actor: "Аня",
    actor_id: "user1",
    action: "create_chat",
    text: "",
  },
  {
    id: 2,
    type: "message",
    date_unixtime: ts(2026, 1, 1, 10),
    from: "Аня",
    from_id: "user1",
    text: [
      { type: "bold", text: "Привет " },
      { type: "link", text: "https://example.com" },
    ],
    text_entities: [
      { type: "bold", text: "Привет " },
      { type: "link", text: "https://example.com" },
    ],
    edited: "2026-01-02T00:00:00",
    edited_unixtime: ts(2026, 1, 2, 0),
    media_type: "voice_message",
    duration_seconds: "12",
    photo: "photos/photo_1.jpg",
    reactions: [
      { type: "emoji", count: "3", emoji: "🔥" },
      { type: "custom_emoji", count: 1, document_id: 99 },
    ],
    forwarded_from_id: 777,
    future_field: { nested: [1, 2] },
  },
  {
    id: 3,
    type: "message",
    date_unixtime: ts(2026, 1, 1, 10, 1),
    from: "Борис",
    from_id: "user2",
    text: "кофе",
    reply_to_message_id: 2,
  },
  {
    id: 4,
    type: "message",
    date_unixtime: ts(2026, 1, 2, 11),
    from: "Аня",
    from_id: "user1",
    text: "Привет кофе",
    photo: "photos/photo_2.jpg",
  },
  {
    id: 5,
    type: "message",
    date_unixtime: ts(2026, 1, 2, 12),
    from: "Борис",
    from_id: "user2",
    text: "файл",
    file: "files/doc.pdf",
  },
];

describe("parser passes", () => {
  it("streams MessageRecords and returns meta plus aggregates in pass 1", async () => {
    const chat = makeChat(chatMessages);
    const json = JSON.stringify(chat);
    const passes = createTelegramParserPasses(() => ({ chunks: [json] }), {
      tz: "UTC",
    });
    const records: MessageRecord[] = [];
    const result = await passes.pass1((message) => records.push(message));
    expect(records.map((record) => record.id)).toEqual([2, 3, 4, 5]);

    const first = records[0];
    if (!first) throw new Error("first record missing");
    expect(first).toMatchObject({
      id: 2,
      timestampSec: Number(ts(2026, 1, 1, 10)),
      day: "2026-01-01",
      authorId: "user1",
      authorName: "Аня",
      text: "Привет https://example.com",
      replyToId: null,
      edited: true,
      editedSec: Number(ts(2026, 1, 2, 0)),
      mediaType: "voice_message",
      voiceDurationSec: 12,
      hasPhoto: true,
      forwardedFromId: "777",
    });
    expect(first.reactions).toEqual([
      { type: "emoji", count: 3, emoji: "🔥" },
      { type: "custom_emoji", count: 1, emoji: null },
    ]);

    const second = records[1];
    if (!second) throw new Error("second record missing");
    expect(second).toMatchObject({
      id: 3,
      day: "2026-01-01",
      authorId: "user2",
      authorName: "Борис",
      text: "кофе",
      replyToId: 2,
      edited: false,
      editedSec: null,
      mediaType: null,
      voiceDurationSec: null,
      reactions: null,
      hasPhoto: false,
      forwardedFromId: null,
    });

    const photo = records[2];
    expect(photo).toMatchObject({
      id: 4,
      mediaType: "photo",
      hasPhoto: true,
      voiceDurationSec: null,
    });
    const file = records[3];
    expect(file).toMatchObject({
      id: 5,
      mediaType: "file",
      hasPhoto: false,
    });

    expect(result.meta).toEqual({
      chatId: "1000000123",
      chatName: "Синтетический чат",
      chatType: "personal_chat",
      chatKind: "dm",
      tz: "UTC",
      meId: null,
      firstMessageDay: "2026-01-01",
      lastMessageDay: "2026-01-02",
    });
    const summary = await parseTelegramChunks([json], { tz: "UTC" });
    expect(result.aggregates).toEqual(summary.aggregates);
  });

  it("re-reads input in pass 2 and filters by each query field", async () => {
    const chat = makeChat(chatMessages);
    const json = JSON.stringify(chat);
    let openCount = 0;
    const passes = new TelegramParserPasses(
      () => {
        openCount += 1;
        return { chunks: [json] };
      },
      { tz: "UTC" },
    );
    await passes.pass1();

    const byDay: Pass2Record[] = [];
    await passes.pass2({ days: ["2026-01-02"] }, (record) =>
      byDay.push(record),
    );
    expect(byDay.map((record) => record.id)).toEqual([4, 5]);
    expect(byDay[0]?.matchedStems).toEqual([]);

    const byId: Pass2Record[] = [];
    await passes.pass2({ messageIds: [3] }, (record) => byId.push(record));
    expect(byId.map((record) => record.id)).toEqual([3]);

    const byReply: Pass2Record[] = [];
    await passes.pass2({ replyToIds: [2] }, (record) => byReply.push(record));
    expect(byReply.map((record) => record.id)).toEqual([3]);
    expect(byReply[0]?.replyToId).toBe(2);

    const coffeeStem = stemWord(normalizeWord("кофе"));
    const byStem: Pass2Record[] = [];
    await passes.pass2({ stems: [coffeeStem] }, (record) =>
      byStem.push(record),
    );
    expect(byStem.map((record) => record.id)).toEqual([3, 4]);
    expect(byStem[0]?.matchedStems).toEqual([coffeeStem]);

    const limited: Pass2Record[] = [];
    await passes.pass2(
      { days: ["2026-01-01", "2026-01-02"], limit: 2 },
      (record) => limited.push(record),
    );
    expect(limited.map((record) => record.id)).toEqual([2, 3]);

    expect(openCount).toBe(6);
  });

  it("handles split Blob sources and re-reads both parts in pass 2", async () => {
    const part1 = makeChat(chatMessages.slice(0, 3));
    const part2 = makeChat(chatMessages.slice(3));
    const passes = createTelegramParserPasses(
      [new Blob([JSON.stringify(part1)]), new Blob([JSON.stringify(part2)])],
      { tz: "UTC" },
    );
    const records: MessageRecord[] = [];
    const result = await passes.pass1((record) => records.push(record));
    expect(records.map((record) => record.id)).toEqual([2, 3, 4, 5]);
    expect(result.meta.chatId).toBe("1000000123");

    const pass2Records: Pass2Record[] = [];
    await passes.pass2({ days: ["2026-01-02"] }, (record) =>
      pass2Records.push(record),
    );
    expect(pass2Records.map((record) => record.id)).toEqual([4, 5]);
  });
});
