import type { SearchResponse } from "@tgwrapped/contracts";
import { isAbortError, type SoundtrackApiOptions } from "../soundtrack/api.ts";
import {
  type SelectedTrack,
  toSelectedTrack,
} from "../soundtrack/selection.ts";

export type OcrSearchFn = (
  query: string,
  options?: SoundtrackApiOptions,
) => Promise<SearchResponse>;

export interface OcrSearchCandidate {
  id: string;
  query: string;
  /** Present for unedited OCR rows so title and artist can be scored separately. */
  title?: string | undefined;
  artist?: string | undefined;
}

export interface OcrSearchMatch {
  candidateId: string;
  query: string;
  track: SelectedTrack | null;
}

export interface OcrSearchSummary {
  matches: OcrSearchMatch[];
  stoppedByRateLimit: boolean;
  aborted: boolean;
}

/** At most 20 sequential queries per batch stays under the 30/min IP rate cap. */
export const MAX_OCR_SEARCHES_PER_RUN = 20;

const HOMOGLYPH_FOLD: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  х: "x",
  у: "y",
  в: "b",
  к: "k",
  м: "m",
  н: "h",
  т: "t",
  з: "3",
};

function foldChars(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .split("")
    .map((ch) => HOMOGLYPH_FOLD[ch] ?? ch)
    .join("");
}

function compactKey(value: string): string {
  return foldChars(value)
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();
}

function normWords(value: string): Set<string> {
  return new Set(
    foldChars(value)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 2),
  );
}

function wordRecall(wanted: Set<string>, have: Set<string>): number {
  if (wanted.size === 0) return 0;
  let overlap = 0;
  for (const w of wanted) if (have.has(w)) overlap += 1;
  return overlap / wanted.size;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    prev = cur;
  }
  return prev[n] ?? Math.max(m, n);
}

function fuzzyRatio(a: string, b: string): number {
  const ka = compactKey(a);
  const kb = compactKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const maxLen = Math.max(ka.length, kb.length);
  return 1 - levenshtein(ka, kb) / maxLen;
}

function titleScoreOf(wantedTitle: string, itemTitle: string): number {
  const kw = compactKey(wantedTitle);
  const kh = compactKey(itemTitle);
  if (kw && kh && kw === kh) return 1;
  if (kw.length >= 4 && kh.length >= 4) {
    const shorter = Math.min(kw.length, kh.length);
    const longer = Math.max(kw.length, kh.length);
    if ((kh.includes(kw) || kw.includes(kh)) && shorter / longer >= 0.65) {
      return 0.88;
    }
  }
  const recall = wordRecall(normWords(wantedTitle), normWords(itemTitle));
  const fuzzy = fuzzyRatio(wantedTitle, itemTitle);
  return Math.max(recall, fuzzy >= 0.7 ? fuzzy : 0);
}

function artistScoreOf(wantedArtist: string, itemArtist: string): number {
  const options = wantedArtist
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const parts = options.length > 0 ? options : [wantedArtist];
  let best = 0;
  for (const opt of parts) {
    const ko = compactKey(opt);
    const kh = compactKey(itemArtist);
    let score = 0;
    if (ko && kh && ko === kh) score = 1;
    else if (
      ko.length >= 3 &&
      kh.length >= 3 &&
      (kh.includes(ko) || ko.includes(kh))
    )
      score = 0.92;
    else {
      const recall = wordRecall(normWords(opt), normWords(itemArtist));
      const fuzzy = fuzzyRatio(opt, itemArtist);
      score = Math.max(recall, fuzzy >= 0.5 ? fuzzy : 0);
    }
    if (score > best) best = score;
  }
  return best;
}

/**
 * Picks best track without confusing artist names with title words and without
 * returning popular wrong-artist tracks for mismatched OCR queries. When no
 * confident match exists returns undefined -> track: null (honest "not found").
 */
function bestItem(
  candidate: OcrSearchCandidate,
  items: SearchResponse["items"],
): SearchResponse["items"][number] | undefined {
  const hasTitle =
    typeof candidate.title === "string" && candidate.title.trim() !== "";
  const hasArtist =
    typeof candidate.artist === "string" && candidate.artist.trim() !== "";

  // User-edited or plain query fallback: homoglyph-folded word overlap on full text.
  if (!hasTitle && !hasArtist) {
    const wanted = normWords(candidate.query);
    let best: SearchResponse["items"][number] | undefined = items[0];
    let bestScore = 0;
    for (const item of items.slice(0, 15)) {
      const score = wordRecall(
        wanted,
        normWords(`${item.artist} ${item.title}`),
      );
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  const titleWanted = hasTitle
    ? (candidate.title ?? "").trim()
    : candidate.query.trim();
  let best: SearchResponse["items"][number] | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const item of items.slice(0, 15)) {
    const tScore = titleScoreOf(titleWanted, item.title);
    if (tScore < 0.5) continue;
    if (!hasArtist) {
      if (tScore > bestScore) {
        bestScore = tScore;
        best = item;
      }
      continue;
    }
    const aScore = artistScoreOf((candidate.artist ?? "").trim(), item.artist);
    // Reject wrong-artist matches (e.g. popular song with same title, other band).
    if (aScore < 0.34) continue;
    const combined = 0.65 * tScore + 0.35 * aScore;
    if (combined < 0.58) continue;
    if (combined > bestScore) {
      bestScore = combined;
      best = item;
    }
  }
  return best;
}

function errorCode(caught: unknown): string {
  if (typeof caught === "object" && caught !== null && "code" in caught) {
    const code = (caught as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "failed";
}

/**
 * Searches confirmed (user-verified) candidate queries via our Deezer proxy.
 * Runs strictly sequentially, at most maxQueries (<=20) per run so a single
 * run cannot exceed the 30 req/min server limit on its own. Stops early on
 * 429 rate_limited and never invents tracks for unsearched rows. Only search
 * text queries are sent — never images.
 */
export async function searchOcrCandidates(
  candidates: readonly OcrSearchCandidate[],
  search: OcrSearchFn,
  options: { signal?: AbortSignal; maxQueries?: number } = {},
): Promise<OcrSearchSummary> {
  const limit = Math.max(
    1,
    Math.min(MAX_OCR_SEARCHES_PER_RUN, Math.trunc(options.maxQueries ?? 20)),
  );
  const queue = candidates
    .map((c) => ({
      id: c.id,
      query: c.query.trim().slice(0, 100),
      ...(c.title !== undefined ? { title: c.title } : {}),
      ...(c.artist !== undefined ? { artist: c.artist } : {}),
    }))
    .filter((c) => c.query.length > 0)
    .slice(0, limit);

  const matches: OcrSearchMatch[] = [];
  let stoppedByRateLimit = false;
  let aborted = false;

  for (const item of queue) {
    if (options.signal?.aborted) {
      aborted = true;
      break;
    }
    try {
      const res = await search(item.query, { signal: options.signal });
      const best = bestItem(item, res.items);
      matches.push({
        candidateId: item.id,
        query: item.query,
        track: best ? toSelectedTrack(best) : null,
      });
    } catch (caught) {
      if (
        isAbortError(caught) ||
        errorCode(caught) === "aborted" ||
        options.signal?.aborted
      ) {
        aborted = true;
        break;
      }
      if (errorCode(caught) === "rate_limited") {
        stoppedByRateLimit = true;
        break;
      }
      matches.push({ candidateId: item.id, query: item.query, track: null });
    }
  }

  return {
    matches,
    stoppedByRateLimit,
    aborted: options.signal?.aborted ?? aborted,
  };
}
