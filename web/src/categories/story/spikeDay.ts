import type { WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { analyzeText } from "../../text/analyze.ts";
import { WordCache } from "../../text/cache.ts";
import {
  addNameTokens,
  daysBetween,
  dayToOrdinal,
  dominantSurface,
  isExcludedName,
  isInPeriod,
  median,
  ordinalToDay,
  resolveYear,
  yearPeriod,
} from "./util.ts";
import { eligibleSurfaceTokens } from "./words.ts";

export interface SpikeDayOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
}

export interface SpikeInfo {
  day: string | null;
  msgCount: number;
  participantIds: string[];
  unusualWords: WordCount[];
  ratio: number;
  isFallback: boolean;
}

export interface SpikeDayResult extends SpikeInfo {
  secondSpike: SpikeInfo | null;
}

const UNUSUAL_WORDS_LIMIT = 3;
const PRIOR_ALPHA = 0.5;

interface DayStat {
  count: number;
  authors: Map<string, number>;
  stems: Map<string, number>;
}

function increment(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function unusualWordsForDay(
  dayStat: DayStat,
  totalStemCounts: ReadonlyMap<string, number>,
  totalEligibleWords: number,
  surfaceByStem: ReadonlyMap<string, ReadonlyMap<string, number>>,
  nameNorms: ReadonlySet<string>,
  nameStems: ReadonlySet<string>,
): WordCount[] {
  let dayTotal = 0;
  for (const count of dayStat.stems.values()) dayTotal += count;
  const restTotal = totalEligibleWords - dayTotal;
  const vocabulary = Math.max(1, totalStemCounts.size);
  const scored: Array<{ word: string; count: number; score: number }> = [];
  for (const [stem, dayCount] of dayStat.stems) {
    const display = dominantSurface(surfaceByStem.get(stem)) || stem;
    if (isExcludedName(display, stem, nameNorms, nameStems)) continue;
    const restCount = (totalStemCounts.get(stem) ?? 0) - dayCount;
    const pDay =
      (dayCount + PRIOR_ALPHA) / (dayTotal + PRIOR_ALPHA * vocabulary);
    const pRest =
      (restCount + PRIOR_ALPHA) / (restTotal + PRIOR_ALPHA * vocabulary);
    const score = Math.log(pDay) - Math.log(pRest);
    if (score <= 0) continue;
    scored.push({ word: display, count: dayCount, score });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.count - a.count ||
      (a.word < b.word ? -1 : a.word > b.word ? 1 : 0),
  );
  return scored
    .slice(0, UNUSUAL_WORDS_LIMIT)
    .map(({ word, count }) => ({ w: word, c: count }));
}

export function findSpikeDay(
  pass1: Pass1Result,
  messages: Iterable<MessageRecord>,
  options: SpikeDayOptions = {},
): SpikeDayResult {
  const year = resolveYear(pass1, options.year);
  const period = yearPeriod(year);
  const cache = options.cache ?? new WordCache();
  const windowDays = thresholds.spikeDay.windowDays;
  const minRatio = thresholds.spikeDay.minRatioToMedian;
  const minMessages = thresholds.spikeDay.minMessages;
  const secondMinDistance = thresholds.spikeDay.secondSpikeMinDistanceDays;

  const dayStats = new Map<string, DayStat>();
  const totalStemCounts = new Map<string, number>();
  const surfaceByStem = new Map<string, Map<string, number>>();
  const nameNorms = new Set<string>();
  const nameStems = new Set<string>();
  addNameTokens(pass1.meta.chatName, nameNorms, nameStems);
  for (const name of options.names ?? []) {
    addNameTokens(name, nameNorms, nameStems);
  }
  let totalEligibleWords = 0;
  let totalMessages = 0;

  for (const message of messages) {
    if (!isInPeriod(message.day, period)) continue;
    totalMessages += 1;
    addNameTokens(message.authorName, nameNorms, nameStems);
    let dayStat = dayStats.get(message.day);
    if (dayStat === undefined) {
      dayStat = { count: 0, authors: new Map(), stems: new Map() };
      dayStats.set(message.day, dayStat);
    }
    dayStat.count += 1;
    increment(dayStat.authors, message.authorId);
    for (const stem of analyzeText(message.text, { stem: true })) {
      increment(dayStat.stems, stem);
      increment(totalStemCounts, stem);
      totalEligibleWords += 1;
    }
    for (const token of eligibleSurfaceTokens(message.text, cache)) {
      let surfaces = surfaceByStem.get(token.stem);
      if (surfaces === undefined) {
        surfaces = new Map();
        surfaceByStem.set(token.stem, surfaces);
      }
      increment(surfaces, token.raw);
    }
  }

  if (totalMessages === 0) {
    return {
      day: null,
      msgCount: 0,
      participantIds: [],
      unusualWords: [],
      ratio: 0,
      isFallback: true,
      secondSpike: null,
    };
  }

  const halfBefore = Math.floor(windowDays / 2);
  const halfAfter = windowDays - halfBefore;
  const scoredDays: Array<{
    day: string;
    count: number;
    medianNeighbors: number;
    ratio: number;
    qualified: boolean;
  }> = [];
  for (const [day, stat] of dayStats) {
    const ordinal = dayToOrdinal(day);
    const neighbors: number[] = [];
    for (let offset = halfBefore; offset >= 1; offset -= 1) {
      neighbors.push(dayStats.get(ordinalToDay(ordinal - offset))?.count ?? 0);
    }
    for (let offset = 1; offset <= halfAfter; offset += 1) {
      neighbors.push(dayStats.get(ordinalToDay(ordinal + offset))?.count ?? 0);
    }
    const med = median(neighbors) ?? 0;
    const effectiveMedian = Math.max(med, 1);
    const ratio = stat.count / effectiveMedian;
    const qualified =
      stat.count >= minMessages && stat.count >= minRatio * effectiveMedian;
    scoredDays.push({
      day,
      count: stat.count,
      medianNeighbors: med,
      ratio,
      qualified,
    });
  }

  const qualified = scoredDays
    .filter((item) => item.qualified)
    .sort(
      (a, b) =>
        b.ratio - a.ratio ||
        b.count - a.count ||
        (a.day < b.day ? -1 : a.day > b.day ? 1 : 0),
    );
  const loudest = [...scoredDays].sort(
    (a, b) => b.count - a.count || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0),
  );

  const primaryScored = qualified[0] ?? loudest[0];
  if (primaryScored === undefined) {
    return {
      day: null,
      msgCount: 0,
      participantIds: [],
      unusualWords: [],
      ratio: 0,
      isFallback: true,
      secondSpike: null,
    };
  }
  const primaryIsFallback = qualified.length === 0;

  const buildInfo = (
    scored: (typeof scoredDays)[number],
    isFallback: boolean,
  ): SpikeInfo => {
    const stat = dayStats.get(scored.day);
    const participantIds: string[] = [];
    if (stat !== undefined) {
      participantIds.push(
        ...[...stat.authors.entries()]
          .sort(
            ([aId, aCount], [bId, bCount]) =>
              bCount - aCount || (aId < bId ? -1 : aId > bId ? 1 : 0),
          )
          .map(([authorId]) => authorId),
      );
    }
    return {
      day: scored.day,
      msgCount: scored.count,
      participantIds,
      unusualWords:
        stat === undefined
          ? []
          : unusualWordsForDay(
              stat,
              totalStemCounts,
              totalEligibleWords,
              surfaceByStem,
              nameNorms,
              nameStems,
            ),
      ratio: scored.ratio,
      isFallback,
    };
  };

  const primary = buildInfo(primaryScored, primaryIsFallback);
  let secondScored: (typeof scoredDays)[number] | null = null;
  if (!primaryIsFallback && primary.day !== null) {
    for (const candidate of qualified) {
      if (candidate.day === primary.day) continue;
      if (
        Math.abs(daysBetween(primary.day, candidate.day)) >= secondMinDistance
      ) {
        secondScored = candidate;
        break;
      }
    }
  }
  return {
    ...primary,
    secondSpike: secondScored === null ? null : buildInfo(secondScored, false),
  };
}
