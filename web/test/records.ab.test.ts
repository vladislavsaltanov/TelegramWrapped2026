import type { RecordsLibraryItem } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import deckSchema from "../../contracts/schemas/deck.schema.json" with {
  type: "json",
};
import {
  createYearContext,
  type RecordsBuildInput,
} from "../src/records/common.ts";
import { buildMediaRecords } from "../src/records/mediaRecords.ts";
import { buildTimeActivityRecords } from "../src/records/timeActivity.ts";
import type {
  MessageRecord,
  ServiceCallRecord,
} from "../src/shared/pipeline.ts";
import {
  type JsonSchema,
  validateAgainstSchema,
} from "./helpers/jsonSchema.ts";

const schemaRoot = deckSchema as unknown as JsonSchema;
const itemSchema = (deckSchema.$defs as Record<string, JsonSchema>)
  .recordsLibraryItem as JsonSchema;

function assertItemsValid(items: readonly RecordsLibraryItem[]) {
  for (const item of items) {
    const errors = validateAgainstSchema(
      item,
      itemSchema,
      schemaRoot,
      {},
      `num${item.num}`,
    );
    expect(errors).toEqual([]);
  }
}

let nextId = 1;
function msg(
  tsIso: string,
  authorId: string,
  text: string,
  extra: Partial<MessageRecord> = {},
): MessageRecord {
  const ts = Math.floor(Date.parse(tsIso) / 1000);
  const day = tsIso.slice(0, 10);
  const m: MessageRecord = {
    id: nextId++,
    timestampSec: ts,
    day,
    authorId,
    authorName:
      authorId === "u1" ? "Аня" : authorId === "u2" ? "Борис" : authorId,
    text,
    replyToId: null,
    mediaType: null,
    ...extra,
  };
  return m;
}

function makeCtx(messages: MessageRecord[], calls: ServiceCallRecord[] = []) {
  const input: RecordsBuildInput = {
    messages,
    calls,
    year: 2026,
    mode: "group",
    chatId: "chat-synthetic-ab",
    tz: "UTC",
    mapAuthorId: (raw) =>
      raw === "u1"
        ? "p1"
        : raw === "u2"
          ? "p2"
          : raw === "u3"
            ? "p3"
            : undefined,
  };
  return createYearContext(input);
}

describe("records library Groups A (1–7) and B (8–13) — synthetic", () => {
  const richMessages: MessageRecord[] = [
    // Very early and very late time-of-day extremes.
    msg("2026-01-05T03:17:00Z", "u1", "ранняя мысль дня"),
    // Personal streak for u1: 5 consecutive days (Jan 5..9).
    msg("2026-01-06T10:00:00Z", "u1", "первое сообщение утра"),
    msg("2026-01-07T10:00:00Z", "u1", "второй день подряд"),
    msg("2026-01-08T10:00:00Z", "u1", "третий день подряд"),
    msg("2026-01-09T10:00:00Z", "u1", "четвёртый день подряд"),
    // Noisy minute burst on 2026-05-10: 12 messages within 25 seconds (u2 speed shooter too).
    ...Array.from({ length: 12 }, (_, k) =>
      msg(
        new Date(Date.parse("2026-05-10T20:00:00Z") + k * 2_000).toISOString(),
        k < 10 ? "u2" : "u1",
        `сообщение всплеска ${k}`,
      ),
    ),
    // Late night extreme later in year.
    msg("2026-06-01T23:54:00Z", "u2", "поздняя мысль вечера"),
    // Author u3 era: Jan 2 -> long pause 40 days -> Feb 12 return -> Mar 1.
    msg("2026-01-02T12:00:00Z", "u3", "привет давно"),
    msg("2026-02-12T12:00:00Z", "u3", "возвращаюсь в чат"),
    // Voice messages: u2 has longest single voice (300s), u1 has monologue of 4 voices (60+60+60+60 = 240s).
    msg("2026-07-03T12:00:00Z", "u2", "", {
      mediaType: "voice_message",
      voiceDurationSec: 300,
    }),
    msg("2026-07-03T12:05:00Z", "u1", "", {
      mediaType: "voice_message",
      voiceDurationSec: 60,
    }),
    msg("2026-07-03T12:06:00Z", "u1", "", {
      mediaType: "voice_message",
      voiceDurationSec: 60,
    }),
    msg("2026-07-03T12:07:00Z", "u1", "", {
      mediaType: "voice_message",
      voiceDurationSec: 60,
    }),
    msg("2026-07-03T12:08:00Z", "u1", "", {
      mediaType: "voice_message",
      voiceDurationSec: 60,
    }),
    // Shortest voice (5s by u1) + a voice run break via text.
    msg("2026-07-04T12:00:00Z", "u1", "", {
      mediaType: "voice_message",
      voiceDurationSec: 5,
    }),
    // Sticker series of 3 by u2 without text, then broken.
    msg("2026-07-05T12:00:00Z", "u2", "", { mediaType: "sticker" }),
    msg("2026-07-05T12:00:10Z", "u2", "", { mediaType: "sticker" }),
    msg("2026-07-05T12:00:20Z", "u2", "", { mediaType: "sticker" }),
    msg("2026-07-05T12:01:00Z", "u2", "текст ломает серию стикеров"),
    // Other media for mix.
    msg("2026-08-10T09:00:00Z", "u1", "фото", { mediaType: "photo" }),
    msg("2026-08-10T09:05:00Z", "u1", "", { mediaType: "video_message" }),
    msg("2026-08-10T09:10:00Z", "u2", "документ", { mediaType: "file" }),
    msg("2026-08-10T09:15:00Z", "u1", "✨✨", { customEmojiCount: 2 }),
  ];
  const calls: ServiceCallRecord[] = [
    {
      timestampSec: 1772700000,
      day: "2026-03-05",
      durationSec: 600,
      authorId: "u1",
      authorName: "Аня",
    },
    {
      timestampSec: 1772786400,
      day: "2026-03-06",
      durationSec: 1800,
      authorId: "u2",
      authorName: "Борис",
    },
    {
      timestampSec: 1772786500,
      day: "2026-03-06",
      durationSec: 0,
      authorId: "u1",
      authorName: "Аня",
    },
  ];

  it("computes Group A items 1–7 with exact sliding windows, clock extremes, eras and streaks", () => {
    const items = buildTimeActivityRecords(makeCtx(richMessages, calls));
    assertItemsValid(items);
    expect(items.map((i) => i.num)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const i of items) expect(i.available).toBe(true);

    // 1. Noisy minute: 12 messages in [20:00:00, 20:00:24] -> 60s window fits all 12.
    expect(items[0]?.value).toBe(12);
    expect(items[0]?.context).toContain("60");

    // 2. Earliest clock 03:17, latest clock 23:54 (not calendar first/last!).
    expect(items[1]?.value).toBe("03:17 – 23:54");
    expect(items[1]?.facts?.[0]?.participantId).toBe("p1");
    expect(items[1]?.facts?.[1]?.participantId).toBe("p2");

    // 3. Speed shooter: u2 sent 10 messages within 18 seconds -> best 10-min burst = 10, p2.
    expect(items[2]?.value).toBe(10);
    expect(items[2]?.participantId).toBe("p2");
    expect(items[2]?.guess?.options.length).toBeGreaterThanOrEqual(2);

    // 4. Peak month is May (12 burst messages in May vs Jan 8? Jan has 1+4=5 u1 + u3 Jan 2 = 6; May = 12 -> May wins!).
    expect(items[3]?.value).toBe("Май");
    expect(items[3]?.monthly).toHaveLength(12);

    // 5. Full 7x24 matrix has 168 non-negative cells summing to total messages.
    expect(items[4]?.grid).toHaveLength(168);
    expect(items[4]?.grid?.reduce((s, x) => s + x, 0)).toBe(
      richMessages.length,
    );

    // 6. Era participant u3 has 41-day pause (Jan 2 -> Feb 12) -> value >= 1 author with returns.
    expect(items[5]?.value).toBeGreaterThanOrEqual(1);
    const u3row = items[5]?.rows?.find((r) => r.participantId === "p3");
    expect(u3row?.value).toBe(41);

    // 7. Personal streak for u1 is 5 days (Jan 5..9).
    expect(items[6]?.value).toBe(5);
    expect(items[6]?.participantId).toBe("p1");
  });

  it("computes Group B items 8–13 with honest voice/monologue/sticker/call/media math", () => {
    const items = buildMediaRecords(makeCtx(richMessages, calls));
    assertItemsValid(items);
    expect(items.map((i) => i.num)).toEqual([8, 9, 10, 11, 12, 13]);
    for (const i of items) expect(i.available).toBe(true);

    // 8. Longest voice = 300s = 5 мин by p2; guess includes p2.
    expect(items[0]?.value).toBe("5 мин");
    expect(items[0]?.participantId).toBe("p2");
    expect(items[0]?.guess?.options.some((o) => o.participantId === "p2")).toBe(
      true,
    );

    // 9. Voice monologue: u1's 4x60s = 240s = 4 мин (u2's single 300s is not >=3 voices!).
    expect(items[1]?.value).toBe("4 мин");
    expect(items[1]?.participantId).toBe("p1");

    // 10. Total voice minutes: 300 + 240 + 5 = 545s = 9 мин; shortest voice = 5 с by p1.
    expect(items[2]?.value).toBe(9);
    expect(items[2]?.facts?.[0]?.value).toBe("5 с");

    // 11. Sticker series of 3 by p2.
    expect(items[3]?.value).toBe(3);
    expect(items[3]?.participantId).toBe("p2");

    // 12. Longest call = 1800s = 30 мин by p2 (0s call not used as longest).
    expect(items[4]?.value).toBe("30 мин");
    expect(items[4]?.participantId).toBe("p2");
    expect(items[4]?.rows).toHaveLength(2);

    // 13. Media messages: 4 sticker runs + 1 voice longest + 4 monologue + 1 short + 1 photo + 1 circle + 1 file = 13? Count via mediaType !== null.
    const expectedMedia = richMessages.filter(
      (m) => m.mediaType !== null,
    ).length;
    expect(items[5]?.value).toBe(expectedMedia);
    const customRow = items[5]?.rows?.find((r) => r.label.includes("custom"));
    expect(customRow?.value).toBe(2);
  });

  it("marks missing voice, sticker, call data unavailable with honest reason (never fake numbers)", () => {
    const textOnly = [
      msg("2026-02-01T10:00:00Z", "u1", "просто текст"),
      msg("2026-02-01T10:05:00Z", "u2", "ответ текстом"),
    ];
    const items = buildMediaRecords(makeCtx(textOnly));
    assertItemsValid(items);
    expect(items.map((i) => i.available)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    for (const i of items) {
      expect(i.reason && i.reason.length > 5).toBe(true);
      expect(i.value).toBe("—");
    }
  });
});
