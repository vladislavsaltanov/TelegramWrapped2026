import { thresholds } from "@tgwrapped/contracts";
import type { Pass1Result } from "../../shared/pipeline.ts";
import { normalizeWord } from "../../text/normalize.ts";
import { stemWord } from "../../text/stemmer.ts";
import { tokenizeWords } from "../../text/tokenize.ts";

export const DAY_MS = 86_400_000;

export function resolveYear(pass1: Pass1Result, year?: number): number {
  if (year !== undefined) return year;
  let bestYear = thresholds.common.defaultYear;
  let bestCount = -1;
  for (const [key, value] of Object.entries(pass1.aggregates.years)) {
    const parsed = Number(key);
    if (!Number.isFinite(parsed)) continue;
    if (
      value.msgCount > bestCount ||
      (value.msgCount === bestCount && parsed > bestYear)
    ) {
      bestYear = parsed;
      bestCount = value.msgCount;
    }
  }
  return bestYear;
}

export interface Period {
  from: string;
  to: string;
}

export function yearPeriod(year: number): Period {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

export function dayToOrdinal(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  if (
    year === undefined ||
    month === undefined ||
    date === undefined ||
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(date)
  ) {
    return Number.NaN;
  }
  return Date.UTC(year, month - 1, date) / DAY_MS;
}

export function ordinalToDay(ordinal: number): string {
  return new Date(ordinal * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, delta: number): string {
  return ordinalToDay(dayToOrdinal(day) + delta);
}

export function daysBetween(fromDay: string, toDay: string): number {
  return dayToOrdinal(toDay) - dayToOrdinal(fromDay);
}

export function isInPeriod(day: string, period: Period): boolean {
  return day >= period.from && day <= period.to;
}

export function monthEndExclusive(year: number, month: number): string {
  // month is 1-based; returns first day of the month after `month`.
  const date = new Date(Date.UTC(year, month, 1));
  return date.toISOString().slice(0, 10);
}

export function firstDayOfMonth(year: number, month: number): string {
  const padded = String(month).padStart(2, "0");
  return `${year}-${padded}-01`;
}

export function monthsInclusive(fromDay: string, toDay: string): number {
  const [fy, fm] = fromDay.split("-").map(Number);
  const [ty, tm] = toDay.split("-").map(Number);
  if (
    fy === undefined ||
    fm === undefined ||
    ty === undefined ||
    tm === undefined
  ) {
    return 0;
  }
  return (ty - fy) * 12 + (tm - fm) + 1;
}

export function addMonthsClamped(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  if (
    year === undefined ||
    month === undefined ||
    date === undefined ||
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(date)
  ) {
    return day;
  }
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const targetYear = target.getUTCFullYear();
  const targetMonth = target.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clamped = Math.min(date, lastDay);
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left === undefined || right === undefined) return null;
  return (left + right) / 2;
}

/** Resolves local hour 0..23 from a unix timestamp in a timezone. */
export class LocalHourResolver {
  private readonly formatter: Intl.DateTimeFormat;
  private readonly cache = new Map<number, number>();

  constructor(tz: string) {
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
    this.formatter = formatter;
  }

  hour(timestampSec: number): number {
    const bucket = Math.floor(timestampSec / 900);
    const cached = this.cache.get(bucket);
    if (cached !== undefined) return cached;
    const parts = this.formatter.formatToParts(new Date(timestampSec * 1000));
    let hour = 0;
    for (const part of parts) {
      if (part.type === "hour") {
        hour = Number(part.value);
        break;
      }
    }
    if (!Number.isFinite(hour)) hour = 0;
    if (hour === 24) hour = 0;
    this.cache.set(bucket, hour);
    return hour;
  }
}

const NAME_TOKEN_CACHE = new Map<
  string,
  ReadonlyArray<{ norm: string; stem: string }>
>();

export function addNameTokens(
  text: string | null | undefined,
  norms: Set<string>,
  stems: Set<string>,
): void {
  if (text === null || text === undefined || text === "") return;
  let tokens = NAME_TOKEN_CACHE.get(text);
  if (tokens === undefined) {
    tokens = tokenizeWords(text).map((raw) => {
      const norm = normalizeWord(raw);
      return { norm, stem: stemWord(norm) };
    });
    if (NAME_TOKEN_CACHE.size > 1000) NAME_TOKEN_CACHE.clear();
    NAME_TOKEN_CACHE.set(text, tokens);
  }
  for (const token of tokens) {
    norms.add(token.norm);
    stems.add(token.stem);
  }
}

export function isExcludedName(
  word: string,
  stem: string,
  nameNorms: ReadonlySet<string>,
  nameStems: ReadonlySet<string>,
): boolean {
  return nameNorms.has(normalizeWord(word)) || nameStems.has(stem);
}

export function dominantSurface(
  surfaces: ReadonlyMap<string, number> | undefined,
): string {
  if (surfaces === undefined) return "";
  let best = "";
  let bestCount = -1;
  for (const [surface, count] of surfaces) {
    if (
      count > bestCount ||
      (count === bestCount && (best === "" || surface < best))
    ) {
      best = surface;
      bestCount = count;
    }
  }
  return best;
}
