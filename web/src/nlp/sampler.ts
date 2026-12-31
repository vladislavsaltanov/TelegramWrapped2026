import type { NameScrubber } from "../share/scrub.ts";
import type { MessageRecord } from "../shared/pipeline.ts";
import { fnv1a32, mulberry32 } from "../shared/seed.ts";
import { scrubTextForNlp } from "./deidentify.ts";

export interface NlpSampleItem {
  /** Unique item index within the whole sample (0..N-1), echoed by server. */
  i: number;
  /** Already locally de-identified text window (no names, phones, links, geo). */
  text: string;
  /** Local mapped participant id (e.g. p1) — encrypted into `author` only at send time. */
  participantId: string;
  /** Optional emoji tag for emoji-context semantics (local only, never sent). */
  emoji?: string;
}

export interface NlpSampleOptions {
  chatId: string | null;
  year: number;
  participantIds: readonly string[];
  topEmoji?: readonly { e: string; c: number }[];
  scrubber: NameScrubber;
  /** Author id mapping (raw -> mapped deck id); defaults to identity. */
  mapAuthorId?: (id: string) => string;
  maxItems?: number;
  perPersonWindows?: number;
}

/**
 * Deterministic per-chat sample of context windows, de-identified in memory.
 * Used inside the parser Worker so main thread never re-parses result.json.
 */
export function buildNlpSample(
  messages: readonly MessageRecord[],
  options: NlpSampleOptions,
): NlpSampleItem[] {
  // 900 windows was too thin for a 90k-message chat; 5000 windows (~10-15k
  // messages) give the tone/mood model a representative sample.
  const maxItems = Math.min(5000, Math.max(8, options.maxItems ?? 5000));
  const mapAuthor = options.mapAuthorId ?? ((id: string) => id);
  const allowed = new Set(options.participantIds);
  const rng = mulberry32(
    fnv1a32(`${options.chatId ?? "chat"}|${options.year}|nlp-sample`),
  );

  interface RawWindow {
    participantId: string;
    month: string;
    text: string;
    emoji?: string;
  }

  const byAuthor = new Map<string, MessageRecord[]>();
  for (const m of messages) {
    if (!m.day.startsWith(`${options.year}-`)) continue;
    const pid = mapAuthor(m.authorId);
    if (allowed.size > 0 && !allowed.has(pid)) continue;
    const list = byAuthor.get(pid) ?? [];
    list.push(m);
    byAuthor.set(pid, list);
  }

  const topEmojiChars = (options.topEmoji ?? [])
    .slice(0, 10)
    .map((item) => item.e)
    .filter((e) => e.length > 0);

  const pools: RawWindow[][] = [];
  const emojiPools: RawWindow[][] = [];
  // Pool cap: explicit perPersonWindows honored; otherwise keep full pool up to maxItems
  // so round-robin redistribution can fill budget fairly across talkative authors.
  const poolCap = options.perPersonWindows ?? maxItems;

  for (const pid of options.participantIds) {
    const list = byAuthor.get(pid);
    if (!list || list.length === 0) continue;
    const sorted = [...list].sort((a, b) => a.timestampSec - b.timestampSec);
    const windows: RawWindow[] = [];
    const emojiWindows: RawWindow[] = [];

    for (let start = 0; start < sorted.length; ) {
      const first = sorted[start];
      if (!first) break;
      const parts: string[] = [];
      let end = start;

      while (end < sorted.length && end < start + 3 && parts.length < 3) {
        const cur = sorted[end];
        if (!cur) break;
        if (
          cur.authorId !== first.authorId ||
          (cur.timestampSec - first.timestampSec > 900 && parts.length > 0)
        ) {
          break;
        }
        const scrubbed = scrubTextForNlp(cur.text, options.scrubber);
        if (scrubbed.length >= 6) parts.push(scrubbed);

        end += 1;
      }
      if (end === start) end = start + 1;
      start = end;

      if (parts.length === 0) continue;
      const joined = parts.join(", ").slice(0, 900);
      if (joined.length < 10) continue;
      const entry: RawWindow = {
        participantId: pid,
        month: first.day.slice(0, 7),
        text: joined,
      };
      windows.push(entry);

      const matchedEmoji = topEmojiChars.find((e) => joined.includes(e));
      if (matchedEmoji !== undefined) {
        emojiWindows.push({ ...entry, emoji: matchedEmoji });
      }
    }

    if (windows.length === 0) continue;
    // Stratify by month: shuffle each month's pool, then round-robin months.
    const byMonth = new Map<string, RawWindow[]>();
    for (const w of windows) {
      const bucket = byMonth.get(w.month) ?? [];
      bucket.push(w);
      byMonth.set(w.month, bucket);
    }
    for (const bucket of byMonth.values()) {
      for (let i = bucket.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const a = bucket[i];
        const b = bucket[j];
        if (a && b) {
          bucket[i] = b;
          bucket[j] = a;
        }
      }
    }
    const months = [...byMonth.keys()].sort();
    const selected: RawWindow[] = [];
    let round = 0;
    while (selected.length < poolCap && round < 100_000) {
      let addedThisRound = 0;
      for (const month of months) {
        const bucket = byMonth.get(month);
        const item = bucket?.[round];
        if (item) {
          selected.push(item);
          addedThisRound += 1;
          if (selected.length >= poolCap) break;
        }
      }
      if (addedThisRound === 0) break;
      round += 1;
    }
    pools.push(selected);

    // Up to 6 windows per distinct emoji per author, kept in separate pool.
    const seenEmojiCount = new Map<string, number>();
    const authorEmoji: RawWindow[] = [];
    for (const ew of emojiWindows) {
      const e = ew.emoji;
      if (!e) continue;
      const c = seenEmojiCount.get(e) ?? 0;
      if (c >= 6) continue;
      seenEmojiCount.set(e, c + 1);
      authorEmoji.push(ew);
    }
    emojiPools.push(authorEmoji);
  }

  // Emoji-context windows get at most ~10% of budget (cap 60) so conversational
  // context dominates mood/tilt/style/topic/manner/focus aggregation.
  const emojiBudget = Math.min(400, Math.floor(maxItems * 0.1));
  const pickedEmojiWindows: RawWindow[] = [];
  for (
    let round = 0;
    pickedEmojiWindows.length < emojiBudget && round < 100_000;
    round += 1
  ) {
    let added = 0;
    for (const ep of emojiPools) {
      const item = ep[round];
      if (item && pickedEmojiWindows.length < emojiBudget) {
        pickedEmojiWindows.push(item);
        added += 1;
      }
    }
    if (added === 0) break;
  }

  // Conversational windows fill all remaining budget fairly: round-robin across
  // authors and redistribute unused slots from quiet authors to active ones.
  const convBudget = Math.max(0, maxItems - pickedEmojiWindows.length);
  const pickedAuthorWindows: RawWindow[] = [];
  for (
    let round = 0;
    pickedAuthorWindows.length < convBudget && round < 100_000;
    round += 1
  ) {
    let added = 0;
    for (const pool of pools) {
      const item = pool[round];
      if (item && pickedAuthorWindows.length < convBudget) {
        pickedAuthorWindows.push(item);
        added += 1;
      }
    }
    if (added === 0) break;
  }

  // Shuffle deterministic item order so jobs aren't grouped by person.
  const combined: RawWindow[] = [...pickedAuthorWindows, ...pickedEmojiWindows];
  for (let i = combined.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = combined[i];
    const b = combined[j];
    if (a && b) {
      combined[i] = b;
      combined[j] = a;
    }
  }

  return combined.map((w, index) => ({
    i: index,
    text: w.text,
    participantId: w.participantId,
    ...(w.emoji !== undefined ? { emoji: w.emoji } : {}),
  }));
}
