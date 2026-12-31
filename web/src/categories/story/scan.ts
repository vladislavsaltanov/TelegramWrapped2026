import { thresholds, type WordCount } from "@tgwrapped/contracts";
import type { MessageRecord, Pass1Result } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import { canonWord } from "../../text/canon.ts";
import { isLaughterWord } from "../../text/noise.ts";
import { smartMergeCanons } from "../../text/smartMerge.ts";
import { forEachWord } from "../../text/tokenize.ts";
import { compareWeightedWords } from "../../text/wordWeight.ts";
import { becameWindows } from "../people/helpers.ts";
import {
  addMonthsClamped,
  addNameTokens,
  isInPeriod,
  resolveYear,
  yearPeriod,
} from "./util.ts";

export interface StoryScanOptions {
  year?: number | undefined;
  names?: Iterable<string> | undefined;
  cache?: WordCache | undefined;
}

export interface DayStat {
  count: number;
  authors: Map<string, number>;
}

export interface DayStemChunk {
  ids: Uint32Array;
  /** Packed count * PACK_BASE + author bit mask, parallel to ids. */
  packed: Float64Array;
}

/** Packed day-stem value: count * PACK_BASE + author bit mask. */
export const PACK_BASE = 2_147_483_648; // 2^31
export const AUTHOR_OVERFLOW_BIT = 1_073_741_824; // 2^30, authors beyond 30 share it
const AUTHOR_BITS_MASK = 1_073_741_823; // bits 0..29

export function packDayStem(count: number, mask: number): number {
  return count * PACK_BASE + mask;
}

export function unpackCount(value: number): number {
  return Math.floor(value / PACK_BASE);
}

export function unpackMask(value: number): number {
  return value - Math.floor(value / PACK_BASE) * PACK_BASE;
}

export function distinctAuthors(mask: number): number {
  let bits = mask & AUTHOR_BITS_MASK;
  let count = 0;
  while (bits !== 0) {
    bits &= bits - 1;
    count += 1;
  }
  if ((mask & AUTHOR_OVERFLOW_BIT) !== 0) count += 1;
  return count;
}

export interface WordStats {
  ids: Map<string, number>;
  norms: string[];
  counts: number[];
  authorMasks: number[];
  firstTs: number[];
  firstIds: number[];
  firstDay: string[];
  firstAuthorId: string[];
  surfaces: string[];
}

export interface StoryScan {
  stems: string[];
  totalStemCounts: number[];
  surfaces: Array<Map<string, number>>;
  /** day -> compact stem id + packed count/author-mask arrays. */
  dayStems: Map<string, DayStemChunk>;
  /** day -> message count and author counts. */
  dayStats: Map<string, DayStat>;
  lifecycleCounts: number[];
  lifecycleAuthorMasks: number[];
  lifecycleFirstDay: string[];
  lifecycleFirstHalf: number[];
  lifecycleLastMonths: number[];
  nameNorms: Set<string>;
  nameStems: Set<string>;
  minDay: string | null;
  maxDay: string | null;
  totalMessages: number;
  totalEligibleWords: number;
  /** Normalized top-word stats shared by crown-word riddle and typo of the year. */
  words: WordStats;
  /** Top-5 favorite words per author id (computed during the same pass). */
  favoriteWords: Map<string, WordCount[]>;
  /** Per-author flags of word ids seen in the "before" became window. */
  becameBeforeFlags: Map<string, number[]>;
  /** Chat-tilt keyword bit mask per message, in input order. */
  tiltMasks: Uint32Array;
}

function writeChunk(map: ReadonlyMap<number, number>): DayStemChunk {
  const ids = new Uint32Array(map.size);
  const packed = new Float64Array(map.size);
  let index = 0;
  for (const [id, value] of map) {
    ids[index] = id;
    packed[index] = value;
    index += 1;
  }
  return { ids, packed };
}

/**
 * Single compact tokenization pass shared by chapters, spikeDay and
 * wordLifecycle. Stems are interned to numeric ids; each day is stored as
 * parallel arrays of stem ids and packed count/author-mask numbers, so millions
 * of day entries stay compact instead of being Map entries/objects.
 */
export function scanStory(
  pass1: Pass1Result,
  messages: Iterable<MessageRecord>,
  options: StoryScanOptions = {},
): StoryScan {
  const year = resolveYear(pass1, options.year);
  const period = yearPeriod(year);
  const cache = options.cache ?? new WordCache();
  const cfg = thresholds.wordLifecycle;
  const halfEnd = addMonthsClamped(period.from, 6);
  const lastMonthsStart = addMonthsClamped(
    `${period.to.slice(0, 7)}-01`,
    -(cfg.diedLastMonths - 1),
  );

  const stemIds = new Map<string, number>();
  const stems: string[] = [];
  const totalStemCounts: number[] = [];
  const surfaces: Array<Map<string, number>> = [];
  const lifecycleCounts: number[] = [];
  const lifecycleAuthorMasks: number[] = [];
  const lifecycleFirstDay: string[] = [];
  const lifecycleFirstHalf: number[] = [];
  const lifecycleLastMonths: number[] = [];
  const wordIds = new Map<string, number>();
  const wordNorms: string[] = [];
  const wordCounts: number[] = [];
  const wordAuthorMasks: number[] = [];
  const wordFirstTs: number[] = [];
  const wordFirstIds: number[] = [];
  const wordFirstDay: string[] = [];
  const wordFirstAuthorId: string[] = [];
  const wordSurfaces: string[] = [];
  const wordSurfaceCounts: number[] = [];
  const wordOtherSurfaces: Array<Map<string, number> | null> = [];
  const favoriteAuthorIds: string[] = [];
  const favoriteAuthorIndex = new Map<string, number>();
  const favoriteCounts: number[][] = [];
  const favoriteSurfaces: string[][] = [];
  const favoriteSurfaceCounts: number[][] = [];
  const favoriteOthers: Array<Array<Map<string, number> | null>> = [];
  const favoriteBeforeFlags: number[][] = [];
  const became = becameWindows(period);
  const MAX_FAVORITE_AUTHORS = 50;

  function ensureFavoriteAuthor(authorId: string): number {
    let index = favoriteAuthorIndex.get(authorId);
    if (index !== undefined) return index;
    if (favoriteAuthorIds.length >= MAX_FAVORITE_AUTHORS) return -1;
    index = favoriteAuthorIds.length;
    favoriteAuthorIndex.set(authorId, index);
    favoriteAuthorIds.push(authorId);
    const length = wordNorms.length;
    favoriteCounts.push(new Array<number>(length).fill(0));
    favoriteSurfaces.push(new Array<string>(length).fill(""));
    favoriteSurfaceCounts.push(new Array<number>(length).fill(0));
    favoriteOthers.push(
      new Array<Map<string, number> | null>(length).fill(null),
    );
    favoriteBeforeFlags.push(new Array<number>(length).fill(0));
    return index;
  }
  const dayStems = new Map<string, DayStemChunk>();
  const dayStats = new Map<string, DayStat>();
  const authorBits = new Map<string, number>();
  const nameNorms = new Set<string>();
  const nameStems = new Set<string>();
  addNameTokens(pass1.meta.chatName, nameNorms, nameStems);
  for (const name of options.names ?? []) {
    addNameTokens(name, nameNorms, nameStems);
  }
  let minDay: string | null = null;
  let maxDay: string | null = null;
  let totalMessages = 0;
  let totalEligibleWords = 0;
  const minLength = thresholds.text.minTopWordLength;
  const excludeNumeric = thresholds.text.excludeNumericFromTops;
  const messageList: readonly MessageRecord[] = Array.isArray(messages)
    ? messages
    : [...messages];

  // ChatMap grouping pre-pass: frequency of each normalized eligible word in the year.
  const freqByNorm = new Map<string, number>();
  for (const m of messageList) {
    if (!isInPeriod(m.day, period)) continue;
    forEachWord(m.text, (raw) => {
      const info = cache.get(raw);
      if (info.numeric && excludeNumeric) return;
      if (info.length < minLength || info.stop) return;
      if (isLaughterWord(info.norm)) return;
      freqByNorm.set(info.norm, (freqByNorm.get(info.norm) ?? 0) + 1);
    });
  }
  const canonFreq = new Map<string, number>();
  const canonCache = new Map<string, string>();
  for (const [norm, count] of freqByNorm) {
    const c = canonWord(norm, freqByNorm);
    canonCache.set(norm, c);
    canonFreq.set(c, (canonFreq.get(c) ?? 0) + count);
  }
  const merge = smartMergeCanons(canonFreq, {
    minLength: 6,
    jaccard: 0.5,
    minSharedTrigrams: 2,
    postingCap: 300,
    timeLimitMs: 1500,
  });
  const groupOfNorm = (norm: string): string => {
    const c = canonCache.get(norm) ?? canonWord(norm, freqByNorm);
    return merge.rootByWord.get(c) ?? c;
  };

  const tiltMasks = Array.isArray(messages)
    ? new Uint32Array(messages.length)
    : null;
  const tiltMaskList: number[] | null = tiltMasks === null ? [] : null;
  let messageIndex = 0;

  let currentDay: string | null = null;
  let currentStems: Map<number, number> | null = null;
  const flushCurrent = (): void => {
    if (currentDay === null || currentStems === null) return;
    const existing = dayStems.get(currentDay);
    if (existing === undefined) {
      dayStems.set(currentDay, writeChunk(currentStems));
    } else {
      const merged = new Map<number, number>();
      for (let index = 0; index < existing.ids.length; index += 1) {
        const id = existing.ids[index] ?? 0;
        const value = existing.packed[index] ?? 0;
        const count = unpackCount(value);
        const mask = unpackMask(value);
        merged.set(id, packDayStem(count, mask));
      }
      for (const [id, value] of currentStems) {
        const previous = merged.get(id);
        if (previous === undefined) {
          merged.set(id, value);
        } else {
          merged.set(
            id,
            packDayStem(
              unpackCount(previous) + unpackCount(value),
              unpackMask(previous) | unpackMask(value),
            ),
          );
        }
      }
      dayStems.set(currentDay, writeChunk(merged));
    }
    currentDay = null;
    currentStems = null;
  };

  function authorBit(authorId: string): number {
    let bit = authorBits.get(authorId);
    if (bit === undefined) {
      bit = authorBits.size < 30 ? 2 ** authorBits.size : AUTHOR_OVERFLOW_BIT;
      authorBits.set(authorId, bit);
    }
    return bit;
  }

  for (const message of messageList) {
    let tiltMask = 0;
    if (!isInPeriod(message.day, period)) {
      forEachWord(message.text, (raw) => {
        tiltMask |= cache.get(raw).tiltBits;
      });
      if (tiltMasks !== null) tiltMasks[messageIndex] = tiltMask;
      else tiltMaskList?.push(tiltMask);
      messageIndex += 1;
      continue;
    }
    totalMessages += 1;
    addNameTokens(message.authorName, nameNorms, nameStems);
    if (minDay === null || message.day < minDay) minDay = message.day;
    if (maxDay === null || message.day > maxDay) maxDay = message.day;

    let day = dayStats.get(message.day);
    if (day === undefined) {
      day = { count: 0, authors: new Map() };
      dayStats.set(message.day, day);
    }
    day.count += 1;
    day.authors.set(
      message.authorId,
      (day.authors.get(message.authorId) ?? 0) + 1,
    );

    if (message.day !== currentDay) {
      flushCurrent();
      currentDay = message.day;
      currentStems = new Map();
    }
    const stemsToday = currentStems as Map<number, number>;
    const bit = authorBit(message.authorId);
    const favoriteAuthor = ensureFavoriteAuthor(message.authorId);
    const inBeforeWindow =
      message.day >= became.firstStart &&
      message.day < became.firstEndExclusive;

    forEachWord(message.text, (raw) => {
      const info = cache.get(raw);
      const norm = info.norm;
      tiltMask |= info.tiltBits;
      if (info.numeric && excludeNumeric) return;
      if (info.length < minLength) return;
      if (info.stop) return;
      if (isLaughterWord(norm)) return;
      const stem = groupOfNorm(norm);
      let wordId = wordIds.get(norm);
      if (wordId === undefined) {
        wordId = wordNorms.length;
        wordIds.set(norm, wordId);
        wordNorms.push(norm);
        wordCounts.push(1);
        wordAuthorMasks.push(bit);
        wordFirstTs.push(message.timestampSec);
        wordFirstIds.push(message.id);
        wordFirstDay.push(message.day);
        wordFirstAuthorId.push(message.authorId);
        wordSurfaces.push(raw);
        wordSurfaceCounts.push(1);
        wordOtherSurfaces.push(null);
        for (let author = 0; author < favoriteAuthorIds.length; author += 1) {
          favoriteCounts[author]?.push(0);
          favoriteSurfaces[author]?.push("");
          favoriteSurfaceCounts[author]?.push(0);
          favoriteOthers[author]?.push(null);
          favoriteBeforeFlags[author]?.push(0);
        }
      } else {
        wordCounts[wordId] = (wordCounts[wordId] ?? 0) + 1;
        wordAuthorMasks[wordId] = (wordAuthorMasks[wordId] ?? 0) | bit;
        const firstTs = wordFirstTs[wordId] ?? Infinity;
        if (
          message.timestampSec < firstTs ||
          (message.timestampSec === firstTs &&
            message.id < (wordFirstIds[wordId] ?? Infinity))
        ) {
          wordFirstTs[wordId] = message.timestampSec;
          wordFirstIds[wordId] = message.id;
          wordFirstDay[wordId] = message.day;
          wordFirstAuthorId[wordId] = message.authorId;
        }
        const current = wordSurfaces[wordId] ?? "";
        const currentCount = wordSurfaceCounts[wordId] ?? 0;
        if (raw === current) {
          wordSurfaceCounts[wordId] = currentCount + 1;
        } else {
          let others = wordOtherSurfaces[wordId] ?? null;
          if (others === null) {
            others = new Map([[current, currentCount]]);
            wordOtherSurfaces[wordId] = others;
          }
          const next = (others.get(raw) ?? 0) + 1;
          others.set(raw, next);
          if (next > currentCount || (next === currentCount && raw < current)) {
            others.set(current, currentCount);
            others.delete(raw);
            wordSurfaces[wordId] = raw;
            wordSurfaceCounts[wordId] = next;
          }
        }
      }

      if (favoriteAuthor >= 0) {
        const counts = favoriteCounts[favoriteAuthor] as number[];
        const favSurfaces = favoriteSurfaces[favoriteAuthor] as string[];
        const favSurfaceCounts = favoriteSurfaceCounts[
          favoriteAuthor
        ] as number[];
        const favOthers = favoriteOthers[favoriteAuthor] as Array<Map<
          string,
          number
        > | null>;
        counts[wordId] = (counts[wordId] ?? 0) + 1;
        const currentSurface = favSurfaces[wordId] ?? "";
        const currentSurfaceCount = favSurfaceCounts[wordId] ?? 0;
        if (currentSurface === "") {
          favSurfaces[wordId] = raw;
          favSurfaceCounts[wordId] = 1;
        } else if (raw === currentSurface) {
          favSurfaceCounts[wordId] = currentSurfaceCount + 1;
        } else {
          let others = favOthers[wordId] ?? null;
          if (others === null) {
            others = new Map([[currentSurface, currentSurfaceCount]]);
            favOthers[wordId] = others;
          }
          const next = (others.get(raw) ?? 0) + 1;
          others.set(raw, next);
          if (
            next > currentSurfaceCount ||
            (next === currentSurfaceCount && raw < currentSurface)
          ) {
            others.set(currentSurface, currentSurfaceCount);
            others.delete(raw);
            favSurfaces[wordId] = raw;
            favSurfaceCounts[wordId] = next;
          }
        }
        if (inBeforeWindow && favoriteAuthor >= 0) {
          const beforeFlags = favoriteBeforeFlags[favoriteAuthor];
          if (beforeFlags !== undefined) beforeFlags[wordId] = 1;
        }
      }

      let stemId = stemIds.get(stem);
      if (stemId === undefined) {
        stemId = stems.length;
        stemIds.set(stem, stemId);
        stems.push(stem);
        totalStemCounts.push(0);
        surfaces.push(new Map());
        lifecycleCounts.push(0);
        lifecycleAuthorMasks.push(0);
        lifecycleFirstDay.push(message.day);
        lifecycleFirstHalf.push(0);
        lifecycleLastMonths.push(0);
      }
      totalStemCounts[stemId] = (totalStemCounts[stemId] ?? 0) + 1;
      totalEligibleWords += 1;

      let surfaceCounts = surfaces[stemId];
      if (surfaceCounts === undefined) {
        surfaceCounts = new Map();
        surfaces[stemId] = surfaceCounts;
      }
      surfaceCounts.set(raw, (surfaceCounts.get(raw) ?? 0) + 1);

      const packed = stemsToday.get(stemId);
      if (packed === undefined) {
        stemsToday.set(stemId, packDayStem(1, bit));
      } else {
        stemsToday.set(
          stemId,
          packDayStem(unpackCount(packed) + 1, unpackMask(packed) | bit),
        );
      }

      lifecycleCounts[stemId] = (lifecycleCounts[stemId] ?? 0) + 1;
      lifecycleAuthorMasks[stemId] = (lifecycleAuthorMasks[stemId] ?? 0) | bit;
      const firstDay = lifecycleFirstDay[stemId] ?? message.day;
      if (message.day < firstDay) lifecycleFirstDay[stemId] = message.day;
      if (message.day < halfEnd) {
        lifecycleFirstHalf[stemId] = (lifecycleFirstHalf[stemId] ?? 0) + 1;
      }
      if (message.day >= lastMonthsStart) {
        lifecycleLastMonths[stemId] = (lifecycleLastMonths[stemId] ?? 0) + 1;
      }
    });
    if (tiltMasks !== null) tiltMasks[messageIndex] = tiltMask;
    else tiltMaskList?.push(tiltMask);
    messageIndex += 1;
  }
  flushCurrent();

  // Group keys for participant/chat names (so isExcludedName matches stems[] keys).
  nameStems.clear();
  for (const norm of nameNorms) nameStems.add(groupOfNorm(norm));

  const groupByWordId = wordNorms.map((norm) => groupOfNorm(norm));
  const favoriteWords = new Map<string, WordCount[]>();
  for (let author = 0; author < favoriteAuthorIds.length; author += 1) {
    const authorId = favoriteAuthorIds[author];
    const counts = favoriteCounts[author];
    const surfaces = favoriteSurfaces[author];
    if (
      authorId === undefined ||
      counts === undefined ||
      surfaces === undefined
    ) {
      continue;
    }
    const groupTotals = new Map<string, number>();
    const groupSurfaceMaps = new Map<string, Map<string, number>>();
    for (let wordId = 0; wordId < wordNorms.length; wordId += 1) {
      const count = counts[wordId] ?? 0;
      if (count === 0) continue;
      const group = groupByWordId[wordId] ?? wordNorms[wordId] ?? "";
      groupTotals.set(group, (groupTotals.get(group) ?? 0) + count);
      let map = groupSurfaceMaps.get(group);
      if (!map) {
        map = new Map<string, number>();
        groupSurfaceMaps.set(group, map);
      }
      const surf = surfaces[wordId] || (wordNorms[wordId] ?? "");
      map.set(surf, (map.get(surf) ?? 0) + count);
    }
    const list: WordCount[] = [];
    for (const [group, total] of groupTotals) {
      const smap = groupSurfaceMaps.get(group);
      let bestSurf = group;
      let bestCount = -1;
      for (const [surf, c] of smap ?? []) {
        if (c > bestCount || (c === bestCount && surf < bestSurf)) {
          bestSurf = surf;
          bestCount = c;
        }
      }
      list.push({ w: bestSurf, c: total });
    }
    list.sort((a, b) => compareWeightedWords(a, b));
    if (list.length > 0) favoriteWords.set(authorId, list.slice(0, 5));
  }
  favoriteCounts.length = 0;
  favoriteSurfaces.length = 0;
  favoriteSurfaceCounts.length = 0;
  favoriteOthers.length = 0;
  wordOtherSurfaces.length = 0;
  const becameBeforeFlags = new Map<string, number[]>();
  for (let author = 0; author < favoriteAuthorIds.length; author += 1) {
    const authorId = favoriteAuthorIds[author];
    const flags = favoriteBeforeFlags[author];
    if (authorId !== undefined && flags !== undefined) {
      becameBeforeFlags.set(authorId, flags);
    }
  }

  return {
    stems,
    totalStemCounts,
    surfaces,
    dayStems,
    dayStats,
    lifecycleCounts,
    lifecycleAuthorMasks,
    lifecycleFirstDay,
    lifecycleFirstHalf,
    lifecycleLastMonths,
    nameNorms,
    nameStems,
    minDay,
    maxDay,
    totalMessages,
    totalEligibleWords,
    words: {
      ids: wordIds,
      norms: wordNorms,
      counts: wordCounts,
      authorMasks: wordAuthorMasks,
      firstTs: wordFirstTs,
      firstIds: wordFirstIds,
      firstDay: wordFirstDay,
      firstAuthorId: wordFirstAuthorId,
      surfaces: wordSurfaces,
    },
    favoriteWords,
    becameBeforeFlags,
    tiltMasks:
      tiltMasks !== null ? tiltMasks : Uint32Array.from(tiltMaskList ?? []),
  };
}
