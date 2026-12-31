import type { ChapterData, WordCount } from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import {
  type DayStemChunk,
  distinctAuthors,
  type StoryScan,
  scanStory,
  unpackCount,
  unpackMask,
} from "./scan.ts";
import {
  addDays,
  daysBetween,
  dominantSurface,
  isExcludedName,
  monthsInclusive,
  resolveYear,
  yearPeriod,
} from "./util.ts";

export interface ChaptersOptions {
  year?: number;
  /** Extra names to exclude from chapter titles (participant names are automatic). */
  names?: Iterable<string>;
  cache?: WordCache;
  scan?: StoryScan;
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

interface BoundaryCandidate extends ChapterBoundary {
  weekIndex: number;
  qualified: boolean;
}

function increment<K>(map: Map<K, number>, key: K, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function gTest(
  before: Float64Array,
  after: Float64Array,
): { g: number; df: number } {
  let beforeTotal = 0;
  let afterTotal = 0;
  for (let index = 0; index < before.length; index += 1) {
    beforeTotal += before[index] ?? 0;
    afterTotal += after[index] ?? 0;
  }
  const total = beforeTotal + afterTotal;
  if (beforeTotal === 0 || afterTotal === 0) return { g: 0, df: 0 };
  let g = 0;
  let usedKeys = 0;
  for (let index = 0; index < before.length; index += 1) {
    const cb = before[index] ?? 0;
    const ca = after[index] ?? 0;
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

function tvDistance(before: Float64Array, after: Float64Array): number {
  let beforeTotal = 0;
  let afterTotal = 0;
  for (let index = 0; index < before.length; index += 1) {
    beforeTotal += before[index] ?? 0;
    afterTotal += after[index] ?? 0;
  }
  if (beforeTotal === 0 && afterTotal === 0) return 0;
  if (beforeTotal === 0 || afterTotal === 0) return 1;
  let sum = 0;
  for (let index = 0; index < before.length; index += 1) {
    const b = before[index] ?? 0;
    const a = after[index] ?? 0;
    if (b === 0 && a === 0) continue;
    sum += Math.abs(b / beforeTotal - a / afterTotal);
  }
  return sum / 2;
}

function neutralName(index: number): string {
  return NEUTRAL_NAMES[index] ?? `Глава ${index + 1}`;
}

const CYRILLIC_RE = /\p{Script=Cyrillic}/u;
const LATIN_RE = /\p{Script=Latin}/u;
const LETTER_RE = /^\p{L}+$/u;

/**
 * Words that must never title a chapter: Telegram service phrases, media nouns
 * and other filler that repeats in every chat regardless of what it is about.
 */
const TITLE_STOPWORDS = new Set([
  "добавлено",
  "удалено",
  "удален",
  "удалена",
  "изменено",
  "создан",
  "создана",
  "присоединился",
  "присоединилась",
  "присоединились",
  "вышел",
  "вышла",
  "вышли",
  "переименовал",
  "переименовала",
  "назначил",
  "назначила",
  "закрепил",
  "закрепила",
  "открепил",
  "пригласил",
  "пригласила",
  "исключил",
  "исключила",
  "заблокировал",
  "разблокировал",
  "сообщение",
  "сообщения",
  "голосовое",
  "голосовые",
  "пересланное",
  "ответ",
  "ответы",
  "редактирование",
  "приложение",
  "вложение",
  "файл",
  "файлы",
  "фото",
  "фотография",
  "видео",
  "видеофайл",
  "стикер",
  "стикеры",
  "гифка",
  "ссылка",
  "ссылки",
  "контакт",
  "локация",
  "опрос",
  "звонок",
  "пропущенный",
  "недоступно",
  "неизвестный",
  "участник",
  "участники",
  "группа",
  "чат",
  "телеграм",
  "telegram",
  "всем",
  "привет",
  "пока",
  "спасибо",
  "пожалуйста",
  "хорошо",
  "ладно",
  "отлично",
  "супер",
  "класс",
  "круто",
  "норм",
  "окей",
  "просто",
  "очень",
  "также",
  "сейчас",
  "потом",
  "здесь",
  "тоже",
  "вот",
  "это",
  "как",
  "что",
  "для",
  "или",
  "уже",
  "еще",
  "ещё",
]);

/**
 * A chapter title is only proposed from words that can stand on their own:
 * single-script letters, long enough to mean something, and not service noise.
 * Anything else falls back to the neutral "Глава I/II/III".
 */
function isTitleWord(word: string): boolean {
  const trimmed = word.trim();
  if (trimmed.length < 4) return false;
  if (!LETTER_RE.test(trimmed)) return false;
  if (CYRILLIC_RE.test(trimmed) && LATIN_RE.test(trimmed)) return false;
  return !TITLE_STOPWORDS.has(trimmed.toLowerCase().replace(/ё/g, "е"));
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
  const maxTitleStems = Math.max(1, thresholds.chapters.maxTitleStems);
  const minEdge = thresholds.chapters.minEdgeDistanceWeeks;
  const minDistance = thresholds.chapters.minBoundaryDistanceWeeks;
  const windowWeeks = thresholds.chapters.boundaryWindowWeeks;
  const minDataMonths = thresholds.chapters.minDataMonths;
  const topLimit = thresholds.deck.desktopTopN;

  const scan =
    options.scan ??
    scanStory(pass1, messages, { year, names: options.names, cache });
  const {
    dayStems,
    dayStats,
    stems,
    totalStemCounts,
    surfaces,
    nameNorms,
    nameStems,
    minDay,
    maxDay,
  } = scan;

  const totalDays = daysBetween(period.from, period.to) + 1;
  const totalWeeks = Math.ceil(totalDays / 7);
  const vocabularySize = totalStemCounts.length;
  const chunkByOffset: Array<DayStemChunk | undefined> = new Array(totalDays);
  const dayMsgByOffset = new Array<number>(totalDays).fill(0);
  for (const [day, stat] of dayStats) {
    const offset = daysBetween(period.from, day);
    if (offset >= 0 && offset < totalDays) dayMsgByOffset[offset] = stat.count;
  }
  for (const [day, chunk] of dayStems) {
    const offset = daysBetween(period.from, day);
    if (offset >= 0 && offset < totalDays) chunkByOffset[offset] = chunk;
  }

  const spanOk =
    minDay !== null &&
    maxDay !== null &&
    monthsInclusive(minDay, maxDay) >= minDataMonths;

  const candidates: BoundaryCandidate[] = [];
  if (spanOk) {
    const beforeCounts = new Float64Array(vocabularySize);
    const afterCounts = new Float64Array(vocabularySize);
    let beforeVolume = 0;
    let afterVolume = 0;
    const windowDays = windowWeeks * 7;
    const applyDays = (
      from: number,
      to: number,
      target: Float64Array,
      sign: 1 | -1,
      isBefore: boolean,
    ): void => {
      for (let offset = from; offset <= to; offset += 1) {
        if (offset < 0 || offset >= totalDays) continue;
        const chunk = chunkByOffset[offset];
        if (chunk !== undefined) {
          for (let index = 0; index < chunk.ids.length; index += 1) {
            const stemId = chunk.ids[index];
            const packed = chunk.packed[index];
            if (stemId === undefined || packed === undefined) continue;
            target[stemId] = (target[stemId] ?? 0) + sign * unpackCount(packed);
          }
        }
        const msgCount = dayMsgByOffset[offset] ?? 0;
        if (isBefore) beforeVolume += sign * msgCount;
        else afterVolume += sign * msgCount;
      }
    };
    const initialCut = minEdge * 7;
    applyDays(initialCut - windowDays, initialCut - 1, beforeCounts, 1, true);
    applyDays(initialCut, initialCut + windowDays - 1, afterCounts, 1, false);
    for (let k = minEdge; k <= totalWeeks - minEdge; k += 1) {
      const wordShift = tvDistance(beforeCounts, afterCounts);
      const maxVolume = Math.max(beforeVolume, afterVolume);
      const activityShift =
        maxVolume === 0 ? 0 : Math.abs(beforeVolume - afterVolume) / maxVolume;
      const score = wordShift + 0.5 * activityShift;
      const wordTest = gTest(beforeCounts, afterCounts);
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

      const cut = k * 7;
      applyDays(cut - windowDays, cut - windowDays + 6, beforeCounts, -1, true);
      applyDays(cut, cut + 6, beforeCounts, 1, true);
      applyDays(cut, cut + 6, afterCounts, -1, false);
      applyDays(cut + windowDays, cut + windowDays + 6, afterCounts, 1, false);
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

  const totalEligibleWords = scan.totalEligibleWords;
  const chapterCountsList: Float64Array[] = ranges.map(
    () => new Float64Array(vocabularySize),
  );
  const chapterMasksList: Uint32Array[] = ranges.map(
    () => new Uint32Array(vocabularySize),
  );
  const authorCountsList: Array<Map<string, number>> = ranges.map(
    () => new Map(),
  );
  const msgCounts = ranges.map(() => 0);
  const rangeIndexForDay = (day: string): number =>
    ranges.findIndex((range) => day >= range.from && day <= range.to);

  for (const [day, dayStat] of dayStats) {
    const chapterIndex = rangeIndexForDay(day);
    if (chapterIndex < 0) continue;
    msgCounts[chapterIndex] = (msgCounts[chapterIndex] ?? 0) + dayStat.count;
    const authorCounts = authorCountsList[chapterIndex];
    if (authorCounts === undefined) continue;
    for (const [authorId, count] of dayStat.authors) {
      increment(authorCounts, authorId, count);
    }
  }
  for (const [day, chunk] of dayStems) {
    const chapterIndex = rangeIndexForDay(day);
    if (chapterIndex < 0) continue;
    const counts = chapterCountsList[chapterIndex];
    const masks = chapterMasksList[chapterIndex];
    if (counts === undefined || masks === undefined) continue;
    for (let index = 0; index < chunk.ids.length; index += 1) {
      const stemId = chunk.ids[index];
      const value = chunk.packed[index];
      if (stemId === undefined || value === undefined) continue;
      counts[stemId] = (counts[stemId] ?? 0) + unpackCount(value);
      masks[stemId] = (masks[stemId] ?? 0) | unpackMask(value);
    }
  }

  const chapters: ChapterData[] = ranges.map((range, index) => {
    const counts = chapterCountsList[index] ?? new Float64Array(0);
    const masks = chapterMasksList[index] ?? new Uint32Array(0);
    const authorCounts = authorCountsList[index] ?? new Map();
    const msgCount = msgCounts[index] ?? 0;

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
    for (let stemId = 0; stemId < vocabularySize; stemId += 1) {
      const count = counts[stemId] ?? 0;
      if (count === 0) continue;
      chapterWordTotal += count;
      const stem = stems[stemId] ?? "";
      const display = dominantSurface(surfaces[stemId]) || stem;
      wordEntries.push({ w: display, c: count });
    }
    wordEntries.sort(compareWordCounts);

    let name = neutralName(index);
    if (!isFallback) {
      const restWordTotal = totalEligibleWords - chapterWordTotal;
      const scored: Array<{ word: string; score: number }> = [];
      for (let stemId = 0; stemId < vocabularySize; stemId += 1) {
        const count = counts[stemId] ?? 0;
        if (count < minWordCount) continue;
        if (distinctAuthors(masks[stemId] ?? 0) < minWordAuthors) continue;
        const stem = stems[stemId] ?? "";
        const display = dominantSurface(surfaces[stemId]) || stem;
        if (isExcludedName(display, stem, nameNorms, nameStems)) continue;
        if (!isTitleWord(display)) continue;
        const restCount = (totalStemCounts[stemId] ?? 0) - count;
        const pChapter =
          (count + TITLE_PRIOR_ALPHA) /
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
      // One word, not a word salad: joining the top stems produced nonsense
      // chapter names ("дисCORD бокс", "пальчик Украины"). The single
      // strongest distinctive word reads like a title; the runner-ups stay on
      // the words slide where they belong.
      const top = maxTitleStems >= 1 ? scored[0] : undefined;
      if (top) {
        const chars = Array.from(top.word);
        name = [(chars[0] ?? "").toUpperCase(), ...chars.slice(1)].join("");
      }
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
