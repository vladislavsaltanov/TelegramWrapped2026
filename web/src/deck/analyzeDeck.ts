import {
  analyzeChatTilt,
  buildMirror,
  buildPeopleRiddles,
  type PeopleAnalysisInput,
} from "../categories/people/index.ts";
import {
  buildThenNow,
  findChapters,
  findSpikeDay,
  findTypoOfYear,
  findWordLifecycle,
} from "../categories/story/index.ts";
import type { ParsedChatSummary } from "../parser/parseTelegram.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import type { MessageRecord, Pass1Result } from "../shared/pipeline.ts";
import { WordCache } from "../text/cache.ts";
import { mapParticipants } from "./participants.ts";

function pickYear(aggregates: ParsedChatSummary["aggregates"]): number {
  let bestYear = 2026;
  let bestCount = -1;
  for (const [key, value] of Object.entries(aggregates.years)) {
    const year = Number(key);
    if (!Number.isFinite(year)) continue;
    if (
      value.msgCount > bestCount ||
      (value.msgCount === bestCount && year > bestYear)
    ) {
      bestYear = year;
      bestCount = value.msgCount;
    }
  }
  return bestYear;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFrom(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Runs story and people analysis on pass-1 message records. */
export function buildDeckAnalysis(
  summary: ParsedChatSummary,
  messages: readonly MessageRecord[],
): DeckAnalysis {
  const aggregates = summary.aggregates;
  const year = pickYear(aggregates);
  const { participants, idMap } = mapParticipants(summary.participants, false);
  for (const message of messages) {
    const mapped = idMap.get(message.authorId);
    if (mapped !== undefined) {
      (message as { authorId: string }).authorId = mapped;
    }
  }
  const mappedMessages = messages as MessageRecord[];
  const pass1: Pass1Result = {
    meta: {
      chatId: summary.chat.id,
      chatName: summary.chat.name,
      chatType: summary.chat.type,
      chatKind: summary.chat.kind,
      tz: summary.tz,
      meId: summary.meId,
      firstMessageDay: summary.firstMessageDay,
      lastMessageDay: summary.lastMessageDay,
    },
    aggregates,
  };
  const cache = new WordCache();
  const chapters = findChapters(pass1, mappedMessages, { year, cache });
  const spikeDay = findSpikeDay(pass1, mappedMessages, { year, cache });
  const wordLifecycle = findWordLifecycle(pass1, mappedMessages, {
    year,
    cache,
  });
  const thenNow = buildThenNow(pass1, mappedMessages, { year, cache });
  const typoOfYear = findTypoOfYear(pass1, mappedMessages, { year, cache });
  const period = { from: `${year}-01-01`, to: `${year}-12-31` };
  const peopleInput: PeopleAnalysisInput = {
    messages: mappedMessages,
    participants,
    meta: { chatKind: summary.chat.kind, tz: summary.tz },
    period,
    rng: createRng(seedFrom(`${summary.chat.id ?? ""}|${year}`)),
  };
  const riddles = buildPeopleRiddles(peopleInput);
  const tilt = analyzeChatTilt({
    ...peopleInput,
    chapters: chapters.chapters.map((chapter) => ({
      index: chapter.chapterIndex,
      period: chapter.period,
    })),
  });
  const mirror = buildMirror(peopleInput);
  return {
    year,
    chapters,
    spikeDay,
    wordLifecycle,
    thenNow,
    typoOfYear,
    riddles,
    tilt,
    mirror,
  };
}
