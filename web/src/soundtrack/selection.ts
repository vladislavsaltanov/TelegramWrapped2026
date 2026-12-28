import type { DeckTrack } from "@tgwrapped/contracts";
import { isTrackId, MAX_SEARCH_QUERY_LENGTH, MAX_TEXT_LENGTH } from "./api.ts";

export type SelectedTrack = DeckTrack;

export const MAX_SELECTED_TRACKS = 10;
export const SEGMENT_COUNT = 10;
export const SEGMENT_DURATION_MS = 30_000;

export type QueueEntry =
  { kind: "track"; track: SelectedTrack } | { kind: "default" };

export type SoundtrackMode = "user" | "default";

export interface SegmentQueueOptions {
  soundtrackEnabled?: boolean | undefined;
  segmentCount?: number | undefined;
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

export function buildSegmentQueue(
  selected: readonly SelectedTrack[],
  options: SegmentQueueOptions = {},
): QueueEntry[] {
  const segmentCount = Math.max(
    1,
    Math.trunc(options.segmentCount ?? SEGMENT_COUNT),
  );
  const enabled = options.soundtrackEnabled ?? true;
  const tracks = enabled
    ? sanitizeSelectedTracks(
        selected,
        Math.min(segmentCount, MAX_SELECTED_TRACKS),
      )
    : [];
  const queue: QueueEntry[] = [];
  for (let index = 0; index < segmentCount; index++) {
    const track = tracks[index];
    queue.push(track ? { kind: "track", track } : { kind: "default" });
  }
  return queue;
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
