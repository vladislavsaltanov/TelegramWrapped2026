import type { DeckTrack } from "@tgwrapped/contracts";
import { isTrackId, MAX_SEARCH_QUERY_LENGTH, MAX_TEXT_LENGTH } from "./api.ts";

export type SelectedTrack = DeckTrack;

export const MIN_SELECTED_TRACKS = 5;
export const MAX_SELECTED_TRACKS = 10;
export const SEGMENT_COUNT = 10;
export const SEGMENT_DURATION_MS = 30_000;

export type QueueEntry =
  { kind: "track"; track: SelectedTrack } | { kind: "default" };

export type SoundtrackMode = "user" | "default";

export interface SegmentQueueOptions {
  soundtrackEnabled?: boolean | undefined;
  segmentCount?: number | undefined;
  /** Injectable RNG in [0, 1) so tests can pin the shuffle. */
  random?: (() => number) | undefined;
}

/** Keeps only the three allowed metadata fields, never a preview URL. */
export function toSelectedTrack(track: {
  id: string;
  title: string;
  artist: string;
}): SelectedTrack {
  return { id: track.id, title: track.title, artist: track.artist };
}

export function sanitizeSelectedTracks(
  input: unknown,
  max = MAX_SELECTED_TRACKS,
): SelectedTrack[] {
  if (!Array.isArray(input)) return [];
  const limit = Math.max(0, Math.trunc(max));
  const result: SelectedTrack[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (result.length >= limit) break;
    if (typeof raw !== "object" || raw === null) continue;
    const { id, title, artist } = raw as Record<string, unknown>;
    if (
      !isTrackId(id) ||
      typeof title !== "string" ||
      title.length > MAX_TEXT_LENGTH ||
      typeof artist !== "string" ||
      artist.length > MAX_TEXT_LENGTH ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);
    result.push({ id, title, artist });
  }
  return result;
}

export function toggleSelectedTrack(
  selected: readonly SelectedTrack[],
  item: { id: string; title: string; artist: string },
  max = MAX_SELECTED_TRACKS,
): SelectedTrack[] {
  if (selected.some((track) => track.id === item.id)) {
    return selected.filter((track) => track.id !== item.id);
  }
  const [sanitized] = sanitizeSelectedTracks([item], 1);
  if (!sanitized) return [...selected];
  const limit = Math.max(1, Math.trunc(max));
  const current = sanitizeSelectedTracks(selected, limit);
  if (current.length >= limit) return current;
  return [...current, sanitized];
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const raw = random();
    const unit = Number.isFinite(raw)
      ? Math.min(0.999999, Math.max(0, raw))
      : 0;
    const swapIndex = Math.floor(unit * (index + 1));
    const current = out[index];
    const other = out[swapIndex];
    if (current !== undefined && other !== undefined) {
      out[index] = other;
      out[swapIndex] = current;
    }
  }
  return out;
}

/**
 * Assigns the selected tracks to every segment in random order. When fewer
 * tracks than segments are selected, the shuffled pool repeats (and is
 * reshuffled for each cycle, avoiding the same track twice in a row).
 * With zero tracks (or disabled soundtrack) every segment uses the default
 * generated score.
 */
export function buildSegmentQueue(
  selected: readonly SelectedTrack[],
  options: SegmentQueueOptions = {},
): QueueEntry[] {
  const segmentCount = Math.max(
    1,
    Math.trunc(options.segmentCount ?? SEGMENT_COUNT),
  );
  const enabled = options.soundtrackEnabled ?? true;
  const random = options.random ?? Math.random;
  const tracks = enabled
    ? sanitizeSelectedTracks(selected, MAX_SELECTED_TRACKS)
    : [];
  if (tracks.length === 0) {
    return Array.from({ length: segmentCount }, () => ({ kind: "default" }));
  }
  const queue: QueueEntry[] = [];
  let lastId: string | null = null;
  while (queue.length < segmentCount) {
    const pool = shuffled(tracks, random);
    if (tracks.length > 1 && pool[0]?.id === lastId) {
      const swapIndex = pool.findIndex((track) => track.id !== lastId);
      if (swapIndex > 0) {
        const first = pool[0];
        const other = pool[swapIndex];
        if (first && other) {
          pool[0] = other;
          pool[swapIndex] = first;
        }
      }
    }
    for (const track of pool) {
      if (queue.length >= segmentCount) break;
      queue.push({ kind: "track", track });
      lastId = track.id;
    }
  }
  return queue;
}

/** True when the selection is a valid custom soundtrack (0 or at least 5 tracks). */
export function isValidTrackSelection(count: number): boolean {
  return count === 0 || count >= MIN_SELECTED_TRACKS;
}

export function limitSearchQuery(value: string): string {
  return value.slice(0, MAX_SEARCH_QUERY_LENGTH);
}

/**
 * Appends new tracks to the existing selection without removing existing ones
 * and never exceeding `max` (clamped to MAX_SELECTED_TRACKS = 10) or duplicating IDs.
 */
export function mergeSelectedTracks(
  selected: readonly SelectedTrack[],
  additions: readonly SelectedTrack[],
  max = MAX_SELECTED_TRACKS,
): SelectedTrack[] {
  const limit = Math.max(1, Math.min(MAX_SELECTED_TRACKS, Math.trunc(max)));
  const merged: SelectedTrack[] = sanitizeSelectedTracks(selected, limit);
  const seen = new Set(merged.map((track) => track.id));
  for (const item of additions) {
    if (merged.length >= limit) break;
    const [clean] = sanitizeSelectedTracks([item], 1);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    merged.push(clean);
  }
  return merged;
}
