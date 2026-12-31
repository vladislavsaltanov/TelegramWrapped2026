import { sortedMessages } from "../categories/people/helpers.ts";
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
  scanStory,
} from "../categories/story/index.ts";
import { distinctAuthors } from "../categories/story/scan.ts";
import type { ParsedChatSummary } from "../parser/parseTelegram.ts";
import { buildRecordsLibrary } from "../records/index.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import type { MessageRecord, Pass1Result } from "../shared/pipeline.ts";
import { WordCache } from "../text/cache.ts";
import {
  buildMonthlyTopWords,
  computeYearAuthorActivity,
} from "./monthlyTop.ts";
import { mapParticipants, yearParticipants } from "./participants.ts";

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
  const { participants, idMap } = mapParticipants(
    yearParticipants(summary, year),
    false,
  );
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
  const allSorted = sortedMessages(mappedMessages);
  // Story and people rubrics describe the wrapped year only. Records keep the
  // full export because they resolve reply parents that may sit outside it.
  const sorted = allSorted.filter((message) =>
    message.day.startsWith(`${year}-`),
  );
  const cache = new WordCache();
  const storyScan = scanStory(pass1, sorted, { year, cache });
  const chapters = findChapters(pass1, sorted, {
    year,
    cache,
    scan: storyScan,
  });
  const spikeDay = findSpikeDay(pass1, sorted, {
    year,
    cache,
    scan: storyScan,
  });
  const wordLifecycle = findWordLifecycle(pass1, sorted, {
    year,
    cache,
    scan: storyScan,
  });
  const thenNow = buildThenNow(pass1, sorted, { year, cache });
  const typoOfYear = findTypoOfYear(pass1, sorted, {
    year,
    cache,
    scan: storyScan,
  });
  const wordStats = storyScan.words;
  const favoriteWords = storyScan.favoriteWords;
  const becameBefore = storyScan.becameBeforeFlags;
  const tiltMasks = storyScan.tiltMasks;
  // Release per-day scan structures before the people stages run.
  storyScan.dayStems.clear();
  storyScan.dayStats.clear();
  storyScan.stems.length = 0;
  storyScan.totalStemCounts.length = 0;
  storyScan.surfaces.length = 0;
  storyScan.lifecycleCounts.length = 0;
  storyScan.lifecycleAuthorMasks.length = 0;
  storyScan.lifecycleFirstDay.length = 0;
  storyScan.lifecycleFirstHalf.length = 0;
  storyScan.lifecycleLastMonths.length = 0;
  const period = { from: `${year}-01-01`, to: `${year}-12-31` };
  const peopleInput: PeopleAnalysisInput = {
    messages: sorted,
    participants,
    meta: { chatKind: summary.chat.kind, tz: summary.tz },
    period,
    rng: createRng(seedFrom(`${summary.chat.id ?? ""}|${year}`)),
    cache,
    wordStats,
    favoriteWords,
    becameBefore,
    tiltMasks,
  };
  const riddles = buildPeopleRiddles(peopleInput, { skipUnused: false });
  const tilt = analyzeChatTilt({
    ...peopleInput,
    chapters: chapters.chapters.map((chapter) => ({
      index: chapter.chapterIndex,
      period: chapter.period,
    })),
  });
  const mirror = buildMirror({
    ...peopleInput,
    seedKey: `${summary.chat.id ?? ""}|${year}`,
    conversationTilts: tilt.conversations.map(
      (conversation) => conversation.code,
    ),
  });

  const excludeWords = [
    ...summary.participants.map((participant) => participant.name),
    summary.chat.name,
  ].filter(
    (name): name is string => typeof name === "string" && name.trim() !== "",
  );
  const monthlyTop = buildMonthlyTopWords(allSorted, year, {
    limit: 10,
    excludeWords,
    cache,
  });

  let pairWords: DeckAnalysis["pairWords"] = null;
  let prologueBalance: DeckAnalysis["prologueBalance"] = null;
  if (summary.chat.kind === "dm") {
    const shared = [];
    for (let id = 0; id < wordStats.norms.length; id += 1) {
      const norm = wordStats.norms[id] ?? "";
      if (!norm || storyScan.nameNorms.has(norm)) continue;
      if (distinctAuthors(wordStats.authorMasks[id] ?? 0) < 2) continue;
      shared.push({
        w: wordStats.surfaces[id] || norm,
        c: wordStats.counts[id] ?? 0,
      });
    }
    shared.sort((a, b) => b.c - a.c || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0));
    const personal = participants
      .map((participant) => ({
        participantId: participant.id,
        words: (favoriteWords.get(participant.id) ?? []).slice(0, 5),
      }))
      .filter((entry) => entry.words.length > 0);
    pairWords =
      shared.length > 0 || personal.length > 0
        ? { shared: shared.slice(0, 12), personal }
        : null;

    const activity = computeYearAuthorActivity(sorted, year, cache);
    const two = participants.slice(0, 2);
    const msg0 = activity.msgCounts[two[0]?.id ?? ""] ?? 0;
    const msg1 = activity.msgCounts[two[1]?.id ?? ""] ?? 0;
    const w0 = activity.wordTotals[two[0]?.id ?? ""] ?? 0;
    const w1 = activity.wordTotals[two[1]?.id ?? ""] ?? 0;
    const msgSum = msg0 + msg1;
    const wordSum = w0 + w1;
    const firstPerson = two[0];
    const secondPerson = two[1];
    if (firstPerson && secondPerson && msgSum > 0 && wordSum > 0) {
      prologueBalance = [
        {
          participantId: firstPerson.id,
          msgShare: msg0 / msgSum,
          wordShare: w0 / wordSum,
        },
        {
          participantId: secondPerson.id,
          msgShare: msg1 / msgSum,
          wordShare: w1 / wordSum,
        },
      ];
    }
  }

  const mappedIdSet = new Set(participants.map((p) => p.id));
  const recordsLibrary = buildRecordsLibrary({
    // Full export: records resolve reply parents that may sit outside the year.
    messages: allSorted,
    calls: summary.calls ?? [],
    year,
    mode: summary.chat.kind,
    chatId: summary.chat.id,
    tz: summary.tz,
    monthlyTop,
    mapAuthorId: (id) => (mappedIdSet.has(id) ? id : idMap.get(id)),
  });

  const firstInYear = sorted[0];
  const yearFirstMessage = firstInYear
    ? { day: firstInYear.day, authorId: firstInYear.authorId }
    : null;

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
    monthlyTop,
    pairWords,
    prologueBalance,
    yearFirstMessage,
    recordsLibrary,
  };
}
