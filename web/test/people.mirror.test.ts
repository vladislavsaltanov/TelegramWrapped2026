import type { ChatKind, DeckParticipant } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import { buildMirror } from "../src/categories/people/mirror.ts";
import type { ChatMeta, MessageRecord } from "../src/shared/pipeline.ts";

function utc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): number {
  return Date.UTC(year, month - 1, day, hour, minute, 0) / 1000;
}

function makeMsg(
  id: number,
  authorId: string,
  ts: number,
  text: string,
  extra: Partial<MessageRecord> = {},
): MessageRecord {
  return {
    id,
    timestampSec: ts,
    day: new Date(ts * 1000).toISOString().slice(0, 10),
    authorId,
    authorName: null,
    text,
    replyToId: null,
    edited: false,
    editedSec: null,
    mediaType: null,
    voiceDurationSec: null,
    reactions: null,
    hasPhoto: false,
    forwardedFromId: null,
    ...extra,
  };
}

function participant(
  id: string,
  name: string,
  msgCount = 100,
): DeckParticipant {
  return { id, name, msgCount };
}

function makeInput(
  messages: MessageRecord[],
  participants: DeckParticipant[],
  chatKind: ChatKind = "group",
) {
  const meta: Pick<ChatMeta, "chatKind" | "tz"> = { chatKind, tz: "UTC" };
  return {
    messages,
    participants,
    meta,
    period: { from: "2026-01-01", to: "2026-12-31" },
  };
}

describe("mirror cards", () => {
  it("skips participants with fewer than 20 messages (C10) and caps favorite words at 5", () => {
    const messages: MessageRecord[] = [];
    let id = 1;
    for (let i = 0; i < 20; i += 1) {
      messages.push(
        makeMsg(
          id++,
          "p1",
          utc(2026, 1, 1 + i, 12),
          "альфа бета гамма дельта эпсилон дзета эта тета",
        ),
      );
    }
    for (let i = 0; i < 19; i += 1) {
      messages.push(
        makeMsg(id++, "p2", utc(2026, 1, 1 + i, 12), "мало сообщений"),
      );
    }
    const mirror = buildMirror(
      makeInput(messages, [
        participant("p1", "Аня", 20),
        participant("p2", "Борис", 19),
      ]),
    );
    expect(mirror.participants).toHaveLength(2);
    expect(mirror.cards).toHaveLength(1);
    expect(mirror.cards[0]?.participantId).toBe("p1");
    expect(mirror.selectable).toBe(true);
    expect(mirror.pairRoles).toBeNull();
    const card = mirror.cards[0];
    expect(card?.favoriteWords).not.toBeNull();
    expect(card?.favoriteWords?.length).toBeLessThanOrEqual(5);
    expect(card?.axes.map((axis) => axis.code)).toEqual([
      "initiative",
      "replySpeed",
      "volume",
      "night",
      "regularity",
      "expressiveness",
      "focus",
    ]);
    for (const axis of card?.axes ?? []) {
      expect(Number.isFinite(axis.value)).toBe(true);
      expect(axis.value).toBeGreaterThanOrEqual(0);
      expect(axis.value).toBeLessThanOrEqual(1);
    }
    expect(card?.type.label).not.toContain("условный");
    expect(card?.type.label.length).toBeGreaterThan(0);
    expect(card?.type.evidence.length).toBeGreaterThan(0);
    expect(
      card?.type.evidence.every((axis) => typeof axis.value === "number"),
    ).toBe(true);
  });

  it("sets fastestReplyToId only with >=10 replies and ignores faster rare targets", () => {
    const base = utc(2026, 1, 10, 10);
    const messages: MessageRecord[] = [];
    let id = 1;
    // p1 replies to p2 10 times (60s latency)
    for (let i = 0; i < 10; i += 1) {
      const target = makeMsg(id++, "p2", base + i * 600, "вопрос");
      messages.push(target);
      messages.push(
        makeMsg(id++, "p1", target.timestampSec + 60, "ответ", {
          replyToId: target.id,
        }),
      );
    }
    // p1 replies to p3 5 times (5s latency) — not enough replies
    for (let i = 0; i < 5; i += 1) {
      const target = makeMsg(id++, "p3", base + i * 600 + 300, "вопрос");
      messages.push(target);
      messages.push(
        makeMsg(id++, "p1", target.timestampSec + 5, "ответ", {
          replyToId: target.id,
        }),
      );
    }
    // fill to >=20 messages per participant
    for (let i = 0; i < 10; i += 1) {
      messages.push(makeMsg(id++, "p1", base + 10_000 + i * 60, "привет"));
      messages.push(makeMsg(id++, "p2", base + 20_000 + i * 60, "привет"));
      messages.push(makeMsg(id++, "p3", base + 30_000 + i * 60, "привет"));
    }
    const participants = [
      participant("p1", "Аня", 25),
      participant("p2", "Борис", 20),
      participant("p3", "Вера", 20),
    ];
    const mirror = buildMirror(makeInput(messages, participants));
    const p1 = mirror.cards.find((card) => card.participantId === "p1");
    expect(p1?.fastestReplyToId).toBe("p2");

    const fewMessages: MessageRecord[] = [];
    let fid = 1;
    for (let i = 0; i < 9; i += 1) {
      const target = makeMsg(fid++, "p2", base + i * 600, "вопрос");
      fewMessages.push(target);
      fewMessages.push(
        makeMsg(fid++, "p1", target.timestampSec + 60, "ответ", {
          replyToId: target.id,
        }),
      );
    }
    for (let i = 0; i < 9; i += 1) {
      fewMessages.push(makeMsg(fid++, "p1", base + 20_000 + i * 60, "привет"));
    }
    for (let i = 0; i < 2; i += 1) {
      fewMessages.push(makeMsg(fid++, "p1", base + 40_000 + i * 60, "привет"));
    }
    for (let i = 0; i < 11; i += 1) {
      fewMessages.push(makeMsg(fid++, "p2", base + 30_000 + i * 60, "привет"));
    }
    const fewMirror = buildMirror(
      makeInput(fewMessages, [
        participant("p1", "Аня", 20),
        participant("p2", "Борис", 20),
      ]),
    );
    const fewP1 = fewMirror.cards.find((card) => card.participantId === "p1");
    expect(fewP1?.fastestReplyToId).toBeNull();
  });

  it("builds became only when both 2-month windows have >=50 messages", () => {
    const messages: MessageRecord[] = [];
    let id = 1;
    // p1: 50 messages in Jan, 50 in Dec (>=50 in each window)
    for (let day = 1; day <= 25; day += 1) {
      for (let k = 0; k < 2; k += 1) {
        const text =
          day === 25 && k === 1 ? "старое слово новое" : "старое слово";
        messages.push(
          makeMsg(id++, "p1", utc(2026, 1, day, 10, k), "старое слово"),
        );
        messages.push(makeMsg(id++, "p1", utc(2026, 12, day, 20, k), text));
      }
    }
    // add 5 "новое" occurrences in December for p1
    for (let i = 0; i < 5; i += 1) {
      messages.push(makeMsg(id++, "p1", utc(2026, 12, 26, 20, i), "новое"));
    }
    // p2: 49 in Jan, 49 in Dec (<50)
    for (let day = 1; day <= 24; day += 1) {
      for (let k = 0; k < 2; k += 1) {
        messages.push(
          makeMsg(id++, "p2", utc(2026, 1, day, 10, k), "старое слово"),
        );
        messages.push(
          makeMsg(id++, "p2", utc(2026, 12, day, 20, k), "старое слово"),
        );
      }
    }
    messages.push(makeMsg(id++, "p2", utc(2026, 1, 25, 10), "старое слово"));
    messages.push(makeMsg(id++, "p2", utc(2026, 12, 25, 20), "старое слово"));

    const mirror = buildMirror(
      makeInput(messages, [
        participant("p1", "Аня", 105),
        participant("p2", "Борис", 100),
      ]),
    );
    const p1 = mirror.cards.find((card) => card.participantId === "p1");
    const p2 = mirror.cards.find((card) => card.participantId === "p2");
    expect(p1?.became).not.toBeNull();
    expect(p1?.became?.before.peakHour).toBe(10);
    expect(p1?.became?.after.peakHour).toBe(20);
    expect(p1?.became?.before.newWord).toBeNull();
    expect(p1?.became?.after.newWord).toBe("новое");
    expect(p2?.became).toBeNull();
  });

  it("handles solo and DM: nullable superpower, pair roles", () => {
    const soloMessages = Array.from({ length: 20 }, (_, i) =>
      makeMsg(i + 1, "p1", utc(2026, 1, 1 + i, 12), "привет"),
    );
    const solo = buildMirror(
      makeInput(soloMessages, [participant("p1", "Аня", 20)], "solo"),
    );
    expect(solo.selectable).toBe(false);
    expect(solo.cards).toHaveLength(1);
    expect(solo.cards[0]?.superpower).toBeNull();
    expect(solo.cards[0]?.twinId).toBeNull();
    expect(solo.cards[0]?.fastestReplyToId).toBeNull();
    expect(solo.pairRoles).toBeNull();

    const dmMessages: MessageRecord[] = [];
    let id = 1;
    for (let day = 1; day <= 20; day += 1) {
      const p1Msg = makeMsg(id++, "p1", utc(2026, 1, day, 12), "ок");
      dmMessages.push(p1Msg);
      dmMessages.push(
        makeMsg(
          id++,
          "p2",
          p1Msg.timestampSec + 60,
          "длинное сообщение с подробностями",
          { replyToId: p1Msg.id },
        ),
      );
    }
    const dm = buildMirror(
      makeInput(
        dmMessages,
        [participant("p1", "Аня", 20), participant("p2", "Борис", 20)],
        "dm",
      ),
    );
    expect(dm.selectable).toBe(true);
    expect(dm.cards).toHaveLength(2);
    const p1 = dm.cards.find((card) => card.participantId === "p1");
    const p2 = dm.cards.find((card) => card.participantId === "p2");
    expect(p1?.superpower?.code).toBe("initiator");
    expect(p2?.superpower?.code).toBe("longMessages");
    expect(dm.pairRoles).toHaveLength(2);
    expect(new Set(dm.pairRoles?.map((role) => role.role)).size).toBe(2);
  });

  it("finds twin above cosine 0.6 and leaves twinId null otherwise", () => {
    const twinMessages: MessageRecord[] = [];
    let id = 1;
    for (let day = 1; day <= 20; day += 1) {
      const firstP1 = day % 2 === 0;
      twinMessages.push(
        makeMsg(id++, "p1", utc(2026, 1, day, firstP1 ? 12 : 16), "привет мир"),
      );
      twinMessages.push(
        makeMsg(id++, "p2", utc(2026, 1, day, firstP1 ? 16 : 12), "привет мир"),
      );
      twinMessages.push(
        makeMsg(
          id++,
          "p3",
          utc(2026, 1, day, 1),
          "🔥🔥🔥 ОЧЕНЬ ДЛИННОЕ СООБЩЕНИЕ!!!???",
        ),
      );
    }
    const twinMirror = buildMirror(
      makeInput(twinMessages, [
        participant("p1", "Аня", 20),
        participant("p2", "Борис", 20),
        participant("p3", "Вера", 20),
      ]),
    );
    expect(
      twinMirror.cards.find((card) => card.participantId === "p1")?.twinId,
    ).toBe("p2");
    expect(
      twinMirror.cards.find((card) => card.participantId === "p2")?.twinId,
    ).toBe("p1");
    expect(
      twinMirror.cards.find((card) => card.participantId === "p3")?.twinId,
    ).toBeNull();

    const different: MessageRecord[] = [];
    let did = 1;
    for (let day = 1; day <= 20; day += 1) {
      different.push(
        makeMsg(
          did++,
          "p1",
          utc(2026, 1, day, 12),
          "длинное спокойное сообщение без всего",
        ),
      );
      different.push(
        makeMsg(did++, "p2", utc(2026, 1, day, 1), "ок!?🔥", {
          mediaType: "sticker",
        }),
      );
    }
    const diffMirror = buildMirror(
      makeInput(different, [
        participant("p1", "Аня", 20),
        participant("p2", "Борис", 20),
      ]),
    );
    expect(diffMirror.cards.every((card) => card.twinId === null)).toBe(true);
  });
});
