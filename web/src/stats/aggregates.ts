import {
  type Aggregates,
  type ChatKind,
  type EmojiCount,
  thresholds,
  type WordCount,
  type YearAggregates,
} from "@tgwrapped/contracts";
import { WordCache } from "../text/cache.ts";
import { isLaughterWord } from "../text/noise.ts";
import { forEachWord } from "../text/tokenize.ts";
import { compareWeightedWords } from "../text/wordWeight.ts";
import {
  isRecord,
  parseMessageId,
  parseUnixSeconds,
  resolveAuthorId,
} from "./message.ts";
import { extractEmoji, extractMessageText, extractWordText } from "./text.ts";
import { LocalTimeBucketer } from "./time.ts";

const wordCache = new WordCache();

function forEachTopWord(text: string, visit: (token: string) => void): void {
  forEachWord(text, (raw) => {
    const info = wordCache.get(raw);
    if (info.length < thresholds.text.minTopWordLength) return;
    if (thresholds.text.excludeNumericFromTops && info.numeric) return;
    if (info.stop) return;
    if (isLaughterWord(info.norm)) return;
    visit(info.norm);
  });
}

interface YearAccumulator {
  msgCount: number;
  byDay: Map<string, number>;
  hourHist: number[];
  weekdayHist: number[];
  participants: Map<string, number>;
  initiators: Map<string, number>;
  replyLatencies: number[];
  longestGapDays: number;
  topWords: Map<string, number>;
  topEmoji: Map<string, number>;
}

function createYearAccumulator(): YearAccumulator {
  return {
    msgCount: 0,
    byDay: new Map(),
    hourHist: new Array<number>(24).fill(0),
    weekdayHist: new Array<number>(7).fill(0),
    participants: new Map(),
    initiators: new Map(),
    replyLatencies: [],
    longestGapDays: 0,
    topWords: new Map(),
    topEmoji: new Map(),
  };
}

function increment(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function compareCountsDesc<T extends { c: number }>(
  a: T,
  b: T,
  tieKey: (value: T) => string,
): number {
  if (b.c !== a.c) return b.c - a.c;
  const aKey = tieKey(a);
  const bKey = tieKey(b);
  if (aKey < bKey) return -1;
  if (aKey > bKey) return 1;
  return 0;
}

function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left === undefined || right === undefined) return null;
  return (left + right) / 2;
}

function percentileNearestRank(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? null;
}

function maxStreakDays(byDay: Map<string, number>, year: number): number {
  if (byDay.size === 0) return 0;
  const ordinals: number[] = [];
  for (const key of byDay.keys()) {
    const match = /^(\d{2})-(\d{2})$/.exec(key);
    if (!match) continue;
    const month = Number(match[1]);
    const day = Number(match[2]);
    ordinals.push(Date.UTC(year, month - 1, day) / 86_400_000);
  }
  ordinals.sort((a, b) => a - b);
  let best = 0;
  let current = 0;
  let previous: number | undefined;
  for (const ordinal of ordinals) {
    if (previous !== undefined && ordinal === previous + 1) {
      current += 1;
    } else {
      current = 1;
    }
    if (current > best) best = current;
    previous = ordinal;
  }
  return best;
}

function sortedRecord<T>(entries: Iterable<[string, T]>): Record<string, T> {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(sorted);
}

export class MessageAggregator {
  private readonly time: LocalTimeBucketer;
  private readonly years = new Map<string, YearAccumulator>();
  /** Compact id lookup for reply latency joins; no message text is kept. */
  private readonly messageIndex = new Map<
    string,
    { ts: number; author: string }
  >();
  private previousTs: number | null = null;
  private firstTs: number | null = null;
  private firstDay: string | null = null;
  private lastTs: number | null = null;
  private lastDay: string | null = null;

  constructor(tz: string) {
    this.time = new LocalTimeBucketer(tz);
  }

  addMessage(value: unknown): void {
    if (!isRecord(value) || value.type !== "message") return;
    const seconds = parseUnixSeconds(value.date_unixtime);
    if (seconds === null) return;

    const author = resolveAuthorId(value);
    const local = this.time.get(seconds);
    const yearKey = String(local.year);
    let year = this.years.get(yearKey);
    if (year === undefined) {
      year = createYearAccumulator();
      this.years.set(yearKey, year);
    }

    year.msgCount += 1;
    increment(year.byDay, local.monthDay);
    const hourCount = year.hourHist[local.hour] ?? 0;
    year.hourHist[local.hour] = hourCount + 1;
    const weekdayCount = year.weekdayHist[local.weekday] ?? 0;
    year.weekdayHist[local.weekday] = weekdayCount + 1;
    increment(year.participants, author);

    for (const emoji of extractEmoji(extractMessageText(value))) {
      increment(year.topEmoji, emoji);
    }
    forEachTopWord(extractWordText(value), (token) => {
      increment(year.topWords, token);
    });

    const replyTo = parseMessageId(value.reply_to_message_id);
    if (replyTo !== null) {
      const target = this.messageIndex.get(replyTo);
      if (target !== undefined && target.author !== author) {
        const latency = seconds - target.ts;
        if (
          latency >= 0 &&
          latency <= thresholds.common.latencyCapHours * 3600
        ) {
          year.replyLatencies.push(latency);
        }
      }
    }
    const messageId = parseMessageId(value.id);
    if (messageId !== null) {
      this.messageIndex.set(messageId, { ts: seconds, author });
    }

    if (
      this.previousTs === null ||
      seconds - this.previousTs > thresholds.common.sessionGapHours * 3600
    ) {
      increment(year.initiators, author);
    }
    if (this.previousTs !== null && seconds >= this.previousTs) {
      const gapDays = (seconds - this.previousTs) / 86_400;
      if (gapDays > year.longestGapDays) year.longestGapDays = gapDays;
    }
    this.previousTs = seconds;

    if (this.firstTs === null || seconds < this.firstTs) {
      this.firstTs = seconds;
      this.firstDay = local.dayKey;
    }
    if (this.lastTs === null || seconds > this.lastTs) {
      this.lastTs = seconds;
      this.lastDay = local.dayKey;
    }
  }

  finish(chatKind: ChatKind): Aggregates {
    const years: Record<string, YearAggregates> = {};
    const yearEntries = [...this.years.entries()].sort(
      ([a], [b]) => Number(a) - Number(b),
    );
    for (const [yearKey, acc] of yearEntries) {
      const latencies = [...acc.replyLatencies].sort((a, b) => a - b);
      const words: WordCount[] = [...acc.topWords.entries()]
        .map(([w, c]) => ({ w, c }))
        .filter(({ c }) => c >= thresholds.yoy.minWordCount)
        .sort(compareWeightedWords)
        .slice(0, thresholds.yoy.topWordsLimit);
      const emoji: EmojiCount[] = [...acc.topEmoji.entries()]
        .map(([e, c]) => ({ e, c }))
        .sort((a, b) => compareCountsDesc(a, b, (item) => item.e));

      years[yearKey] = {
        msgCount: acc.msgCount,
        activeDays: acc.byDay.size,
        byDay: sortedRecord(acc.byDay.entries()),
        hourHist: [...acc.hourHist],
        weekdayHist: [...acc.weekdayHist],
        participants: Object.fromEntries(
          [...acc.participants.entries()]
            .sort(
              ([aId, aCount], [bId, bCount]) =>
                bCount - aCount || (aId < bId ? -1 : aId > bId ? 1 : 0),
            )
            .map(([id, msgCount]) => [id, { msgCount }]),
        ),
        initiators: Object.fromEntries(
          [...acc.initiators.entries()].sort(
            ([aId, aCount], [bId, bCount]) =>
              bCount - aCount || (aId < bId ? -1 : aId > bId ? 1 : 0),
          ),
        ),
        replyLatency: {
          median: median(latencies),
          p90: percentileNearestRank(latencies, 0.9),
          n: latencies.length,
        },
        longestGapDays: acc.longestGapDays,
        maxStreakDays: maxStreakDays(acc.byDay, Number(yearKey)),
        topWords: words,
        topEmoji: emoji,
      };
    }

    return {
      meta: {
        tz: this.time.tz,
        firstMessageDay: this.firstDay ?? "",
        lastMessageDay: this.lastDay ?? "",
        chatKind,
      },
      years,
    };
  }
}

export interface BuildAggregatesOptions {
  tz: string;
  chatKind: ChatKind;
}

/** Builds yearly aggregates from an iterable of raw Telegram messages. */
export function buildAggregates(
  messages: Iterable<unknown>,
  options: BuildAggregatesOptions,
): Aggregates {
  const aggregator = new MessageAggregator(options.tz);
  for (const message of messages) aggregator.addMessage(message);
  return aggregator.finish(options.chatKind);
}
