import { describe, expect, it } from "vitest";
import deckSchema from "../../contracts/schemas/deck.schema.json" with {
  type: "json",
};
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import {
  buildRecordsLibrary,
  type RecordsBuildInput,
} from "../src/records/index.ts";
import { sanitizeRecordsLibrary } from "../src/records/sanitize.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import {
  type JsonSchema,
  validateAgainstSchema,
} from "./helpers/jsonSchema.ts";

const schemaRoot = deckSchema as unknown as JsonSchema;
const libSchema = (deckSchema.$defs as Record<string, JsonSchema>)
  .recordsLibrary as JsonSchema;

const T0 = Date.parse("2026-04-01T10:00:00Z") / 1000;

function rawMsg(
  id: number,
  tsSec: number,
  fromId: string,
  fromName: string,
  text: string | unknown[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    type: "message",
    date: new Date(tsSec * 1000).toISOString().replace("Z", ""),
    date_unixtime: String(tsSec),
    from: fromName,
    from_id: `user${fromId}`,
    text,
    ...extra,
  };
}

function parseSynthetic(
  messages: Record<string, unknown>[],
  type = "private_supergroup",
  id = 555,
) {
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: () => undefined,
  });
  const records: MessageRecord[] = [];
  const p2 = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (r) => records.push(r),
  });
  const payload = JSON.stringify({
    name: "Синтетический чат",
    type,
    id,
    messages,
  });
  parser.write(payload);
  parser.end();
  p2.write(payload);
  const summary = p2.end();
  return { summary, messages: records };
}

function buildLibFromExport(
  messages: Record<string, unknown>[],
  chatId = "555",
  type = "private_supergroup",
) {
  const { summary, messages: records } = parseSynthetic(
    messages,
    type,
    Number(chatId) || 555,
  );
  const mode = summary.chat.kind;
  const input: RecordsBuildInput = {
    messages: records,
    calls: summary.calls ?? [],
    year: 2026,
    mode,
    chatId,
    tz: "UTC",
    mapAuthorId: (raw) => {
      const idx = summary.participants.findIndex((p) => p.id === raw);
      return idx >= 0 && idx < 50 ? `p${idx + 1}` : undefined;
    },
  };
  return { lib: buildRecordsLibrary(input), input, summary, records };
}

function makeRichExport() {
  const messages: Array<Record<string, unknown>> = [];
  let id = 1;
  const push = (
    ts: number,
    uid: string,
    name: string,
    text: unknown,
    extra: Record<string, unknown> = {},
  ) => {
    messages.push(rawMsg(id++, ts, uid, name, text as string, extra));
  };

  // >=1100 messages to cross 1000th milestone: u1 (user11) writes many, u2 (user12) and u3 (user13) reply to each other.
  for (let k = 0; k < 1120; k += 1) {
    const monthShift = Math.floor(k / 100) * 30 * 86400;
    const tsReal = T0 + (k % 100) * 120 + monthShift;
    const u = k % 3 === 0 ? "11" : k % 3 === 1 ? "12" : "13";
    const name = u === "11" ? "Алиса" : u === "12" ? "Борис" : "Вера";
    push(tsReal, u, name, `обычный разговор ${k} про планы`, {
      ...(k > 5 && k % 5 === 0 ? { reply_to_message_id: id - 5 } : {}),
    });
  }

  // Targeted replies: many replies TO u3's specific post -> u3 is magnet.
  const anchor = rawMsg(id++, T0 + 50_000, "13", "Вера", "пост якорь магнита");
  messages.push(anchor);
  for (let k = 0; k < 40; k += 1) {
    push(
      T0 + 50_100 + k * 5,
      k % 2 === 0 ? "11" : "12",
      k % 2 === 0 ? "Алиса" : "Борис",
      `отвечаю на пост ${k}`,
      {
        reply_to_message_id: anchor.id as number,
      },
    );
  }

  // Memes: bigram "неоновый дракон" in 12 messages (first by u3, then u2 mostly) and hashtag #синтетика in 11.
  push(T0 + 60_000, "13", "Вера", "неоновый дракон прилетел");
  for (let k = 0; k < 11; k += 1) {
    push(
      T0 + 60_100 + k * 30,
      "12",
      "Борис",
      `снова неоновый дракон здесь ${k}`,
    );
  }
  for (let k = 0; k < 11; k += 1) {
    const tagEntities = [
      { type: "hashtag", text: "#Синтетика" },
      { type: "plain", text: " в чате" },
    ];
    push(
      T0 + 70_000 + k * 30,
      k % 2 === 0 ? "11" : "12",
      k % 2 === 0 ? "Алиса" : "Борис",
      tagEntities as unknown as string,
      {
        text_entities: tagEntities,
      },
    );
  }

  // Link keeper entities: u1 shares links to 3 domains.
  for (let k = 0; k < 6; k += 1) {
    const ents = [
      { type: "url", text: "https://one.example.com/a" },
      { type: "text_link", text: "два", href: "https://two.example.org/b" },
      { type: "url", text: "three.example.net/c" },
    ];
    push(T0 + 80_000 + k * 60, "11", "Алиса", ents as unknown as string, {
      text_entities: ents,
    });
  }

  // Reactions: special record message with total 48 (regular 40, paid 5, custom 3).
  push(T0 + 90_000, "12", "Борис", "сообщение с кучей реакций", {
    reactions: [
      { type: "emoji", count: 40, emoji: "🔥" },
      { type: "paid", count: 5 },
      { type: "custom_emoji", count: 3, emoji: "✨" },
    ],
  });
  // Night session (23:30 UTC): 12 messages alternating u1/u2.
  const nightBase = Date.parse("2026-06-15T23:30:00Z") / 1000;
  for (let k = 0; k < 12; k += 1) {
    push(
      nightBase + k * 60,
      k % 2 === 0 ? "11" : "12",
      k % 2 === 0 ? "Алиса" : "Борис",
      `ночной разговор ${k}`,
    );
  }

  // Service phone call with duration 2400s.
  messages.push({
    id: id++,
    type: "service",
    action: "phone_call",
    date: "2026-06-16T10:00:00",
    date_unixtime: String(Date.parse("2026-06-16T10:00:00Z") / 1000),
    from: "Алиса",
    from_id: "user11",
    duration_seconds: 2400,
  });

  return messages;
}

describe("records library Groups E, F, G and full 46-item assembly", () => {
  it("computes items 30–46 via real parser on synthetic export and validates full schema", () => {
    const { lib, summary } = buildLibFromExport(makeRichExport());
    expect(summary.msgCount).toBeGreaterThan(1100);
    expect(lib.items).toHaveLength(46);
    lib.items.forEach((it, i) => {
      expect(it.num).toBe(i + 1);
    });
    const errors = validateAgainstSchema(lib, libSchema, schemaRoot);
    expect(errors).toEqual([]);

    const byNum = new Map(lib.items.map((i) => [i.num, i]));

    // 30 reply network: edges exist, rows carry participantId & targetParticipantId.
    expect(byNum.get(30)?.available).toBe(true);
    expect(byNum.get(30)?.rows?.[0]?.participantId).toMatch(/^p\d+$/);
    expect(byNum.get(30)?.rows?.[0]?.targetParticipantId).toMatch(/^p\d+$/);

    // 31 top interlocutors list present.
    expect((byNum.get(31)?.rows?.length ?? 0) >= 3).toBe(true);

    // 32 magnet = u3 (user13 = Vera) has >=40 received replies to anchor post.
    expect(byNum.get(32)?.value).toBeGreaterThanOrEqual(40);

    // 35 meme originator: bigram "неоновый дракон" in rows labels.
    expect(byNum.get(35)?.available).toBe(true);
    expect(
      byNum.get(35)?.rows?.some((r) => r.label.includes("неоновый дракон")),
    ).toBe(true);

    // 36 inside jokes has rows or facts.
    expect(byNum.get(36)?.available).toBe(true);

    // 37 link keeper = u1 (Алиса) with 18 links, domains 3.
    expect(byNum.get(37)?.available).toBe(true);
    expect(byNum.get(37)?.value).toBe(18);
    expect(byNum.get(37)?.facts?.[0]?.value).toBe(3);

    // 38 phases months >= 2.
    expect(Number(byNum.get(38)?.value)).toBeGreaterThanOrEqual(2);

    // Group mode DM-only items 39 and 41 unavailable, item 40 night talk available (night session at 23:30 UTC).
    expect(byNum.get(39)?.available).toBe(false);
    expect(byNum.get(40)?.available).toBe(true);
    expect(byNum.get(41)?.available).toBe(false);

    // 42 reaction message = 48 total with breakdown 40 · 5 · 3.
    expect(byNum.get(42)?.value).toBe(48);
    expect(byNum.get(42)?.facts?.[0]?.value).toBe("40 · 5 · 3");

    // 43 milestones includes 1000th message (value 1000 row).
    expect(byNum.get(43)?.facts?.some((f) => f.value === 1000)).toBe(true);

    // 44–46 meta items available with real counts.
    expect(byNum.get(44)?.available).toBe(true);
    expect(Number(byNum.get(44)?.value)).toBeGreaterThanOrEqual(4);
    expect(byNum.get(45)?.available).toBe(true);
    expect(byNum.get(46)?.available).toBe(true);
    expect(String(byNum.get(46)?.value)).toContain("%");

    // Featured 20 invariants.
    expect(lib.featuredNums).toHaveLength(20);
    expect(new Set(lib.featuredNums).size).toBe(20);
    expect(lib.totalAvailable).toBe(
      lib.items.filter((i) => i.available).length,
    );
    for (const num of lib.featuredNums) {
      expect(byNum.get(num)?.available).toBe(true);
    }
  });

  it("seeded 20 selection is deterministic per chatId+year and changes with seed, always subset of available", () => {
    const messages = makeRichExport();
    const a1 = buildLibFromExport(messages, "chat-A").lib;
    const a2 = buildLibFromExport(messages, "chat-A").lib;
    const b = buildLibFromExport(messages, "chat-B").lib;
    expect(a1.featuredNums).toEqual(a2.featuredNums);
    expect(a1.featuredNums).not.toEqual(b.featuredNums);
  });

  it("DM-only items 39, 41 and pair grid (48 values) activate on DM export; absent reactions & 1000th handled honestly", () => {
    const msgs: Array<Record<string, unknown>> = [];
    for (let k = 0; k < 50; k += 1) {
      msgs.push(
        rawMsg(
          k + 1,
          T0 + k * 600,
          k % 2 === 0 ? "1" : "2",
          k % 2 === 0 ? "Аня" : "Борис",
          `сообщение ${k}`,
        ),
      );
    }
    const { lib } = buildLibFromExport(msgs, "901", "personal_chat");
    const byNum = new Map(lib.items.map((i) => [i.num, i]));
    expect(byNum.get(39)?.available).toBe(true);
    expect(byNum.get(41)?.available).toBe(true);
    expect(byNum.get(41)?.grid).toHaveLength(48);
    // No reactions array in export -> item 42 unavailable with honest reason.
    expect(byNum.get(42)?.available).toBe(false);
    expect(byNum.get(42)?.reason).toBeTruthy();
    // Fewer than 1000 messages -> no fake 1000th row, context notes exact count 50.
    expect(byNum.get(43)?.facts?.some((f) => f.value === 1000)).toBe(false);
    expect(byNum.get(43)?.context).toContain("50");

    // Schema still valid for whole library.
    expect(validateAgainstSchema(lib, libSchema, schemaRoot)).toEqual([]);
  });

  it("sanitizer scrubs participant names under hideNames and reduces full dates under hideDates", () => {
    const { summary, input } = buildLibFromExport(makeRichExport());
    // Inject participant names into string fields of items manually to test scrubber catches them.
    const dirty = buildRecordsLibrary(input);
    const firstItem = dirty.items[0];
    if (firstItem) {
      firstItem.value = "Алиса и Борис · 2026-06-15";
      firstItem.context = "Алиса написала много в 2026-06-15";
      if (firstItem.rows) firstItem.rows[0] = { label: "Алиса", value: "5" };
      else firstItem.rows = [{ label: "Алиса", value: "5" }];
    }
    const clean = sanitizeRecordsLibrary(dirty, {
      hideNames: true,
      hideDates: true,
      names: summary.participants.map((p) => p.name),
    });
    const json = JSON.stringify(clean);
    expect(json).not.toContain("Алиса");
    expect(json).not.toContain("Борис");
    expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}/u);
    expect(clean.items[0]?.value).toBe("—");
    // Whole sanitized library still passes schema.
    expect(validateAgainstSchema(clean, libSchema, schemaRoot)).toEqual([]);
  });
});
