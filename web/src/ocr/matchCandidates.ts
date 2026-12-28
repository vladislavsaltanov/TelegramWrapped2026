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

function normWords(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/ё/g, "е")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 2),
  );
}

function bestItem(
  query: string,
  items: SearchResponse["items"],
): SearchResponse["items"][number] | undefined {
  const wanted = normWords(query);
  let best = items[0];
  let bestScore = -1;
  for (const item of items.slice(0, 10)) {
    const combined = `${item.artist} ${item.title}`;
    const have = normWords(combined);
    let overlap = 0;
    for (const w of wanted) if (have.has(w)) overlap += 1;
    const score = wanted.size > 0 ? overlap / wanted.size : 0;
    if (score > bestScore) {
      bestScore = score;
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
  candidates: readonly { id: string; query: string }[],
  search: OcrSearchFn,
  options: { signal?: AbortSignal; maxQueries?: number } = {},
): Promise<OcrSearchSummary> {
  const limit = Math.max(
    1,
    Math.min(MAX_OCR_SEARCHES_PER_RUN, Math.trunc(options.maxQueries ?? 20)),
  );
  const queue = candidates
    .map((c) => ({ id: c.id, query: c.query.trim().slice(0, 100) }))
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
      const best = bestItem(item.query, res.items);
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
