import { limitSearchQuery } from "../soundtrack/selection.ts";
import { texts } from "../ui/texts.ts";

export interface OcrTrackCandidate {
  id: string;
  query: string;
  title: string;
  artist: string;
  confidence: "high" | "low";
}

export const MAX_OCR_CANDIDATES = 60;

const HOMOGLYPH_TO_LATIN: Record<string, string> = {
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
};

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .split("")
    .map((ch) => HOMOGLYPH_TO_LATIN[ch] ?? ch)
    .join("")
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] ?? Math.max(m, n);
}

export function trackLineSimilarity(a: string, b: string): number {
  const ka = normalizeKey(a);
  const kb = normalizeKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const maxLen = Math.max(ka.length, kb.length);
  if (Math.abs(ka.length - kb.length) / maxLen > 0.12) {
    return 0;
  }
  return 1 - levenshtein(ka, kb) / maxLen;
}

export function cleanOcrLine(raw: string): string {
  let s = raw
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Leading list number or bullet (repeat twice for combined "1. • ...").
  for (let pass = 0; pass < 2; pass += 1) {
    s = s.replace(/^(?:[•●▪▫◦*·♪♫♩#✓✔]+\s+|\d{1,3}\s*[.)、:]\s*)/u, "");
  }
  // Trailing heart/menu icons first so badges/durations behind them are reachable.
  s = s.replace(/[\s\u2661\u2665\u25cb\u22ef\u2026]+$/u, "").trim();
  // Explicit content badge (before duration so "03:18 Explicit" loses both).
  s = s.replace(/\s*(?:\[E\]|\(E\)|Explicit)\s*$/iu, "").trim();
  // Trailing duration 3:45 or 01:03:45.
  s = s.replace(/\s+\d{1,2}:\d{2}(?::\d{2})?\s*$/u, "").trim();
  // Trailing heart/menu icons and ellipsis glyph.
  s = s.replace(/[\s♡♥♡○⋯…]+$/u, "").trim();
  return s.trim();
}

function isNoiseLine(clean: string): boolean {
  if (clean.length < 2) return true;
  if (!/[\p{L}]/u.test(clean)) return true;
  const norm = clean.toLowerCase().replace(/ё/g, "е").trim();
  const noise: readonly string[] = texts.ocr.noisePhrases;
  if (noise.includes(norm)) return true;
  // Header-like prefixes such as "Плейлист: ..." or "Плейлист — ..." on short lines.
  if (/^(?:плейлист|альбом|моя музыка)\s*[:—]\s*.{0,40}$/u.test(clean)) {
    return true;
  }
  return false;
}

export function parseTrackLine(
  raw: string,
): Omit<OcrTrackCandidate, "id"> | null {
  const clean = cleanOcrLine(raw);
  if (!clean || isNoiseLine(clean)) return null;

  let parts = clean.split(/\s+[—–-]\s+/u).filter((p) => p.trim().length > 0);
  if (parts.length < 2) {
    parts = clean.split(/\s*[|•]\s+/u).filter((p) => p.trim().length > 0);
  }

  if (parts.length >= 2) {
    const artist = (parts[0] ?? "").trim().slice(0, 80);
    const title = parts.slice(1).join(" - ").trim().slice(0, 100);
    const query = limitSearchQuery(`${artist} ${title}`.trim());
    if (artist.length === 0 || title.length === 0) return null;
    return {
      query,
      title,
      artist,
      confidence: query.length >= 5 ? "high" : "low",
    };
  }

  const single = limitSearchQuery(clean);
  const words = single.split(/\s+/u).filter((w) => w.length > 0);
  return {
    query: single,
    title: single,
    artist: "",
    confidence: single.length >= 4 && words.length >= 2 ? "high" : "low",
  };
}

const digitsOf = (s: string): string => s.replace(/\D/g, "");

/**
 * Conservative OCR-overlap fuzzy dedup: only long lines with identical digit
 * sequences and <=2 character edits (<=10%). Never merges distinct numbered
 * tracks like "Track 1" vs "Track 2".
 */
function isOverlapDuplicate(existingQuery: string, nextKey: string): boolean {
  const ek = normalizeKey(existingQuery);
  if (ek === nextKey) return true;
  const minLen = Math.min(ek.length, nextKey.length);
  const maxLen = Math.max(ek.length, nextKey.length);
  if (minLen < 14) return false;
  if (digitsOf(ek) !== digitsOf(nextKey)) return false;
  const dist = levenshtein(ek, nextKey);
  return dist <= 2 && dist / maxLen <= 0.1;
}

/**
 * Deduplicates candidate lists across overlapping screenshots (exact normalized
 * match or conservative non-numeric edit distance <=2), preserving first-seen
 * order and assigning sequential ids `ocr-0`...
 */
export function deduplicateTrackCandidates(
  candidates: readonly Omit<OcrTrackCandidate, "id">[],
  maxCandidates: number = MAX_OCR_CANDIDATES,
): OcrTrackCandidate[] {
  const out: OcrTrackCandidate[] = [];
  const seenExact = new Set<string>();
  const limit = Math.max(1, Math.min(200, Math.trunc(maxCandidates)));

  for (const parsed of candidates) {
    if (out.length >= limit) break;
    const key = normalizeKey(parsed.query);
    if (!key || seenExact.has(key)) continue;
    if (out.some((existing) => isOverlapDuplicate(existing.query, key))) {
      continue;
    }
    seenExact.add(key);
    out.push({ id: `ocr-${out.length}`, ...parsed });
  }
  return out;
}

/**
 * Extracts track candidates from multiple OCR page texts, deduplicating lines
 * that repeat due to overlapping scroll between screenshots. Preserves
 * first-seen order and caps output size.
 */
export function extractTrackCandidates(
  ocrPages: readonly string[],
  maxCandidates: number = MAX_OCR_CANDIDATES,
): OcrTrackCandidate[] {
  const parsed: Array<Omit<OcrTrackCandidate, "id">> = [];
  for (const page of ocrPages) {
    for (const rawLine of page.split(/\r?\n/u)) {
      const p = parseTrackLine(rawLine);
      if (p) parsed.push(p);
    }
  }
  return deduplicateTrackCandidates(parsed, maxCandidates);
}
