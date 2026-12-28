import type { RecordsLibraryItem } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import deckSchema from "../../contracts/schemas/deck.schema.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import {
  createYearContext,
  type RecordsBuildInput,
} from "../src/records/common.ts";
import { buildConversationRecords } from "../src/records/conversationRecords.ts";
import { sanitizeRecordsLibrary } from "../src/records/sanitize.ts";
import { buildTextStyleRecords } from "../src/records/textStyleRecords.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import { scrubStatsCheckpointForHideNames } from "../src/state/scrub.ts";
import {
  type JsonSchema,
  validateAgainstSchema,
} from "./helpers/jsonSchema.ts";

const schemaRoot = deckSchema as unknown as JsonSchema;
const libSchema = (deckSchema.$defs as Record<string, JsonSchema>)
  .recordsLibrary as JsonSchema;

const T0 = Date.parse("2026-03-01T00:00:00Z") / 1000;

function mkMsg(
  id: number,
  ts: number,
  rawId: string,
  text: string,
  replyToId: number | null = null,
): MessageRecord {
  return {
    id,
    timestampSec: ts,
    day: new Date(ts * 1000).toISOString().slice(0, 10),
    authorId: rawId,
    authorName: rawId === "u1" ? "Аня" : "Борис",
    text,
    replyToId,
    mediaType: null,
  };
}

function ctxFor(messages: MessageRecord[], mode: "group" | "dm" = "group") {
  const input: RecordsBuildInput = {
    messages,
    year: 2026,
    mode,
    chatId: "reg-test",
    tz: "UTC",
    mapAuthorId: (raw) =>
      raw === "u1" ? "p1" : raw === "u2" ? "p2" : undefined,
  };
  return createYearContext(input);
}

describe("records library clean-context review regressions (#60)", () => {
  it("computes 12,000-deep reply chain depth in linear time (no O(N^2) freeze) and exact chain length", () => {
    const N = 20_000;
    const rootId = 50_000;
    const messages: MessageRecord[] = [
      mkMsg(rootId, T0, "u1", "корень цепочки"),
    ];
    for (let k = 1; k <= N; k += 1) {
      messages.push(
        mkMsg(rootId + k, T0 + k, "u2", `звено ${k}`, rootId + k - 1),
      );
    }
    const started = performance.now();
    const items = buildConversationRecords(ctxFor(messages));
    const elapsedMs = performance.now() - started;
    expect(elapsedMs).toBeLessThan(1500);
    const thread = items.find((i) => i.num === 23) as RecordsLibraryItem;
    // Exact chain length = root + N replies = N + 1 (no O(N^2) delay).
    expect(thread.value).toBe(N + 1);
  });

  it("does not mix word counts across duplicate/zero ids and ignores replyToId 0", () => {
    const mA = mkMsg(0, T0, "u1", "раз два три четыре"); // id 0, 4 words
    const mB = mkMsg(
      0,
      T0 + 10,
      "u2",
      "один два три четыре пять шесть семь восемь",
    ); // id 0, 8 words
    const replyToZero = mkMsg(5, T0 + 20, "u2", "ответ в никуда", 0);
    const itemsC = buildTextStyleRecords(ctxFor([mA, mB, replyToZero]));
    // Longest by chars is mB (51 chars, 8 words) — check its own row word count = 8, not mA's 4.
    const letter = itemsC.find((i) => i.num === 14) as RecordsLibraryItem;
    const lenB = mB.text.length;
    expect(lenB).toBeGreaterThan(mA.text.length);
    const rowB = letter.rows?.find((r) => r.value === lenB);
    expect(String(rowB?.label)).toContain("8");

    const itemsD = buildConversationRecords(ctxFor([mA, mB, replyToZero]));
    const oldest = itemsD.find((i) => i.num === 24) as RecordsLibraryItem;
    // replyToId 0 must NOT resolve to a fake parent in allById.
    expect(oldest.available).toBe(false);
  });

  it("scrubs recordsLibrary inside hideNames stats checkpoint before IndexedDB write", () => {
    const messages: MessageRecord[] = [];
    const parser = new TelegramStreamParser({
      tz: "UTC",
      onMessageRecord: (r) => messages.push(r),
    });
    parser.write(JSON.stringify(groupFixture));
    const summary = parser.end();
    const analysis = buildDeckAnalysis(summary, messages);
    expect(analysis.recordsLibrary).toBeDefined();

    const names = summary.participants
      .map((p) => p.name)
      .filter((n): n is string => typeof n === "string" && n.trim().length > 1);
    expect(names.length).toBeGreaterThan(0);

    // Plant participant name inside free strings of recordsLibrary.
    const planted = sanitizeRecordsLibrary(
      analysis.recordsLibrary as NonNullable<typeof analysis.recordsLibrary>,
      {
        hideNames: false,
        hideDates: false,
        names: [],
      },
    );
    const victimName = names[0] ?? "";
    if (planted.items[0]) {
      planted.items[0].context = `${victimName} написал в 2026-04-01`;
      planted.items[0].value = victimName;
    }
    analysis.recordsLibrary = planted;

    const scrubbed = scrubStatsCheckpointForHideNames(
      summary.aggregates,
      analysis,
      names,
    );
    const libJson = JSON.stringify(scrubbed.analysis.recordsLibrary);
    expect(libJson).not.toContain(victimName);
    expect(
      validateAgainstSchema(
        scrubbed.analysis.recordsLibrary,
        libSchema,
        schemaRoot,
      ),
    ).toEqual([]);
  });
});
