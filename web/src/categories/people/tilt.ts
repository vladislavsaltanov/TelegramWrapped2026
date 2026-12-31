import type { TiltCode, TiltSummary } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord } from "../../shared/pipeline.ts";
import type { WordCache } from "../../text/cache.ts";
import {
  TILT_INVITE_BIT,
  TILT_KEYWORD_ENTRIES,
  TILT_LAUGH_BIT,
  tiltTokenBits,
} from "../../text/tiltKeywords.ts";
import {
  createHourClock,
  forEachRawNormalizedToken,
  sortedMessages,
  truncate,
  weekdayOfDay,
} from "./helpers.ts";
import { TILT_CODES, TILT_CONFIDENCE_NOTE, tiltLabels } from "./labels.ts";
import type { TiltInput } from "./types.ts";

export interface TiltScores {
  scores: Record<TiltCode, number>;
  signs: Record<TiltCode, string[]>;
  code: TiltCode;
}

export interface TiltConversationResult extends TiltScores {
  index: number;
  fromTs: number;
  toTs: number;
  msgCount: number;
}

export interface TiltChapterShares {
  index: number;
  shares: Record<TiltCode, number>;
}

export interface ChatTiltResult {
  summary: TiltSummary;
  shares: Record<TiltCode, number>;
  conversations: TiltConversationResult[];
  byChapter: TiltChapterShares[];
}

function emptyScores(): Record<TiltCode, number> {
  return { work: 0, study: 0, friendly: 0, gaming: 0, smalltalk: 0 };
}

function emptySigns(): Record<TiltCode, string[]> {
  return { work: [], study: [], friendly: [], gaming: [], smalltalk: [] };
}

export function splitConversations(
  messages: readonly MessageRecord[],
): MessageRecord[][] {
  const sorted = sortedMessages(messages);
  const gapSec = thresholds.common.sessionGapHours * 3600;
  const conversations: MessageRecord[][] = [];
  let current: MessageRecord[] = [];
  let previousTs: number | null = null;
  for (const message of sorted) {
    if (previousTs !== null && message.timestampSec - previousTs > gapSec) {
      if (current.length > 0) conversations.push(current);
      current = [];
    }
    current.push(message);
    previousTs = message.timestampSec;
  }
  if (current.length > 0) conversations.push(current);
  return conversations;
}

function classifyScores(scores: Record<TiltCode, number>): TiltCode {
  const order: TiltCode[] = ["work", "study", "friendly", "gaming"];
  let topCode: TiltCode = "smalltalk";
  let topScore = -1;
  for (const code of order) {
    const score = scores[code];
    if (score > topScore) {
      topScore = score;
      topCode = code;
    }
  }
  let secondScore = 0;
  for (const code of order) {
    if (code === topCode) continue;
    const score = scores[code];
    if (score > secondScore) secondScore = score;
  }
  if (
    topCode !== "smalltalk" &&
    topScore >= thresholds.chatTilt.minScore &&
    topScore - secondScore >= thresholds.chatTilt.minLead
  ) {
    return topCode;
  }
  return "smalltalk";
}
interface TiltAccumulator {
  total: number;
  firstTs: number | null;
  lastTs: number | null;
  weekdayDay: number;
  eveningWeekend: number;
  night: number;
  workKeywords: Set<string>;
  studyKeywords: Set<string>;
  gamingKeywords: Set<string>;
  months: Set<string>;
  laughter: boolean;
  parentheses: boolean;
  stickers: boolean;
  circles: boolean;
  invitations: boolean;
}

function createTiltAccumulator(): TiltAccumulator {
  return {
    total: 0,
    firstTs: null,
    lastTs: null,
    weekdayDay: 0,
    eveningWeekend: 0,
    night: 0,
    workKeywords: new Set(),
    studyKeywords: new Set(),
    gamingKeywords: new Set(),
    months: new Set(),
    laughter: false,
    parentheses: false,
    stickers: false,
    circles: false,
    invitations: false,
  };
}

function addMaskToAccumulators(
  accs: readonly TiltAccumulator[],
  mask: number,
): void {
  if (mask === 0) return;
  const hasLaughter = (mask & TILT_LAUGH_BIT) !== 0;
  const hasInvitation = (mask & TILT_INVITE_BIT) !== 0;
  for (const entry of TILT_KEYWORD_ENTRIES) {
    if ((mask & entry.bit) === 0) continue;
    for (const acc of accs) {
      if (entry.group === "work") acc.workKeywords.add(entry.canonical);
      else if (entry.group === "study") acc.studyKeywords.add(entry.canonical);
      else acc.gamingKeywords.add(entry.canonical);
    }
  }
  if (!hasLaughter && !hasInvitation) return;
  for (const acc of accs) {
    if (hasLaughter) acc.laughter = true;
    if (hasInvitation) acc.invitations = true;
  }
}

function addMessageToAccumulators(
  accs: readonly TiltAccumulator[],
  message: MessageRecord,
  hourOf: (timestampSec: number) => number,
  cache?: WordCache,
  tiltMask?: number,
): void {
  const hour = hourOf(message.timestampSec);
  const weekday = weekdayOfDay(message.day);
  const isWeekend = weekday === 0 || weekday === 6;
  const isWeekdayDay = weekday >= 1 && weekday <= 5 && hour >= 9 && hour < 18;
  const isEveningWeekend = isWeekend || hour >= 18 || hour < 6;
  const isNight = hour >= 0 && hour < 5;
  const month = message.day.slice(5, 7);
  const isSticker = message.mediaType === "sticker";
  const isCircle = message.mediaType === "video_message";
  const hasParentheses =
    message.text.includes("(") || message.text.includes(")");
  const hasLaughter =
    message.text.includes("))") ||
    (tiltMask !== undefined && (tiltMask & TILT_LAUGH_BIT) !== 0);

  for (const acc of accs) {
    acc.total += 1;
    if (acc.firstTs === null) acc.firstTs = message.timestampSec;
    acc.lastTs = message.timestampSec;
    if (isWeekdayDay) acc.weekdayDay += 1;
    if (isEveningWeekend) acc.eveningWeekend += 1;
    if (isNight) acc.night += 1;
    acc.months.add(month);
    if (isSticker) acc.stickers = true;
    if (isCircle) acc.circles = true;
    if (hasParentheses) acc.parentheses = true;
    if (hasLaughter) acc.laughter = true;
  }

  if (tiltMask !== undefined) {
    addMaskToAccumulators(accs, tiltMask);
    return;
  }
  forEachRawNormalizedToken(message.text, cache, (token) => {
    addMaskToAccumulators(accs, tiltTokenBits(token));
  });
}

function scoreAccumulator(
  acc: TiltAccumulator,
  avgConversationMsgs?: number,
): TiltScores {
  const scores = emptyScores();
  const signs = emptySigns();
  if (acc.total === 0) {
    return { scores, signs, code: "smalltalk" };
  }
  const add = (code: TiltCode, points: number, sign: string) => {
    if (signs[code].includes(sign)) return;
    signs[code].push(sign);
    scores[code] += points;
  };
  const total = acc.total;
  if (acc.weekdayDay / total >= 0.5) add("work", 2, "будни днём");
  for (const keyword of [...acc.workKeywords].sort()) {
    add("work", 1, `слово «${keyword}»`);
  }
  for (const keyword of [...acc.studyKeywords].sort()) {
    add("study", 1, `слово «${keyword}»`);
  }
  if (avgConversationMsgs !== undefined) {
    const spikeThreshold = Math.max(5, avgConversationMsgs * 2);
    if (total >= spikeThreshold) {
      if (acc.months.has("01")) add("study", 2, "всплеск в январе");
      if (acc.months.has("06")) add("study", 2, "всплеск в июне");
    }
  }
  if (acc.eveningWeekend / total >= 0.5) {
    add("friendly", 2, "вечера и выходные");
  }
  if (acc.laughter) add("friendly", 1, "смех");
  if (acc.parentheses) add("friendly", 1, "скобочки");
  if (acc.stickers) add("friendly", 1, "стикеры");
  if (acc.circles) add("friendly", 1, "кружочки");
  if (acc.invitations) add("friendly", 1, "приглашения");
  for (const keyword of [...acc.gamingKeywords].sort()) {
    add("gaming", 1, `слово «${keyword}»`);
  }
  if (acc.night / total >= 0.25) add("gaming", 2, "ночная активность");
  return { scores, signs, code: classifyScores(scores) };
}

export function scoreConversation(
  messages: readonly MessageRecord[],
  tz: string,
  avgConversationMsgs?: number,
  cache?: WordCache,
  hourOf: (timestampSec: number) => number = createHourClock(tz),
): TiltScores {
  const acc = createTiltAccumulator();
  for (const message of messages) {
    addMessageToAccumulators([acc], message, hourOf, cache);
  }
  return scoreAccumulator(acc, avgConversationMsgs);
}

function emptyShares(): Record<TiltCode, number> {
  return { work: 0, study: 0, friendly: 0, gaming: 0, smalltalk: 0 };
}

interface ChapterTiltState {
  index: number;
  period: { from: string; to: string };
  total: number;
  sessions: TiltAccumulator[];
  current: TiltAccumulator | null;
  previousTs: number | null;
}

export function analyzeChatTilt(input: TiltInput): ChatTiltResult {
  const { messages, meta } = input;
  const sorted = sortedMessages(messages);
  const hourOf = createHourClock(meta.tz);
  const gapSec = thresholds.common.sessionGapHours * 3600;
  const mainSessions: TiltAccumulator[] = [];
  let currentMain: TiltAccumulator | null = null;
  let previousMainTs: number | null = null;
  const chapterStates: ChapterTiltState[] = (input.chapters ?? []).map(
    (chapter) => ({
      index: chapter.index,
      period: chapter.period,
      total: 0,
      sessions: [],
      current: null,
      previousTs: null,
    }),
  );

  const masks = input.tiltMasks;
  const useMasks =
    masks !== undefined &&
    sorted === messages &&
    masks.length === sorted.length;
  for (let messageIndex = 0; messageIndex < sorted.length; messageIndex += 1) {
    const message = sorted[messageIndex];
    if (message === undefined) continue;
    if (
      currentMain === null ||
      (previousMainTs !== null &&
        message.timestampSec - previousMainTs > gapSec)
    ) {
      currentMain = createTiltAccumulator();
      mainSessions.push(currentMain);
    }
    previousMainTs = message.timestampSec;

    const targets: TiltAccumulator[] = [currentMain];
    for (const chapter of chapterStates) {
      if (
        message.day < chapter.period.from ||
        message.day > chapter.period.to
      ) {
        continue;
      }
      chapter.total += 1;
      if (
        chapter.current === null ||
        (chapter.previousTs !== null &&
          message.timestampSec - chapter.previousTs > gapSec)
      ) {
        chapter.current = createTiltAccumulator();
        chapter.sessions.push(chapter.current);
      }
      chapter.previousTs = message.timestampSec;
      targets.push(chapter.current);
    }
    addMessageToAccumulators(
      targets,
      message,
      hourOf,
      input.cache,
      useMasks ? masks[messageIndex] : undefined,
    );
  }

  const total = sorted.length;
  const shares = emptyShares();
  const conversations: TiltConversationResult[] = [];
  if (total > 0 && mainSessions.length > 0) {
    const avg = total / mainSessions.length;
    for (let index = 0; index < mainSessions.length; index += 1) {
      const acc = mainSessions[index];
      if (!acc) continue;
      const result = scoreAccumulator(acc, avg);
      conversations.push({
        index,
        fromTs: acc.firstTs ?? 0,
        toTs: acc.lastTs ?? 0,
        msgCount: acc.total,
        scores: result.scores,
        signs: result.signs,
        code: result.code,
      });
      shares[result.code] += acc.total / total;
    }
  }

  let summaryCode: TiltCode = "smalltalk";
  if (total > 0) {
    let bestShare = -1;
    for (const code of TILT_CODES) {
      const share = shares[code];
      if (share > bestShare) {
        bestShare = share;
        summaryCode = code;
      }
    }
  }

  const summarySigns: string[] = [];
  if (summaryCode !== "smalltalk") {
    for (const conversation of conversations) {
      if (conversation.code !== summaryCode) continue;
      for (const sign of conversation.signs[summaryCode]) {
        if (!summarySigns.includes(sign)) summarySigns.push(sign);
        if (summarySigns.length >= 20) break;
      }
      if (summarySigns.length >= 20) break;
    }
  }

  const summary: TiltSummary = {
    code: summaryCode,
    label: tiltLabels[summaryCode],
    share: Math.max(0, Math.min(1, shares[summaryCode])),
    signs: summarySigns.map((sign) => truncate(sign, 100)),
    confidenceNote: TILT_CONFIDENCE_NOTE,
  };

  const byChapter: TiltChapterShares[] = [];
  for (const chapter of chapterStates) {
    const chapterShares = emptyShares();
    if (chapter.total > 0 && chapter.sessions.length > 0) {
      const avg = chapter.total / chapter.sessions.length;
      for (const acc of chapter.sessions) {
        const result = scoreAccumulator(acc, avg);
        chapterShares[result.code] = Math.min(
          1,
          chapterShares[result.code] + acc.total / chapter.total,
        );
      }
    }
    byChapter.push({ index: chapter.index, shares: chapterShares });
  }

  return { summary, shares, conversations, byChapter };
}
