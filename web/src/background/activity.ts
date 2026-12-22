import { fnv1a32, mulberry32 } from "./hash.ts";

/** Chat-level inputs for deterministic seed, palette and wave parameters. */
export interface BackgroundSource {
  chatId?: string | null;
  userId?: string | null;
  year: number;
  /** Period label such as "2026-01-01..2026-12-31"; defaults to the year. */
  period?: string | null;
  slideKind?: string | null;
  /** 24 local-hour message counts (Aggregates.years[year].hourHist). */
  hourHist?: readonly number[] | null;
  msgCount?: number | null;
  activeDays?: number | null;
}

export interface ActivityStats {
  total: number;
  peakHour: number;
  nightShare: number;
  dayShare: number;
  eveningShare: number;
  /** Normalized Shannon entropy of the hour distribution, 0..1. */
  entropy: number;
  energy: number;
}

export interface WaveParams {
  warp: number;
  amplitude: number;
  offsetX: number;
  offsetY: number;
  /** -1 cold (morning) .. +1 warm (evening), cosine around 21:00. */
  warmth: number;
  nightShare: number;
  energy: number;
  peakHour: number;
}

const HOURS = 24;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** Stable seed input: chatId|userId|period|slideKind (period defaults to year). */
export function seedInputFor(source: BackgroundSource): string {
  const period =
    source.period !== undefined &&
    source.period !== null &&
    source.period.trim() !== ""
      ? source.period.trim()
      : String(source.year);
  return [
    source.chatId ?? "",
    source.userId ?? "",
    period,
    source.slideKind ?? "",
  ].join("|");
}

export function seedHashFor(source: BackgroundSource): number {
  return fnv1a32(seedInputFor(source));
}

export function analyzeActivity(
  hourHist: readonly number[] | null | undefined,
  fallbackSeed = 0,
): ActivityStats {
  const fallback = (): ActivityStats => {
    const rng = mulberry32((fallbackSeed ^ 0xa5a5a5a5) >>> 0);
    const peakHour = Math.floor(rng() * HOURS);
    const energy = clamp01(0.35 + rng() * 0.4);
    const nightShare = clamp01(0.1 + rng() * 0.3);
    const eveningShare = clamp01(0.2 + rng() * 0.2);
    const dayShare = clamp01(1 - nightShare - eveningShare);
    return {
      total: 0,
      peakHour,
      nightShare,
      dayShare,
      eveningShare,
      entropy: energy,
      energy,
    };
  };

  if (!hourHist || hourHist.length < HOURS) return fallback();

  const values: number[] = [];
  let total = 0;
  for (let hour = 0; hour < HOURS; hour += 1) {
    const raw = hourHist[hour];
    const value =
      typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
    values.push(value);
    total += value;
  }
  if (!(total > 0)) return fallback();

  let peakHour = 0;
  let peakValue = -1;
  for (let hour = 0; hour < HOURS; hour += 1) {
    const value = values[hour] ?? 0;
    if (value > peakValue) {
      peakValue = value;
      peakHour = hour;
    }
  }

  const sumRange = (from: number, to: number): number => {
    let sum = 0;
    for (let hour = from; hour < to; hour += 1) sum += values[hour] ?? 0;
    return sum;
  };

  const nightShare = sumRange(0, 6) / total;
  const dayShare = sumRange(6, 18) / total;
  const eveningShare = sumRange(18, 24) / total;

  let entropy = 0;
  for (const value of values) {
    if (value > 0) {
      const p = value / total;
      entropy -= p * Math.log(p);
    }
  }
  const normalizedEntropy = clamp01(entropy / Math.log(HOURS));

  return {
    total,
    peakHour,
    nightShare,
    dayShare,
    eveningShare,
    entropy: normalizedEntropy,
    energy: normalizedEntropy,
  };
}

export function deriveWaveParams(stats: ActivityStats): WaveParams {
  const energy = clamp01(stats.energy);
  const nightShare = clamp01(stats.nightShare);
  const peakHour = Math.min(23, Math.max(0, Math.round(stats.peakHour)));
  return {
    warp: 0.6 + 0.8 * energy,
    amplitude: 0.5 + 0.4 * energy,
    offsetX: ((peakHour / 23) * 2 - 1) * 0.35,
    offsetY: (nightShare - 0.25) * 0.6,
    warmth: Math.cos(((peakHour - 21) / 24) * Math.PI * 2),
    nightShare,
    energy,
    peakHour,
  };
}
