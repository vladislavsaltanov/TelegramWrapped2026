import type { ChatKind, RecordsLibraryItem } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import deckSchema from "../../contracts/schemas/deck.schema.json" with {
  type: "json",
};
import {
  createYearContext,
  type RecordsBuildInput,
} from "../src/records/common.ts";
import { buildConversationRecords } from "../src/records/conversationRecords.ts";
import { buildTextStyleRecords } from "../src/records/textStyleRecords.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import {
  type JsonSchema,
  validateAgainstSchema,
} from "./helpers/jsonSchema.ts";

const schemaRoot = deckSchema as unknown as JsonSchema;
const itemSchema = (deckSchema.$defs as Record<string, JsonSchema>)
  .recordsLibraryItem as JsonSchema;

function assertItemsValid(items: readonly RecordsLibraryItem[]) {
  for (const item of items) {
    expect(
      validateAgainstSchema(item, itemSchema, schemaRoot, {}, `num${item.num}`),
    ).toEqual([]);
  }
}

let seq = 1000;
function msg(
  tsSec: number,
  rawId: string,
  text: string,
  extra: Partial<MessageRecord> = {},
): MessageRecord {
  const day = new Date(tsSec * 1000).toISOString().slice(0, 10);
  seq += 1;
  return {
    id: extra.id ?? seq,
    timestampSec: tsSec,
    day,
    authorId: rawId,
    authorName: rawId === "a" ? "Аня" : rawId === "b" ? "Борис" : "Вера",
    text,
    replyToId: null,
    mediaType: null,
    ...extra,
  };
}

const T0 = Date.parse("2026-03-01T10:00:00Z") / 1000;
const DAY = 86400;

function build(
  messages: MessageRecord[],
  mode: ChatKind = "group",
): { c: RecordsLibraryItem[]; d: RecordsLibraryItem[] } {
  const input: RecordsBuildInput = {
    messages,
    year: 2026,
    mode,
    chatId: "synthetic-cd",
    tz: "UTC",
    mapAuthorId: (raw) =>
      raw === "a" ? "p1" : raw === "b" ? "p2" : raw === "c" ? "p3" : undefined,
  };
  const ctx = createYearContext(input);
  return {
    c: buildTextStyleRecords(ctx),
    d: buildConversationRecords(ctx),
  };
}

const CANARY = "СЕКРЕТНАЯ ФРАЗА КОТОРУЮ НЕЛЬЗЯ ЦИТИРОВАТЬ";

describe("records library Group C (14–20) — synthetic, no quotes", () => {
  it("computes letter length, monologue, laconic, longest word (no URLs/hashtags), style titles, edits and archivist", () => {
    const messages: MessageRecord[] = [];
    for (let i = 0; i < 25; i += 1) {
      messages.push(msg(T0 + i * 120, "a", `короткая реплика номер ${i}?`));
      messages.push(msg(T0 + i * 120 + 40, "b", `ответ номер ${i}!!`));
    }
    // 20 long messages by b spaced >1h apart so they are separate text runs (no 20-msg text monologue from archivist block).
    for (let i = 0; i < 20; i += 1) {
      messages.push(
        msg(
          T0 + 2 * DAY + i * 7200,
          "b",
          `${CANARY} ${"слово ".repeat(240)} супердлинноесловодлярекорда`,
        ),
      );
      // Short spacer by another author so archivist messages don't form a long text monologue.
      messages.push(msg(T0 + 2 * DAY + i * 7200 + 60, "a", "между"));
    }
    // Longest word inside URL and hashtag must NOT win over real words.
    messages.push(
      msg(
        T0 + 3 * DAY,
        "a",
        "ссылка https://оченьдлинныйадресдоменакоторыйдлиннееслова.com/page и #хештегкоторыйещёдлиннеевсехсловвместе",
      ),
    );
    messages.push(
      msg(T0 + 4 * DAY, "b", "быстрая правка", {
        edited: true,
        editedSec: T0 + 4 * DAY + 5,
      }),
      msg(T0 + 4 * DAY + 7200, "b", "поздняя правка", {
        edited: true,
        editedSec: T0 + 4 * DAY + 7200 + 3 * DAY,
      }),
    );
    // Text monologue of 7 by a (isolated session >3h from neighbors).
    for (let k = 0; k < 7; k += 1) {
      messages.push(msg(T0 + 6 * DAY + k * 10, "a", `серия текстовая ${k}`));
    }
    // Shortest content reply ("Да" = 2 chars) to first message, isolated.
    const target = messages[0];
    if (target) {
      messages.push(msg(T0 + 8 * DAY, "b", "Да", { replyToId: target.id }));
    }

    const { c } = build(messages);
    assertItemsValid(c);
    expect(c.map((i) => i.num)).toEqual([14, 15, 16, 17, 18, 19, 20]);

    expect(Number(c[0]?.value)).toBeGreaterThan(1000);
    expect(c[0]?.participantId).toBe("p2");
    expect(JSON.stringify(c).toLowerCase()).not.toContain(CANARY.toLowerCase());

    expect(c[1]?.value).toBe(7);
    expect(c[1]?.participantId).toBe("p1");

    expect(c[2]?.facts?.some((f) => String(f.value).startsWith("2 "))).toBe(
      true,
    );

    expect(String(c[3]?.value ?? "")).toBe("супердлинноесловодлярекорда");
    expect(c[4]?.facts).toHaveLength(3);

    expect(c[5]?.facts?.[0]?.value).toBe("5 с");
    expect(String(c[5]?.facts?.[1]?.value)).toContain("3");

    expect(c[6]?.participantId).toBe("p2");
    expect(c[6]?.value).not.toBe("0%");
  });

  it("honestly marks archivist/edit unavailable when thresholds not met", () => {
    const { c } = build([msg(T0, "a", "привет"), msg(T0 + 100, "b", "пока")]);
    assertItemsValid(c);
    expect(c[6]?.available).toBe(false);
    expect(c[6]?.reason).toBeTruthy();
    expect(c[5]?.available).toBe(false);
  });
});

describe("records library Group D (21–29) — sessions, rallies, threads, cycles", () => {
  it("computes sessions, strict ping-pong rally, thread depth/descendants with cycle guard and oldest reply", () => {
    const messages: MessageRecord[] = [];
    // S1: 20 strict alternating a/b messages over 570s.
    for (let k = 0; k < 20; k += 1) {
      messages.push(msg(T0 + k * 30, k % 2 === 0 ? "a" : "b", `ход ${k}`));
    }
    // S2 after >3h: b, b, a (last = a).
    const s2 = T0 + 2 * DAY;
    messages.push(
      msg(s2, "b", "новая сессия старт"),
      msg(s2 + 10, "b", "добиваю"),
      msg(s2 + 20, "a", "закрываю"),
    );

    // Old parent from 2025 (outside year but in allById) and isolated oldest reply in year.
    const oldParent2025 = msg(
      Date.parse("2025-12-01T00:00:00Z") / 1000,
      "c",
      "старое сообщение 2025",
      { id: 777 },
    );
    messages.push(oldParent2025);
    messages.push(
      msg(T0 + 4 * DAY, "b", "поднимаю старую тему", {
        replyToId: oldParent2025.id,
      }),
    );

    // Cycle pair isolated.
    messages.push(
      msg(T0 + 6 * DAY, "a", "цикл 1", { id: 8001, replyToId: 8002 }),
      msg(T0 + 6 * DAY + 1, "b", "цикл 2", { id: 8002, replyToId: 8001 }),
    );

    // Deep thread session: root id 9000 + 5 nested replies (chain of 6 messages).
    const root: MessageRecord = {
      ...msg(T0 + 8 * DAY, "c", "корень треда"),
      id: 9000,
    };
    messages.push(root);
    let prevId = root.id;
    for (let k = 0; k < 5; k += 1) {
      const m = msg(T0 + 8 * DAY + 20 + k * 20, "a", `ответ треда ${k}`, {
        replyToId: prevId,
        id: 9100 + k,
      });
      messages.push(m);
      prevId = m.id;
    }

    const { d } = build(messages, "group");
    assertItemsValid(d);
    expect(d.map((i) => i.num)).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29]);

    expect(d[0]?.value).toBe(20);
    expect(d[1]?.value).toBe(20);
    expect(d[2]?.value).toBe(6);
    expect(String(d[3]?.value)).toContain("дн.");
    expect(d[4]?.available).toBe(true);
    expect(d[7]?.available).toBe(false);
    expect(d[8]?.available).toBe(false);
  });

  it("rejects non-strict alternating ABBA sequences from ping-pong (needs strict ABAB >=6)", () => {
    const messages: MessageRecord[] = [];
    for (let k = 0; k < 20; k += 1) {
      const author = ["a", "b", "b", "a"][k % 4] ?? "a";
      messages.push(msg(T0 + k * 30, author, `паттерн ${k}`));
    }
    const { d } = build(messages, "group");
    expect(d[1]?.available).toBe(false);
    expect(d[1]?.reason).toBeTruthy();
  });

  it("computes DM-only latency ratio with exact 20s vs 200s directional medians and char balance", () => {
    const messages: MessageRecord[] = [];
    const aList: MessageRecord[] = [];
    const bList: MessageRecord[] = [];
    for (let k = 0; k < 12; k += 1) {
      const ma = msg(T0 + k * 60_000, "a", `сообщение а ${k} обсуждение`);
      const mb = msg(T0 + k * 60_000 + 5_000, "b", `коротко б ${k}`);
      messages.push(ma, mb);
      aList.push(ma);
      bList.push(mb);
    }
    for (let k = 0; k < 10; k += 1) {
      const bTarget = bList[k];
      const aTarget = aList[k];
      if (!bTarget || !aTarget) continue;
      // a replies to b in 20s; b replies to a in 200s.
      messages.push(
        msg(bTarget.timestampSec + 20, "a", "ответ а", {
          replyToId: bTarget.id,
        }),
      );
      messages.push(
        msg(aTarget.timestampSec + 200, "b", "ответ б чуть позже", {
          replyToId: aTarget.id,
        }),
      );
    }
    const { d } = build(messages, "dm");
    assertItemsValid(d);
    expect(d[7]?.available).toBe(true);
    expect(d[7]?.participantId).toBe("p2");
    expect(String(d[7]?.value)).toContain("10");
    expect(d[7]?.facts?.[0]?.value).toBe("20 с");
    expect(d[7]?.facts?.[1]?.value).toBe("3 мин 20 с");
    expect(d[8]?.available).toBe(true);
  });
});
