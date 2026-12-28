import type { ChatKind, DeckParticipant } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import {
  buildCrownWordRiddle,
  buildFingerprintRiddle,
  buildNightOwlRiddle,
  buildPeopleRiddles,
  buildReplyFromPastRiddle,
  buildReviverRiddle,
} from "../src/categories/people/riddles.ts";
import type { PeopleAnalysisInput } from "../src/categories/people/types.ts";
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

function seededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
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
  rng: () => number = seededRng(),
): PeopleAnalysisInput {
  const meta: Pick<ChatMeta, "chatKind" | "tz"> = { chatKind, tz: "UTC" };
  return {
    messages,
    participants,
    meta,
    period: { from: "2026-01-01", to: "2026-12-31" },
    rng,
  };
}

describe("crownWord riddle", () => {
  it("finds the crown word, ignores words first used in the first 14 days", () => {
    const messages: MessageRecord[] = [];
    let id = 1;
    const earlyTs = utc(2026, 1, 10, 12);
    for (let i = 0; i < 20; i += 1) {
      messages.push(
        makeMsg(id++, `p${(i % 3) + 1}`, earlyTs + i * 60, "раннее"),
      );
    }
    const startTs = utc(2026, 1, 20, 12);
    for (let i = 0; i < 20; i += 1) {
      const author = i === 0 ? "p2" : `p${(i % 3) + 1}`;
      messages.push(makeMsg(id++, author, startTs + i * 60, "коронное"));
    }
    const participants = [
      participant("p1", "Аня"),
      participant("p2", "Борис"),
      participant("p3", "Вера"),
    ];
    const riddle = buildCrownWordRiddle(makeInput(messages, participants));
    expect(riddle).not.toBeNull();
    expect(riddle?.riddle).toBe("crownWord");
    expect(riddle?.correctOptionId).toBe("p2");
    expect(riddle?.detail.word).toBe("коронное");
    expect(riddle?.detail.firstDay).toBe("2026-01-20");
    expect(riddle?.detail.totalCount).toBe(20);
    expect(riddle?.detail.repeatCount).toBe(19);
    expect(riddle?.options.length).toBeGreaterThanOrEqual(2);
    expect(riddle?.options.length).toBeLessThanOrEqual(4);
    expect(riddle?.options.map((o) => o.id)).toContain("p2");
    // Формулировка без родовых и числовых заглушек («первым(ой)», «раз(а)»).
    expect(riddle?.reveal).toBe(
      "Первое «коронное» в этом году — Борис, 2026-01-20. Повторов за год: 19.",
    );
  });

  it("uses 2 authors minimum in DM and exactly 2 options", () => {
    const messages: MessageRecord[] = [];
    const startTs = utc(2026, 1, 20, 12);
    for (let i = 0; i < 20; i += 1) {
      messages.push(
        makeMsg(i + 1, i % 2 === 0 ? "p1" : "p2", startTs + i * 60, "словечко"),
      );
    }
    const participants = [participant("p1", "Аня"), participant("p2", "Борис")];
    const dm = buildCrownWordRiddle(makeInput(messages, participants, "dm"));
    expect(dm).not.toBeNull();
    expect(dm?.options).toHaveLength(2);
    const group = buildCrownWordRiddle(
      makeInput(messages, participants, "group"),
    );
    expect(group).toBeNull();
  });

  it("respects count, author and 14-day boundary thresholds", () => {
    const participants = [
      participant("p1", "Аня"),
      participant("p2", "Борис"),
      participant("p3", "Вера"),
    ];
    const boundaryTs = utc(2026, 1, 15, 12);
    const boundaryMsgs = Array.from({ length: 20 }, (_, i) =>
      makeMsg(i + 1, `p${(i % 3) + 1}`, boundaryTs + i * 60, "граничное"),
    );
    expect(
      buildCrownWordRiddle(makeInput(boundaryMsgs, participants)),
    ).not.toBeNull();

    const tooEarlyTs = utc(2026, 1, 14, 12);
    const tooEarlyMsgs = Array.from({ length: 20 }, (_, i) =>
      makeMsg(i + 1, `p${(i % 3) + 1}`, tooEarlyTs + i * 60, "граничное"),
    );
    expect(
      buildCrownWordRiddle(makeInput(tooEarlyMsgs, participants)),
    ).toBeNull();

    const nineteenMsgs = boundaryMsgs.slice(0, 19);
    expect(
      buildCrownWordRiddle(makeInput(nineteenMsgs, participants)),
    ).toBeNull();

    const twoAuthors = Array.from({ length: 20 }, (_, i) =>
      makeMsg(i + 1, i % 2 === 0 ? "p1" : "p2", boundaryTs + i * 60, "слово"),
    );
    expect(
      buildCrownWordRiddle(makeInput(twoAuthors, participants)),
    ).toBeNull();
  });
});

describe("nightOwl riddle", () => {
  function nightMsg(
    id: number,
    authorId: string,
    day: number,
    hour: number,
  ): MessageRecord {
    return makeMsg(id, authorId, utc(2026, 3, day, hour, 10), "ночь");
  }

  it("wins by nights first, then by messages", () => {
    const messages: MessageRecord[] = [];
    let id = 1;
    for (let day = 1; day <= 3; day += 1) {
      for (let k = 0; k < 2; k += 1) {
        messages.push(nightMsg(id++, "p1", day, k));
      }
    }
    for (let day = 4; day <= 5; day += 1) {
      for (let k = 0; k < 25; k += 1) {
        messages.push(nightMsg(id++, "p2", day, k % 5));
      }
    }
    const participants = [participant("p1", "Аня"), participant("p2", "Борис")];
    const riddle = buildNightOwlRiddle(makeInput(messages, participants));
    expect(riddle).not.toBeNull();
    expect(riddle?.correctOptionId).toBe("p1");
    expect(riddle?.detail.nights).toBe(3);
    expect(riddle?.detail.nightMessages).toBe(6);

    const tieMessages: MessageRecord[] = [];
    let tid = 1;
    for (let day = 1; day <= 2; day += 1) {
      for (let k = 0; k < 10; k += 1) {
        tieMessages.push(nightMsg(tid++, "p1", day, k % 5));
      }
    }
    for (let day = 3; day <= 4; day += 1) {
      for (let k = 0; k < 15; k += 1) {
        tieMessages.push(nightMsg(tid++, "p2", day, k % 5));
      }
    }
    const tie = buildNightOwlRiddle(makeInput(tieMessages, participants));
    expect(tie?.correctOptionId).toBe("p2");
  });

  it("returns null below 50 night messages and ignores 05:00", () => {
    const participants = [participant("p1", "Аня"), participant("p2", "Борис")];
    const below = Array.from({ length: 49 }, (_, i) =>
      nightMsg(i + 1, "p1", 1 + (i % 10), i % 5),
    );
    expect(buildNightOwlRiddle(makeInput(below, participants))).toBeNull();

    const atFive = Array.from({ length: 60 }, (_, i) =>
      makeMsg(i + 1, "p1", utc(2026, 3, 1 + (i % 10), 5, 0), "утро"),
    );
    expect(buildNightOwlRiddle(makeInput(atFive, participants))).toBeNull();
  });
});

describe("reviver riddle", () => {
  function reviverChat(events: number, replyDelaySec: number, gapSec: number) {
    const messages: MessageRecord[] = [];
    let id = 1;
    let previous = makeMsg(id++, "p2", utc(2026, 1, 1, 10), "старт");
    messages.push(previous);
    for (let i = 0; i < events; i += 1) {
      const cur = makeMsg(
        id++,
        "p1",
        previous.timestampSec + gapSec,
        "вернулся",
      );
      messages.push(cur);
      const reply = makeMsg(
        id++,
        "p2",
        cur.timestampSec + replyDelaySec,
        "ответ",
        { replyToId: cur.id },
      );
      messages.push(reply);
      previous = reply;
    }
    return messages;
  }

  const participants = [
    participant("p1", "Аня"),
    participant("p2", "Борис"),
    participant("p3", "Вера"),
  ];

  it("counts 5 revivals after >=24h silence with reply within 1h", () => {
    const messages = reviverChat(5, 30 * 60, 25 * 3600);
    const riddle = buildReviverRiddle(makeInput(messages, participants));
    expect(riddle).not.toBeNull();
    expect(riddle?.correctOptionId).toBe("p1");
    expect(riddle?.detail.count).toBe(5);
  });

  it("returns null for 4 revivals, short silence, or late reply", () => {
    expect(
      buildReviverRiddle(
        makeInput(reviverChat(4, 30 * 60, 25 * 3600), participants),
      ),
    ).toBeNull();
    expect(
      buildReviverRiddle(
        makeInput(reviverChat(5, 30 * 60, 23 * 3600), participants),
      ),
    ).toBeNull();
    expect(
      buildReviverRiddle(
        makeInput(reviverChat(5, 2 * 3600, 25 * 3600), participants),
      ),
    ).toBeNull();
  });
});

describe("replyFromPast riddle", () => {
  const participants = [
    participant("p1", "Аня"),
    participant("p2", "Борис"),
    participant("p3", "Вера"),
  ];

  it("finds the largest reply gap >= 30 days without leaking message text", () => {
    const targetTs = utc(2026, 1, 1, 12);
    const target = makeMsg(1, "p2", targetTs, "секретный текст");
    const reply = makeMsg(2, "p1", targetTs + 31 * 86_400, "ответ текст", {
      replyToId: 1,
    });
    const riddle = buildReplyFromPastRiddle(
      makeInput([target, reply], participants),
    );
    expect(riddle).not.toBeNull();
    expect(riddle?.correctOptionId).toBe("p1");
    expect(riddle?.detail.gapDays).toBe(31);
    expect(riddle?.detail.originalAuthorId).toBe("p2");
    const serialized = JSON.stringify(riddle);
    expect(serialized).not.toContain("секретный");
    expect(serialized).not.toContain("ответ текст");
  });

  it("returns null below 30 days and keeps DM options at 2", () => {
    const targetTs = utc(2026, 1, 1, 12);
    const target = makeMsg(1, "p2", targetTs, "старое");
    const shortReply = makeMsg(2, "p1", targetTs + 29 * 86_400, "ответ", {
      replyToId: 1,
    });
    expect(
      buildReplyFromPastRiddle(makeInput([target, shortReply], participants)),
    ).toBeNull();

    const dmReply = makeMsg(3, "p1", targetTs + 30 * 86_400, "ответ", {
      replyToId: 1,
    });
    const dm = buildReplyFromPastRiddle(
      makeInput(
        [target, dmReply],
        [participant("p1", "Аня"), participant("p2", "Борис")],
        "dm",
      ),
    );
    expect(dm?.options).toHaveLength(2);
    expect(dm?.detail.gapDays).toBe(30);
  });
});

describe("fingerprint riddle", () => {
  const participants = [
    participant("p1", "Аня"),
    participant("p2", "Борис"),
    participant("p3", "Вера"),
    participant("p4", "Гоша"),
  ];

  function fpMessages(): MessageRecord[] {
    const messages: MessageRecord[] = [];
    let id = 1;
    for (let i = 0; i < 20; i += 1) {
      messages.push(
        makeMsg(
          id++,
          "p1",
          utc(2026, 2, 1 + (i % 10), 12),
          "🔥😂👍 длинное сообщение с пунктуацией!?",
        ),
      );
    }
    for (const author of ["p2", "p3", "p4"]) {
      for (let i = 0; i < 20; i += 1) {
        messages.push(
          makeMsg(id++, author, utc(2026, 2, 1 + (i % 10), 12), "коротко"),
        );
      }
    }
    return messages;
  }

  it("finds a participant distinctive on >=2 features by >=1 sigma", () => {
    const riddle = buildFingerprintRiddle(
      makeInput(fpMessages(), participants),
    );
    expect(riddle).not.toBeNull();
    expect(riddle?.correctOptionId).toBe("p1");
    expect(String(riddle?.detail.emoji ?? "").split(" ").length).toBe(3);
    expect(riddle?.detail.medianLength).toBeGreaterThan(20);
    expect(riddle?.detail.punctuationShare).toBe(1);
  });

  it("returns null for a uniform chat, one eligible participant, or one feature", () => {
    const uniform: MessageRecord[] = [];
    let id = 1;
    for (const author of ["p1", "p2", "p3", "p4"]) {
      for (let i = 0; i < 20; i += 1) {
        uniform.push(
          makeMsg(id++, author, utc(2026, 2, 1 + (i % 10), 12), "одинаково"),
        );
      }
    }
    expect(buildFingerprintRiddle(makeInput(uniform, participants))).toBeNull();

    const onlyOne = fpMessages().filter(
      (m) => m.authorId !== "p2" && m.authorId !== "p3" && m.authorId !== "p4",
    );
    const withInactive = [
      ...onlyOne,
      ...Array.from({ length: 5 }, (_, i) =>
        makeMsg(10_000 + i, "p2", utc(2026, 2, 1, 12), "мало"),
      ),
    ];
    expect(
      buildFingerprintRiddle(makeInput(withInactive, participants)),
    ).toBeNull();

    const oneFeature: MessageRecord[] = [];
    let oid = 1;
    for (let i = 0; i < 20; i += 1) {
      oneFeature.push(
        makeMsg(oid++, "p1", utc(2026, 2, 1 + (i % 10), 12), "🔥123456"),
      );
      for (const author of ["p2", "p3", "p4"]) {
        oneFeature.push(
          makeMsg(oid++, author, utc(2026, 2, 1 + (i % 10), 12), "12345678"),
        );
      }
    }
    expect(
      buildFingerprintRiddle(makeInput(oneFeature, participants)),
    ).toBeNull();
  });

  it("buildPeopleRiddles returns all five slots", () => {
    const riddles = buildPeopleRiddles(makeInput([], participants));
    expect(Object.keys(riddles).sort()).toEqual([
      "crownWord",
      "fingerprint",
      "nightOwl",
      "replyFromPast",
      "reviver",
    ]);
    expect(riddles.crownWord).toBeNull();
    expect(riddles.nightOwl).toBeNull();
  });
});
