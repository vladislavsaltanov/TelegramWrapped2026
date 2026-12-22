import type { TiltCode, TiltSummary } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord } from "../../shared/pipeline.ts";
import {
  createHourClock,
  rawNormalizedTokens,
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

const PAR_FORMS = new Set(["пара", "пары", "паре", "пару", "парой", "парах"]);

const INVITATION_WORDS = new Set([
  "давай",
  "давайте",
  "пошли",
  "пойдем",
  "приглашаю",
  "встретимся",
  "сходим",
]);

const LAUGHTER_WORDS = new Set([
  "лол",
  "ржу",
  "ору",
  "смешно",
  "ахаха",
  "ахах",
  "хаха",
  "хахаха",
]);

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

export function scoreConversation(
  messages: readonly MessageRecord[],
  tz: string,
  avgConversationMsgs?: number,
): TiltScores {
  const scores = emptyScores();
  const signs = emptySigns();
  if (messages.length === 0) {
    return { scores, signs, code: "smalltalk" };
  }
  const add = (code: TiltCode, points: number, sign: string) => {
    if (signs[code].includes(sign)) return;
    signs[code].push(sign);
    scores[code] += points;
  };

  const hourOf = createHourClock(tz);
  let weekdayDay = 0;
  let eveningWeekend = 0;
  let night = 0;
  const workKeywords = new Set<string>();
  const studyKeywords = new Set<string>();
  const gamingKeywords = new Set<string>();
  const months = new Set<string>();
  let laughter = false;
  let parentheses = false;
  let stickers = false;
  let circles = false;
  let invitations = false;

  for (const message of messages) {
    const hour = hourOf(message.timestampSec);
    const weekday = weekdayOfDay(message.day);
    const isWeekend = weekday === 0 || weekday === 6;
    if (weekday >= 1 && weekday <= 5 && hour >= 9 && hour < 18) weekdayDay += 1;
    if (isWeekend || hour >= 18 || hour < 6) eveningWeekend += 1;
    if (hour >= 0 && hour < 5) night += 1;
    months.add(message.day.slice(5, 7));
    if (message.mediaType === "sticker") stickers = true;
    if (message.mediaType === "video_message") circles = true;
    if (message.text.includes("(") || message.text.includes(")")) {
      parentheses = true;
    }
    if (message.text.includes("))")) laughter = true;

    for (const token of rawNormalizedTokens(message.text)) {
      if (
        token.startsWith("созвон") ||
        token.startsWith("задач") ||
        token.startsWith("дедлайн") ||
        token.startsWith("документ") ||
        token === "docs" ||
        token === "github" ||
        token === "zoom"
      ) {
        let canonical = token;
        if (token.startsWith("созвон")) canonical = "созвон";
        else if (token.startsWith("задач")) canonical = "задача";
        else if (token.startsWith("дедлайн")) canonical = "дедлайн";
        else if (token.startsWith("документ")) canonical = "документы";
        else if (token === "docs") canonical = "Docs";
        else if (token === "github") canonical = "GitHub";
        else if (token === "zoom") canonical = "Zoom";
        workKeywords.add(canonical);
      }
      if (
        PAR_FORMS.has(token) ||
        token.startsWith("лаб") ||
        token.startsWith("зачет") ||
        token.startsWith("препод")
      ) {
        let canonical = token;
        if (PAR_FORMS.has(token)) canonical = "пара";
        else if (token.startsWith("лаб")) canonical = "лаба";
        else if (token.startsWith("зачет")) canonical = "зачёт";
        else if (token.startsWith("препод")) canonical = "препод";
        studyKeywords.add(canonical);
      }
      if (
        token.startsWith("катк") ||
        token === "го" ||
        token === "steam" ||
        token === "discord"
      ) {
        let canonical = token;
        if (token.startsWith("катк")) canonical = "катка";
        else if (token === "го") canonical = "го";
        else if (token === "steam") canonical = "Steam";
        else if (token === "discord") canonical = "Discord";
        gamingKeywords.add(canonical);
      }
      if (LAUGHTER_WORDS.has(token)) laughter = true;
      if (INVITATION_WORDS.has(token)) invitations = true;
    }
  }

  const total = messages.length;
  if (weekdayDay / total >= 0.5) add("work", 2, "будни днём");
  for (const keyword of [...workKeywords].sort()) {
    add("work", 1, `слово «${keyword}»`);
  }

  for (const keyword of [...studyKeywords].sort()) {
    add("study", 1, `слово «${keyword}»`);
  }
  if (avgConversationMsgs !== undefined) {
    const spikeThreshold = Math.max(5, avgConversationMsgs * 2);
    if (total >= spikeThreshold) {
      if (months.has("01")) add("study", 2, "всплеск в январе");
      if (months.has("06")) add("study", 2, "всплеск в июне");
    }
  }

  if (eveningWeekend / total >= 0.5) {
    add("friendly", 2, "вечера и выходные");
  }
  if (laughter) add("friendly", 1, "смех");
  if (parentheses) add("friendly", 1, "скобочки");
  if (stickers) add("friendly", 1, "стикеры");
  if (circles) add("friendly", 1, "кружочки");
  if (invitations) add("friendly", 1, "приглашения");

  for (const keyword of [...gamingKeywords].sort()) {
    add("gaming", 1, `слово «${keyword}»`);
  }
  if (night / total >= 0.25) add("gaming", 2, "ночная активность");

  return { scores, signs, code: classifyScores(scores) };
}

function emptyShares(): Record<TiltCode, number> {
  return { work: 0, study: 0, friendly: 0, gaming: 0, smalltalk: 0 };
}

function computeConversations(
  messages: readonly MessageRecord[],
  tz: string,
): {
  shares: Record<TiltCode, number>;
  conversations: TiltConversationResult[];
} {
  const shares = emptyShares();
  const conversations: TiltConversationResult[] = [];
  const total = messages.length;
  if (total === 0) return { shares, conversations };
  const groups = splitConversations(messages);
  const avg = total / groups.length;
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (!group || group.length === 0) continue;
    const result = scoreConversation(group, tz, avg);
    const first = group[0];
    const last = group[group.length - 1];
    conversations.push({
      index,
      fromTs: first?.timestampSec ?? 0,
      toTs: last?.timestampSec ?? 0,
      msgCount: group.length,
      scores: result.scores,
      signs: result.signs,
      code: result.code,
    });
    shares[result.code] += group.length / total;
  }
  return { shares, conversations };
}

export function analyzeChatTilt(input: TiltInput): ChatTiltResult {
  const { messages, meta } = input;
  const { shares, conversations } = computeConversations(messages, meta.tz);

  let summaryCode: TiltCode = "smalltalk";
  if (messages.length > 0) {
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
    share: shares[summaryCode],
    signs: summarySigns.map((sign) => truncate(sign, 100)),
    confidenceNote: TILT_CONFIDENCE_NOTE,
  };

  const byChapter: TiltChapterShares[] = [];
  for (const chapter of input.chapters ?? []) {
    const chapterMessages = messages.filter(
      (message) =>
        message.day >= chapter.period.from && message.day <= chapter.period.to,
    );
    const result = computeConversations(chapterMessages, meta.tz);
    byChapter.push({ index: chapter.index, shares: result.shares });
  }

  return { summary, shares, conversations, byChapter };
}
