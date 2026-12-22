import type {
  EmojiCount,
  WindowSnapshot,
  WordCount,
} from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import { extractEmoji } from "../../text/emoji.ts";
import {
  addDays,
  addNameTokens,
  dominantSurface,
  firstDayOfMonth,
  isExcludedName,
  isInPeriod,
  LocalHourResolver,
  median,
  monthEndExclusive,
  resolveYear,
  yearPeriod,
} from "./util.ts";
import { eligibleSurfaceTokens } from "./words.ts";

export interface ThenNowOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
  emojiLimit?: number;
  wordsLimit?: number;
}

export interface ThenNowResult {
  before: WindowSnapshot;
  after: WindowSnapshot;
}

interface WindowAcc {
  count: number;
  hourHist: number[];
  lengths: number[];
  emoji: Map<string, number>;
  words: Map<string, number>;
  surfaces: Map<string, Map<string, number>>;
  authors: Set<string>;
}

function createWindowAcc(): WindowAcc {
  return {
    count: 0,
    hourHist: new Array<number>(24).fill(0),
    lengths: [],
    emoji: new Map(),
    words: new Map(),
    surfaces: new Map(),
    authors: new Set(),
  };
}

function increment(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function addMessageToWindow(
  acc: WindowAcc,
  message: MessageRecord,
  hourResolver: LocalHourResolver,
  cache: WordCache,
): void {
  acc.count += 1;
  const hour = hourResolver.hour(message.timestampSec);
  acc.hourHist[hour] = (acc.hourHist[hour] ?? 0) + 1;
  acc.lengths.push([...message.text].length);
  acc.authors.add(message.authorId);
  for (const emoji of extractEmoji(message.text)) {
    increment(acc.emoji, emoji);
  }
  for (const token of eligibleSurfaceTokens(message.text, cache)) {
    increment(acc.words, token.stem);
    let surfaces = acc.surfaces.get(token.stem);
    if (surfaces === undefined) {
      surfaces = new Map();
      acc.surfaces.set(token.stem, surfaces);
    }
    increment(surfaces, token.raw);
  }
}

function buildSnapshot(
  acc: WindowAcc,
  emojiLimit: number,
  wordsLimit: number,
  nameNorms: ReadonlySet<string>,
  nameStems: ReadonlySet<string>,
): WindowSnapshot {
  let peakHour: number | null = null;
  let peakCount = 0;
  for (let hour = 0; hour < acc.hourHist.length; hour += 1) {
    const count = acc.hourHist[hour] ?? 0;
    if (count > peakCount) {
      peakCount = count;
      peakHour = hour;
    }
  }
  const topEmoji: EmojiCount[] = [...acc.emoji.entries()]
    .map(([e, c]) => ({ e, c }))
    .sort((a, b) => b.c - a.c || (a.e < b.e ? -1 : a.e > b.e ? 1 : 0))
    .slice(0, emojiLimit);

  const wordCandidates: WordCount[] = [];
  for (const [stem, count] of acc.words) {
    const word = dominantSurface(acc.surfaces.get(stem)) || stem;
    if (isExcludedName(word, stem, nameNorms, nameStems)) continue;
    wordCandidates.push({ w: word, c: count });
  }
  wordCandidates.sort(
    (a, b) => b.c - a.c || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0),
  );

  return {
    peakHour,
    medianLength: median(acc.lengths),
    topEmoji,
    topWords: wordCandidates.slice(0, wordsLimit),
    activePeople: acc.authors.size,
  };
}

/**
 * CATEGORIES_SPEC §6.5: first and last 2 months of the year (peak hour,
 * median length, top emoji/words, active people). Returns null if either
 * window has fewer than 100 messages.
 */
export function buildThenNow(
  pass1: Pass1Result,
  messages: Iterable<MessageRecord>,
  options: ThenNowOptions = {},
): ThenNowResult | null {
  const year = resolveYear(pass1, options.year);
  const period = yearPeriod(year);
  const cache = options.cache ?? new WordCache();
  const cfg = thresholds.thenNow;
  const windowMonths = Math.min(6, Math.max(1, cfg.windowMonths));
  const beforeFrom = period.from;
  const beforeTo = addDays(monthEndExclusive(year, windowMonths), -1);
  const afterFrom = firstDayOfMonth(year, 12 - windowMonths + 1);
  const afterTo = period.to;
  const beforeWindow = { from: beforeFrom, to: beforeTo };
  const afterWindow = { from: afterFrom, to: afterTo };
  const emojiLimit = options.emojiLimit ?? 5;
  const wordsLimit = options.wordsLimit ?? 5;

  const beforeAcc = createWindowAcc();
  const afterAcc = createWindowAcc();
  const hourResolver = new LocalHourResolver(pass1.meta.tz);
  const items = Array.isArray(messages) ? messages : Array.from(messages);
  let beforeCount = 0;
  let afterCount = 0;
  for (const message of items) {
    if (!isInPeriod(message.day, period)) continue;
    if (isInPeriod(message.day, beforeWindow)) beforeCount += 1;
    if (isInPeriod(message.day, afterWindow)) afterCount += 1;
  }
  if (
    beforeCount < cfg.minMessagesPerWindow ||
    afterCount < cfg.minMessagesPerWindow
  ) {
    return null;
  }
  const nameNorms = new Set<string>();
  const nameStems = new Set<string>();
  addNameTokens(pass1.meta.chatName, nameNorms, nameStems);
  for (const name of options.names ?? []) {
    addNameTokens(name, nameNorms, nameStems);
  }

  for (const message of items) {
    if (!isInPeriod(message.day, period)) continue;
    addNameTokens(message.authorName, nameNorms, nameStems);
    if (isInPeriod(message.day, beforeWindow)) {
      addMessageToWindow(beforeAcc, message, hourResolver, cache);
    }
    if (isInPeriod(message.day, afterWindow)) {
      addMessageToWindow(afterAcc, message, hourResolver, cache);
    }
  }

  return {
    before: buildSnapshot(
      beforeAcc,
      emojiLimit,
      wordsLimit,
      nameNorms,
      nameStems,
    ),
    after: buildSnapshot(
      afterAcc,
      emojiLimit,
      wordsLimit,
      nameNorms,
      nameStems,
    ),
  };
}
