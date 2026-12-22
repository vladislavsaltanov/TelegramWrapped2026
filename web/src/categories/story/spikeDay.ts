import type { WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import {
  type DayStemChunk,
  type StoryScan,
  scanStory,
  unpackCount,
} from "./scan.ts";
import {
  daysBetween,
  dayToOrdinal,
  dominantSurface,
  isExcludedName,
  median,
  ordinalToDay,
  resolveYear,
} from "./util.ts";

export interface SpikeDayOptions {
  year?: number;
  names?: Iterable<string>;
  cache?: WordCache;
  scan?: StoryScan;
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

function unusualWordsForDay(
  dayStems: DayStemChunk,
  scan: StoryScan,
): WordCount[] {
  const { stems, totalStemCounts, surfaces, nameNorms, nameStems } = scan;
  let dayTotal = 0;
  for (const packed of dayStems.packed) dayTotal += unpackCount(packed);
  const restTotal = scan.totalEligibleWords - dayTotal;
  const vocabulary = Math.max(1, totalStemCounts.length);
  const scored: Array<{ word: string; count: number; score: number }> = [];
  for (let index = 0; index < dayStems.ids.length; index += 1) {
    const stemId = dayStems.ids[index];
    const packed = dayStems.packed[index];
    if (stemId === undefined || packed === undefined) continue;
    const dayCount = unpackCount(packed);
    const stem = stems[stemId] ?? "";
    const display = dominantSurface(surfaces[stemId]) || stem;
    if (isExcludedName(display, stem, nameNorms, nameStems)) continue;
    const restCount = (totalStemCounts[stemId] ?? 0) - dayCount;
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
  const cache = options.cache ?? new WordCache();
  const windowDays = thresholds.spikeDay.windowDays;
  const minRatio = thresholds.spikeDay.minRatioToMedian;
  const minMessages = thresholds.spikeDay.minMessages;
  const secondMinDistance = thresholds.spikeDay.secondSpikeMinDistanceDays;

  const scan =
    options.scan ??
    scanStory(pass1, messages, { year, names: options.names, cache });
  const { dayStats, totalMessages } = scan;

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
    const dayStems = scan.dayStems.get(scored.day);
    return {
      day: scored.day,
      msgCount: scored.count,
      participantIds,
      unusualWords:
        dayStems === undefined ? [] : unusualWordsForDay(dayStems, scan),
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
