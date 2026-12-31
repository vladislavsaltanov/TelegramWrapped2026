import type { ChatKind, DeckParticipant } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import {
  analyzeChatTilt,
  scoreConversation,
} from "../src/categories/people/tilt.ts";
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
  mediaType: string | null = null,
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
    mediaType,
    voiceDurationSec: null,
    reactions: null,
    hasPhoto: false,
    forwardedFromId: null,
  };
}

function participant(id: string, name: string): DeckParticipant {
  return { id, name, msgCount: 100 };
}

const participants = [participant("p1", "Аня"), participant("p2", "Борис")];

function makeInput(
  messages: MessageRecord[],
  chatKind: ChatKind = "group",
  chapters?: Array<{ index: number; period: { from: string; to: string } }>,
) {
  const meta: Pick<ChatMeta, "chatKind" | "tz"> = { chatKind, tz: "UTC" };
  return {
    messages,
    participants,
    meta,
    period: { from: "2026-01-01", to: "2026-12-31" },
    ...(chapters ? { chapters } : {}),
  };
}

describe("chat tilt scoring", () => {
  it("detects work in a weekday daytime conversation with work signs", () => {
    const base = utc(2026, 1, 5, 10); // Monday
    const messages = [
      makeMsg(1, "p1", base, "созвон"),
      makeMsg(2, "p2", base + 60, "задача"),
      makeMsg(3, "p1", base + 120, "дедлайн"),
      makeMsg(4, "p2", base + 180, "документ"),
    ];
    const result = analyzeChatTilt(makeInput(messages));
    expect(result.summary.code).toBe("work");
    expect(result.summary.share).toBe(1);
    expect(result.summary.confidenceNote).toBe("примерно, по поведению в чате");
    expect(result.summary.signs).toContain("будни днём");
    expect(result.summary.signs).toContain("слово «созвон»");
    expect(result.conversations[0]?.scores.work).toBe(6);
  });

  it("does not make a conversation work because of the word 'работа' in a joke", () => {
    const base = utc(2026, 1, 5, 10);
    const messages = [makeMsg(1, "p1", base, "работа — это когда смешно))")];
    const result = analyzeChatTilt(makeInput(messages));
    expect(result.conversations[0]?.scores.work).toBe(2);
    expect(result.conversations[0]?.signs.work).toEqual(["будни днём"]);
    expect(result.conversations[0]?.code).toBe("smalltalk");
    expect(result.summary.code).toBe("smalltalk");
  });

  it("requires minScore 4 and minLead 2", () => {
    const base = utc(2026, 1, 5, 10);
    const close = [makeMsg(1, "p1", base, "созвон задача пара лаба зачет")];
    const closeResult = scoreConversation(close, "UTC");
    expect(closeResult.scores.work).toBe(4);
    expect(closeResult.scores.study).toBe(3);
    expect(closeResult.code).toBe("smalltalk");

    const clear = [
      makeMsg(1, "p1", base, "созвон задача дедлайн пара лаба зачет"),
    ];
    const clearResult = scoreConversation(clear, "UTC");
    expect(clearResult.scores.work).toBe(5);
    expect(clearResult.scores.study).toBe(3);
    expect(clearResult.code).toBe("work");
  });

  it("detects friendly, gaming and study conversations", () => {
    const friendlyBase = utc(2026, 1, 3, 20); // Saturday evening
    const friendly = analyzeChatTilt(
      makeInput([
        makeMsg(1, "p1", friendlyBase, "ахаха)) давай"),
        makeMsg(2, "p2", friendlyBase + 60, "", "sticker"),
      ]),
    );
    expect(friendly.summary.code).toBe("friendly");
    expect(friendly.summary.signs).toEqual(
      expect.arrayContaining([
        "вечера и выходные",
        "смех",
        "скобочки",
        "стикеры",
        "приглашения",
      ]),
    );

    const gamingBase = utc(2026, 1, 5, 1);
    const gaming = analyzeChatTilt(
      makeInput([makeMsg(1, "p1", gamingBase, "катка го steam discord")]),
    );
    expect(gaming.summary.code).toBe("gaming");
    expect(gaming.summary.signs).toContain("ночная активность");

    const studyBase = utc(2026, 1, 5, 10);
    const study = analyzeChatTilt(
      makeInput([makeMsg(1, "p1", studyBase, "пара лаба зачет препод")]),
    );
    expect(study.summary.code).toBe("study");
  });

  it("computes message shares and per-chapter shares", () => {
    const workBase = utc(2026, 1, 5, 10);
    const friendlyBase = utc(2026, 1, 3, 20);
    const messages = [
      makeMsg(1, "p1", friendlyBase, "ахаха)) давай"),
      makeMsg(2, "p2", friendlyBase + 60, "", "sticker"),
      makeMsg(3, "p1", workBase, "созвон"),
      makeMsg(4, "p2", workBase + 60, "задача"),
      makeMsg(5, "p1", workBase + 120, "дедлайн"),
      makeMsg(6, "p2", workBase + 180, "документ"),
    ];
    const result = analyzeChatTilt(
      makeInput(messages, "group", [
        { index: 0, period: { from: "2026-01-01", to: "2026-01-04" } },
        { index: 1, period: { from: "2026-01-05", to: "2026-01-31" } },
      ]),
    );
    expect(result.conversations).toHaveLength(2);
    expect(result.shares.work).toBeCloseTo(4 / 6);
    expect(result.shares.friendly).toBeCloseTo(2 / 6);
    expect(result.shares.study).toBe(0);
    expect(result.summary.code).toBe("work");
    expect(result.summary.share).toBeCloseTo(4 / 6);
    expect(result.byChapter[0]?.shares.friendly).toBe(1);
    expect(result.byChapter[0]?.shares.work).toBe(0);
    expect(result.byChapter[1]?.shares.work).toBe(1);
  });

  it("returns smalltalk when nobody reaches the threshold or chat is empty", () => {
    const plain = analyzeChatTilt(
      makeInput([makeMsg(1, "p1", utc(2026, 1, 5, 10), "привет")]),
    );
    expect(plain.summary.code).toBe("smalltalk");
    expect(plain.summary.share).toBe(1);
    expect(plain.summary.signs).toEqual([]);

    const empty = analyzeChatTilt(makeInput([]));
    expect(empty.summary.code).toBe("smalltalk");
    expect(empty.summary.share).toBe(0);
    expect(empty.conversations).toEqual([]);
  });
});
