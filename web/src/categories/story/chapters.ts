import type { ChapterData, WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { analyzeText } from "../../text/analyze.ts";
import { WordCache } from "../../text/cache.ts";
import {
  addDays,
  addNameTokens,
  daysBetween,
  dominantSurface,
  isExcludedName,
  isInPeriod,
  monthsInclusive,
  resolveYear,
  yearPeriod,
} from "./util.ts";
import { eligibleSurfaceTokens } from "./words.ts";

export interface ChaptersOptions {
  year?: number;
  /** Extra names to exclude from chapter titles (participant names are automatic). */
  names?: Iterable<string>;
  cache?: WordCache;
}

export interface ChapterBoundary {
  weekIndex: number;
  day: string;
  score: number;
  wordShift: number;
  activityShift: number;
}

export interface ChaptersResult {
  chapters: ChapterData[];
  isFallback: boolean;
  boundaries: ChapterBoundary[];
}

/** Effect-size floors for a boundary to count as a real break. */
export const MIN_WORD_SHIFT = 0.25;
export const MIN_ACTIVITY_SHIFT = 0.25;
/** ~p = 1e-6 upper tail for chi-square (z for one-sided normal tail). */
const CHI2_SIGNIFICANCE_Z = 4.7534;
/** "Noticeably more frequent in the chapter" log-odds threshold. */
export const MIN_TITLE_LOG_ODDS = 0.5;
const TITLE_PRIOR_ALPHA = 0.5;

const NEUTRAL_NAMES = ["Глава I", "Глава II", "Глава III"];

interface DayStemStat {
  count: number;
  authors: string[];
}

interface DayStat {
  msgCount: number;
  authorCounts: Map<string, number>;
  stems: Map<string, DayStemStat>;
}

interface WeekStat {
  msgCount: number;
  stems: Map<string, number>;
}

interface BoundaryCandidate extends ChapterBoundary {
  weekIndex: number;
  qualified: boolean;
}

interface ChapterStemStat {
  count: number;
  authors: Set<string>;
}

function increment(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function gTest(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): { g: number; df: number } {
  let beforeTotal = 0;
  let afterTotal = 0;
  for (const count of before.values()) beforeTotal += count;
  for (const count of after.values()) afterTotal += count;
  const total = beforeTotal + afterTotal;
  if (beforeTotal === 0 || afterTotal === 0) return { g: 0, df: 0 };
  const keys = new Set<string>([...before.keys(), ...after.keys()]);
  let g = 0;
  let usedKeys = 0;
  for (const key of keys) {
    const cb = before.get(key) ?? 0;
    const ca = after.get(key) ?? 0;
    if (cb + ca === 0) continue;
    usedKeys += 1;
    const expectedBefore = ((cb + ca) * beforeTotal) / total;
    const expectedAfter = ((cb + ca) * afterTotal) / total;
    if (cb > 0) g += 2 * cb * Math.log(cb / expectedBefore);
    if (ca > 0) g += 2 * ca * Math.log(ca / expectedAfter);
  }
  return { g, df: Math.max(1, usedKeys - 1) };
}

function gTestVolumes(before: number, after: number): number {
  const total = before + after;
  if (before === 0 || after === 0) return 0;
  const half = total / 2;
  return (
    2 * (before * Math.log(before / half) + after * Math.log(after / half))
  );
}

function chiSquareCritical(df: number): number {
  if (df <= 0) return Number.POSITIVE_INFINITY;
  const term = 2 / (9 * df);
  const factor = 1 - term + CHI2_SIGNIFICANCE_Z * Math.sqrt(term);
  return df * factor * factor * factor;
}

function createDayStat(): DayStat {
  return { msgCount: 0, authorCounts: new Map(), stems: new Map() };
}

function addStemAuthor(stat: DayStemStat, authorId: string): void {
  if (!stat.authors.includes(authorId)) stat.authors.push(authorId);
}

function tvDistance(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): number {
  let beforeTotal = 0;
  let afterTotal = 0;
  for (const count of before.values()) beforeTotal += count;
  for (const count of after.values()) afterTotal += count;
  if (beforeTotal === 0 && afterTotal === 0) return 0;
  if (beforeTotal === 0 || afterTotal === 0) return 1;
  const keys = new Set<string>([...before.keys(), ...after.keys()]);
  let sum = 0;
  for (const key of keys) {
    const p = (before.get(key) ?? 0) / beforeTotal;
    const q = (after.get(key) ?? 0) / afterTotal;
    sum += Math.abs(p - q);
  }
  return sum / 2;
}

function neutralName(index: number): string {
  return NEUTRAL_NAMES[index] ?? `Глава ${index + 1}`;
}

function compareWordCounts(a: WordCount, b: WordCount): number {
  return b.c - a.c || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0);
}

export function findChapters(
  pass1: Pass1Result,
  messages: Iterable<MessageRecord>,
  options: ChaptersOptions = {},
): ChaptersResult {
  const year = resolveYear(pass1, options.year);
  const period = yearPeriod(year);
  const cache = options.cache ?? new WordCache();
  const minWordCount = thresholds.chapters.minWordCount;
  const minWordAuthors = thresholds.chapters.minWordAuthors;
  const maxTitleStems = thresholds.chapters.maxTitleStems;
  const minEdge = thresholds.chapters.minEdgeDistanceWeeks;
  const minDistance = thresholds.chapters.minBoundaryDistanceWeeks;
  const windowWeeks = thresholds.chapters.boundaryWindowWeeks;
  const minDataMonths = thresholds.chapters.minDataMonths;
  const topLimit = thresholds.deck.desktopTopN;

  const dayStats = new Map<string, DayStat>();
  const surfaceByStem = new Map<string, Map<string, number>>();
  const totalStemCounts = new Map<string, number>();
  const nameNorms = new Set<string>();
  const nameStems = new Set<string>();
  addNameTokens(pass1.meta.chatName, nameNorms, nameStems);
  for (const name of options.names ?? []) {
    addNameTokens(name, nameNorms, nameStems);
  }
  let minDay: string | null = null;
  let maxDay: string | null = null;

  for (const message of messages) {
    if (!isInPeriod(message.day, period)) continue;
    addNameTokens(message.authorName, nameNorms, nameStems);
    if (minDay === null || message.day < minDay) minDay = message.day;
    if (maxDay === null || message.day > maxDay) maxDay = message.day;

    let dayStat = dayStats.get(message.day);
    if (dayStat === undefined) {
      dayStat = createDayStat();
      dayStats.set(message.day, dayStat);
    }
    dayStat.msgCount += 1;
    increment(dayStat.authorCounts, message.authorId);

    // Weekly/chapter stem weights come from the shared analyzeText.
    for (const stem of analyzeText(message.text, { stem: true })) {
      let stemStat = dayStat.stems.get(stem);
      if (stemStat === undefined) {
        stemStat = { count: 0, authors: [] };
        dayStat.stems.set(stem, stemStat);
      }
      stemStat.count += 1;
      addStemAuthor(stemStat, message.authorId);
      increment(totalStemCounts, stem);
    }
    // Display forms as written (never stems).
    for (const token of eligibleSurfaceTokens(message.text, cache)) {
      let surfaces = surfaceByStem.get(token.stem);
      if (surfaces === undefined) {
        surfaces = new Map();
        surfaceByStem.set(token.stem, surfaces);
      }
      increment(surfaces, token.raw);
    }
  }

  const totalDays = daysBetween(period.from, period.to) + 1;
  const totalWeeks = Math.ceil(totalDays / 7);
  const weeks: WeekStat[] = Array.from({ length: totalWeeks }, () => ({
    msgCount: 0,
    stems: new Map<string, number>(),
  }));
  for (const [day, dayStat] of dayStats) {
    const weekIndex = Math.floor(daysBetween(period.from, day) / 7);
    const week = weeks[weekIndex];
    if (week === undefined) continue;
    week.msgCount += dayStat.msgCount;
    for (const [stem, stat] of dayStat.stems) {
      increment(week.stems, stem, stat.count);
    }
  }

  const spanOk =
    minDay !== null &&
    maxDay !== null &&
    monthsInclusive(minDay, maxDay) >= minDataMonths;

  const candidates: BoundaryCandidate[] = [];
  if (spanOk) {
    for (let k = minEdge; k <= totalWeeks - minEdge; k += 1) {
      const beforeStems = new Map<string, number>();
      const afterStems = new Map<string, number>();
      let beforeVolume = 0;
      let afterVolume = 0;
      for (let w = k - windowWeeks; w < k; w += 1) {
        const week = weeks[w];
        if (week === undefined) continue;
        beforeVolume += week.msgCount;
        for (const [stem, count] of week.stems) {
          increment(beforeStems, stem, count);
        }
      }
      for (let w = k; w < k + windowWeeks; w += 1) {
        const week = weeks[w];
        if (week === undefined) continue;
        afterVolume += week.msgCount;
        for (const [stem, count] of week.stems) {
          increment(afterStems, stem, count);
        }
      }
      const wordShift = tvDistance(beforeStems, afterStems);
      const maxVolume = Math.max(beforeVolume, afterVolume);
      const activityShift =
        maxVolume === 0 ? 0 : Math.abs(beforeVolume - afterVolume) / maxVolume;
      const score = wordShift + 0.5 * activityShift;
      const wordTest = gTest(beforeStems, afterStems);
      const volumeTest = gTestVolumes(beforeVolume, afterVolume);
      const wordBreak =
        wordShift >= MIN_WORD_SHIFT &&
        wordTest.g >= chiSquareCritical(wordTest.df);
      const volumeBreak =
        activityShift >= MIN_ACTIVITY_SHIFT &&
        volumeTest >= chiSquareCritical(1);
      candidates.push({
        weekIndex: k,
        day: addDays(period.from, k * 7),
        score,
        wordShift,
        activityShift,
        qualified: wordBreak || volumeBreak,
      });
    }
  }

  let bestPair: [BoundaryCandidate, BoundaryCandidate] | null = null;
  let bestSum = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < candidates.length; i += 1) {
    const first = candidates[i];
    if (first === undefined || !first.qualified) continue;
    for (let j = i + 1; j < candidates.length; j += 1) {
      const second = candidates[j];
      if (second === undefined || !second.qualified) continue;
      if (second.weekIndex - first.weekIndex < minDistance) continue;
      const sum = first.score + second.score;
      if (
        sum > bestSum ||
        (sum === bestSum &&
          bestPair !== null &&
          (first.weekIndex < bestPair[0].weekIndex ||
            (first.weekIndex === bestPair[0].weekIndex &&
              second.weekIndex < bestPair[1].weekIndex)))
      ) {
        bestSum = sum;
        bestPair = [first, second];
      }
    }
  }

  const isFallback = !spanOk || bestPair === null;
  const selectedPair = isFallback ? null : bestPair;
  let cut1: number;
  let cut2: number;
  if (selectedPair === null) {
    cut1 = Math.floor(totalDays / 3);
    cut2 = Math.floor((2 * totalDays) / 3);
  } else {
    cut1 = selectedPair[0].weekIndex * 7;
    cut2 = selectedPair[1].weekIndex * 7;
  }
  if (cut1 < 1) cut1 = 1;
  if (cut2 <= cut1) cut2 = Math.min(totalDays - 1, cut1 + 1);

  const ranges: Array<{ from: string; to: string }> = [
    { from: period.from, to: addDays(period.from, cut1 - 1) },
    {
      from: addDays(period.from, cut1),
      to: addDays(period.from, cut2 - 1),
    },
    { from: addDays(period.from, cut2), to: period.to },
  ];

  const totalEligibleWords = [...totalStemCounts.values()].reduce(
    (sum, count) => sum + count,
    0,
  );
  const vocabularySize = totalStemCounts.size;

  const chapters: ChapterData[] = ranges.map((range, index) => {
    const chapterStems = new Map<string, ChapterStemStat>();
    const authorCounts = new Map<string, number>();
    let msgCount = 0;
    for (const [day, dayStat] of dayStats) {
      if (day < range.from || day > range.to) continue;
      msgCount += dayStat.msgCount;
      for (const [authorId, count] of dayStat.authorCounts) {
        increment(authorCounts, authorId, count);
      }
      for (const [stem, stat] of dayStat.stems) {
        let chapterStat = chapterStems.get(stem);
        if (chapterStat === undefined) {
          chapterStat = { count: 0, authors: new Set() };
          chapterStems.set(stem, chapterStat);
        }
        chapterStat.count += stat.count;
        for (const author of stat.authors) chapterStat.authors.add(author);
      }
    }

    let topParticipantId: string | null = null;
    let topCount = -1;
    for (const [authorId, count] of authorCounts) {
      if (
        count > topCount ||
        (count === topCount &&
          topParticipantId !== null &&
          authorId < topParticipantId)
      ) {
        topParticipantId = authorId;
        topCount = count;
      }
    }

    const wordEntries: WordCount[] = [];
    let chapterWordTotal = 0;
    for (const [stem, stat] of chapterStems) {
      chapterWordTotal += stat.count;
      const display = dominantSurface(surfaceByStem.get(stem)) || stem;
      wordEntries.push({ w: display, c: stat.count });
    }
    wordEntries.sort(compareWordCounts);

    let name = neutralName(index);
    if (!isFallback) {
      const restWordTotal = totalEligibleWords - chapterWordTotal;
      const scored: Array<{ word: string; score: number }> = [];
      for (const [stem, stat] of chapterStems) {
        if (stat.count < minWordCount) continue;
        if (stat.authors.size < minWordAuthors) continue;
        const display = dominantSurface(surfaceByStem.get(stem)) || stem;
        if (isExcludedName(display, stem, nameNorms, nameStems)) continue;
        const restCount = (totalStemCounts.get(stem) ?? 0) - stat.count;
        const pChapter =
          (stat.count + TITLE_PRIOR_ALPHA) /
          (chapterWordTotal + TITLE_PRIOR_ALPHA * Math.max(1, vocabularySize));
        const pRest =
          (restCount + TITLE_PRIOR_ALPHA) /
          (restWordTotal + TITLE_PRIOR_ALPHA * Math.max(1, vocabularySize));
        const score = Math.log(pChapter) - Math.log(pRest);
        if (score > MIN_TITLE_LOG_ODDS) {
          scored.push({ word: display, score });
        }
      }
      scored.sort(
        (a, b) =>
          b.score - a.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0),
      );
      const chosen: string[] = [];
      const usedStems = new Set<string>();
      for (const item of scored) {
        if (chosen.length >= maxTitleStems) break;
        if (usedStems.has(item.word)) continue;
        usedStems.add(item.word);
        chosen.push(item.word);
      }
      if (chosen.length > 0) name = chosen.join(" ");
    }

    return {
      chapterIndex: index,
      name,
      period: { from: range.from, to: range.to },
      msgCount,
      topParticipantId,
      topWords: wordEntries.slice(0, topLimit),
      record: null,
      spikeMemory: null,
    };
  });

  const boundaries: ChapterBoundary[] =
    selectedPair === null
      ? []
      : selectedPair.map((candidate) => ({
          weekIndex: candidate.weekIndex,
          day: candidate.day,
          score: candidate.score,
          wordShift: candidate.wordShift,
          activityShift: candidate.activityShift,
        }));

  return { chapters, isFallback, boundaries };
}
