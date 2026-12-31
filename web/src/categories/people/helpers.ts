import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import { isLaughterWord } from "../../text/noise.ts";
import { forEachWord } from "../../text/tokenize.ts";

export {
  addWordSurface,
  createWordSurfaceAccumulator,
  type WordSurfaceAccumulator,
} from "../../text/surface.ts";

export const DAY_MS = 86_400_000;

export function truncate(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Local hour (0..23) for a unix timestamp in the given IANA timezone. */
export function createHourClock(tz: string): (timestampSec: number) => number {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      hour: "2-digit",
      hourCycle: "h23",
    });
  }
  const cache = new Map<number, number>();
  return (timestampSec: number) => {
    const bucket = Math.floor(timestampSec / 900);
    const cached = cache.get(bucket);
    if (cached !== undefined) return cached;
    const hour = Number(formatter.format(new Date(timestampSec * 1000)));
    cache.set(bucket, hour);
    return hour;
  };
}

export function dayToUtcMs(day: string): number {
  const normalized = day.length === 7 ? `${day}-01` : day;
  const parts = normalized.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const date = Number(parts[2]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(date)
  ) {
    return Number.NaN;
  }
  return Date.UTC(year, month - 1, date);
}

export function daysBetween(fromDay: string, toDay: string): number {
  const from = dayToUtcMs(fromDay);
  const to = dayToUtcMs(toDay);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return Number.NaN;
  return Math.round((to - from) / DAY_MS);
}

export function weekdayOfDay(day: string): number {
  const ms = dayToUtcMs(day);
  return Number.isFinite(ms) ? new Date(ms).getUTCDay() : 0;
}

export function formatIsoDay(ms: number): string {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addMonths(day: string, delta: number): string {
  const ms = dayToUtcMs(day);
  if (!Number.isFinite(ms)) return day;
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + delta;
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const dayOfMonth = Math.min(date.getUTCDate(), lastDay);
  return formatIsoDay(Date.UTC(targetYear, targetMonth, dayOfMonth));
}

export function monthStart(day: string): string {
  const ms = dayToUtcMs(day);
  if (!Number.isFinite(ms)) return day;
  const date = new Date(ms);
  return formatIsoDay(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export interface BecameWindows {
  firstStart: string;
  /** Exclusive. */
  firstEndExclusive: string;
  lastStart: string;
  lastEnd: string;
}

export function becameWindows(period: {
  from: string;
  to: string;
}): BecameWindows {
  const months = thresholds.mirror.becameWindowMonths;
  return {
    firstStart: period.from,
    firstEndExclusive: addMonths(period.from, months),
    lastStart: addMonths(monthStart(period.to), -(months - 1)),
    lastEnd: period.to,
  };
}

export interface WordToken {
  norm: string;
  surface: string;
}

const peopleWordCache = new WordCache();

/** Streams top-word candidates without allocating a token object per word. */
export function forEachTopWordToken(
  text: string,
  cache: WordCache = peopleWordCache,
  visit: (norm: string, surface: string) => void,
): void {
  const minLength = thresholds.text.minTopWordLength;
  forEachWord(text, (raw) => {
    const info = cache.get(raw);
    if (info.length < minLength) return;
    if (info.numeric) return;
    if (info.stop) return;
    if (isLaughterWord(info.norm)) return;
    visit(info.norm, raw);
  });
}

/** Top-word candidates: normalized key + surface form, min length, no numbers/stop words. */
export function topWordTokens(
  text: string,
  cache: WordCache = peopleWordCache,
): WordToken[] {
  const result: WordToken[] = [];
  forEachTopWordToken(text, cache, (norm, surface) => {
    result.push({ norm, surface });
  });
  return result;
}

/** Short tokens for keyword dictionaries (may be shorter than top-word minimum). */
export function rawNormalizedTokens(
  text: string,
  cache: WordCache = peopleWordCache,
): string[] {
  const result: string[] = [];
  forEachWord(text, (raw) => {
    result.push(cache.get(raw).norm);
  });
  return result;
}

export function forEachRawNormalizedToken(
  text: string,
  cache: WordCache = peopleWordCache,
  visit: (token: string) => void,
): void {
  forEachWord(text, (raw) => {
    visit(cache.get(raw).norm);
  });
}

const EMOJI_RE =
  /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;

export function extractEmoji(text: string): string[] {
  return text.match(EMOJI_RE) ?? [];
}

export function hasPunctuation(text: string): boolean {
  return /\p{P}/u.test(text);
}

const UPPER_LETTER_RE = /\p{Lu}/u;

export function isCapsMessage(text: string): boolean {
  if (!UPPER_LETTER_RE.test(text)) return false;
  let letters = 0;
  let upper = 0;
  for (const ch of text) {
    const upperCh = ch.toUpperCase();
    if (upperCh !== ch.toLowerCase()) {
      letters += 1;
      if (ch === upperCh) upper += 1;
    } else if (/\p{L}/u.test(ch)) {
      letters += 1;
    }
  }
  return letters >= 2 && upper / letters >= 0.5;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const right = sorted[mid];
  if (right === undefined) return null;
  if (sorted.length % 2 === 1) return right;
  const left = sorted[mid - 1];
  return left === undefined ? right : (left + right) / 2;
}

export function peakHourOf(hours: readonly number[]): number | null {
  if (hours.length === 0) return null;
  const counts = new Array<number>(24).fill(0);
  for (const hour of hours) {
    if (hour >= 0 && hour < 24) counts[hour] = (counts[hour] ?? 0) + 1;
  }
  let bestHour = 0;
  let bestCount = -1;
  for (let hour = 0; hour < 24; hour += 1) {
    const count = counts[hour] ?? 0;
    if (count > bestCount) {
      bestCount = count;
      bestHour = hour;
    }
  }
  return bestCount > 0 ? bestHour : null;
}

export function shareOf(
  messages: readonly MessageRecord[],
  predicate: (message: MessageRecord) => boolean,
): number {
  if (messages.length === 0) return 0;
  let count = 0;
  for (const message of messages) {
    if (predicate(message)) count += 1;
  }
  return count / messages.length;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function isNightHour(
  hour: number,
  start = thresholds.riddles.night.startHour,
  end = thresholds.riddles.night.endHour,
): boolean {
  return hour >= start && hour < end;
}

export function messageSort(a: MessageRecord, b: MessageRecord): number {
  return a.timestampSec - b.timestampSec || a.id - b.id;
}

export function sortedMessages(
  messages: readonly MessageRecord[],
): MessageRecord[] {
  for (let index = 1; index < messages.length; index += 1) {
    const previous = messages[index - 1];
    const current = messages[index];
    if (previous !== undefined && current !== undefined) {
      if (messageSort(previous, current) > 0) {
        return [...messages].sort(messageSort);
      }
    }
  }
  return messages as MessageRecord[];
}
