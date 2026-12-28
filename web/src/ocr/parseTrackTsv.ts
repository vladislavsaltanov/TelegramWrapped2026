import { limitSearchQuery } from "../soundtrack/selection.ts";
import { texts } from "../ui/texts.ts";
import {
  cleanOcrLine,
  deduplicateTrackCandidates,
  extractTrackCandidates,
  type OcrTrackCandidate,
  parseTrackLine,
} from "./parseTrackLines.ts";
import { tryExtractTableTrackCandidates } from "./parseTrackTableTsv.ts";

export interface OcrPageResult {
  text: string;
  tsv?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
}

interface TsvWord {
  left: number;
  top: number;
  width: number;
  height: number;
  conf: number;
  text: string;
}

export interface VisualLine {
  text: string;
  left: number;
  top: number;
  height: number;
  conf: number;
}

const NUM_TOKEN_RE = /^\d{1,3}[.)]$/u;
const TIME_TOKEN_RE = /^\d{1,2}[:.]\d{2}$/u;
const MENU_DOTS_RE = /^(?:\.{2,}|…+)$/u;
const NUMBERED_TITLE_RE = /^(\d{1,3})\s*[.)]\s+(.+)$/u;

export interface TsvPageOptions {
  imageWidth?: number | undefined;
  imageHeight?: number | undefined;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0
    ? ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2
    : (s[mid] ?? 0);
}

/**
 * Filters words BEFORE line grouping so album-cover text and status-bar icons
 * never glue onto title lines and "..." menu buttons on the right are dropped.
 * Text-column left edge is anchored on track-number / duration token positions.
 */
export function parseTsvVisualLines(
  tsv: string,
  options: TsvPageOptions = {},
): VisualLine[] {
  const rows = tsv.split(/\r?\n/u);
  const allWords: TsvWord[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.trim() === "") continue;
    const cols = row.split("\t");
    if (cols.length < 12 || Number(cols[0]) !== 5) continue;
    const left = Number(cols[6]);
    const top = Number(cols[7]);
    const width = Number(cols[8]);
    const height = Number(cols[9]);
    const conf = Number(cols[10]);
    const text = (cols[11] ?? "").trim();
    if (text === "" || !Number.isFinite(left) || !Number.isFinite(top))
      continue;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    ) {
      continue;
    }
    allWords.push({
      left,
      top,
      width,
      height,
      conf: Number.isFinite(conf) ? conf : 50,
      text,
    });
  }
  if (allWords.length === 0) return [];

  const imageWidth =
    options.imageWidth && options.imageWidth > 0
      ? options.imageWidth
      : Math.max(...allWords.map((w) => w.left + w.width));

  const numLefts = allWords
    .filter((w) => NUM_TOKEN_RE.test(w.text))
    .map((w) => w.left);
  const timeLefts = allWords
    .filter((w) => TIME_TOKEN_RE.test(w.text))
    .map((w) => w.left);
  let textColLeft = 0;
  let anchoredByNumbers = false;
  if (numLefts.length >= 2) {
    textColLeft = median(numLefts);
    anchoredByNumbers = true;
  } else if (timeLefts.length >= 2) {
    textColLeft = median(timeLefts);
  } else {
    const bins = new Map<number, number>();
    for (const w of allWords) {
      if (!/[\p{L}]/u.test(w.text) || w.text.length < 3 || w.conf < 40)
        continue;
      const bin = Math.round(w.left / 12) * 12;
      bins.set(bin, (bins.get(bin) ?? 0) + 1);
    }
    let bestBin = 0;
    let bestCount = 0;
    for (const [bin, count] of bins) {
      if (count > bestCount) {
        bestCount = count;
        bestBin = bin;
      }
    }
    textColLeft = bestBin;
  }

  const minLeft = Math.max(0, textColLeft - (anchoredByNumbers ? 8 : 30));
  const maxLeft = 0.86 * imageWidth;
  const filtered = allWords.filter((w) => {
    if (w.left < minLeft || w.left > maxLeft) return false;
    if (MENU_DOTS_RE.test(w.text)) return false;
    if (!/[\p{L}\p{N}]/u.test(w.text) && !/^[•·∙⋅|—–-]$/.test(w.text)) {
      return false;
    }
    return true;
  });

  filtered.sort((a, b) => a.top - b.top || a.left - b.left);
  const groups: TsvWord[][] = [];
  for (const w of filtered) {
    let placed = false;
    for (let gi = groups.length - 1; gi >= 0; gi -= 1) {
      const g = groups[gi];
      if (!g || g.length === 0) continue;
      const gTop = Math.min(...g.map((x) => x.top));
      const gBottom = Math.max(...g.map((x) => x.top + x.height));
      const overlap =
        Math.min(gBottom, w.top + w.height) - Math.max(gTop, w.top);
      const minH = Math.min(gBottom - gTop, w.height);
      if (overlap >= 0.5 * minH) {
        g.push(w);
        placed = true;
        break;
      }
      if (gTop > w.top + w.height) break;
    }
    if (!placed) groups.push([w]);
  }

  const lines: VisualLine[] = [];
  for (const g of groups) {
    const sorted = [...g].sort((a, b) => a.left - b.left);
    const text = sorted
      .map((w) => w.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    lines.push({
      text,
      left: sorted[0]?.left ?? 0,
      top: Math.min(...sorted.map((w) => w.top)),
      height: Math.max(...sorted.map((w) => w.height)),
      conf:
        sorted.reduce((sum, w) => sum + Math.max(0, w.conf), 0) /
        Math.max(1, sorted.length),
    });
  }
  lines.sort((a, b) => a.top - b.top || a.left - b.left);
  return lines;
}

function stripTitleEdge(s: string): string {
  return s
    .replace(/^[\s•·∙⋅|—–-]+/u, "")
    .replace(/[\s•·∙⋅|…]+$/u, "")
    .trim();
}

function isSeparatorToken(tok: string): boolean {
  return /^[•·∙⋅|.,—–-]{1,3}$/u.test(tok) && !/\d/.test(tok);
}

function cleanArtistWords(tokens: string[]): string {
  let rest = [...tokens];
  while (rest.length > 0 && isSeparatorToken(rest[0] ?? "")) {
    rest = rest.slice(1);
  }
  return stripTitleEdge(rest.join(" "));
}

function parseDurationMetaArtist(lineText: string): string | null {
  const tokens = lineText.split(/\s+/u).filter(Boolean);
  // Standard case: find duration token HH:MM within first 3 tokens (skip E/4/B badge junk before it).
  for (let i = 0; i < Math.min(3, tokens.length - 1); i += 1) {
    const tok = tokens[i] ?? "";
    if (/^\d{1,2}[:.]\d{2}([:.]\d{2})?$/.test(tok)) {
      const artist = cleanArtistWords(tokens.slice(i + 1));
      if (artist.length >= 2 && /[\p{L}]/u.test(artist)) return artist;
    }
  }
  // OCR-confused duration without colon: first token is a 4-6 digit run at line start.
  const first = tokens[0] ?? "";
  if (/^\d{4,6}$/.test(first) && tokens.length >= 2) {
    const artist = cleanArtistWords(tokens.slice(1));
    if (artist.length >= 2 && /[\p{L}]/u.test(artist)) return artist;
  }
  return null;
}

/**
 * Extracts track candidates from a Tesseract TSV page (numbered & unnumbered
 * two-line layouts, single-line Artist — Title fallback).
 */
export function extractTrackCandidatesFromTsv(
  tsv: string,
  options: TsvPageOptions = {},
): OcrTrackCandidate[] {
  const tableCandidates = tryExtractTableTrackCandidates(tsv, options);
  if (tableCandidates !== null) return tableCandidates;

  const textLines = parseTsvVisualLines(tsv, options);
  if (textLines.length === 0) return [];

  const numberedIndices: number[] = [];
  for (let i = 0; i < textLines.length; i += 1) {
    const line = textLines[i];
    if (line && NUMBERED_TITLE_RE.test(line.text)) numberedIndices.push(i);
  }

  const candidates: Array<Omit<OcrTrackCandidate, "id">> = [];
  const consumedMeta = new Set<number>();
  const consumedTitle = new Set<number>();

  const findMetaNearTitle = (
    titleIdx: number,
    nextNumberedIdx: number,
  ): { artist: string; metaIdx: number } | null => {
    const titleLine = textLines[titleIdx];
    if (!titleLine) return null;
    const distToNextNum = Math.max(
      40,
      (textLines[nextNumberedIdx]?.top ?? titleLine.top + 300) - titleLine.top,
    );
    const maxDy = Math.min(2.8 * titleLine.height, 0.45 * distToNextNum);
    for (let j = titleIdx + 1; j < nextNumberedIdx; j += 1) {
      const l = textLines[j];
      if (!l || consumedMeta.has(j)) continue;
      const dy = l.top - titleLine.top;
      if (dy > maxDy) break;
      if (NUMBERED_TITLE_RE.test(l.text)) break;
      const a = parseDurationMetaArtist(l.text);
      if (a !== null) return { artist: a, metaIdx: j };
    }
    return null;
  };

  if (numberedIndices.length >= 2) {
    for (let k = 0; k < numberedIndices.length; k += 1) {
      const lineIdx = numberedIndices[k];
      if (lineIdx === undefined) continue;
      const nextIdx = numberedIndices[k + 1] ?? textLines.length;
      const line = textLines[lineIdx];
      if (!line) continue;
      const m = line.text.match(NUMBERED_TITLE_RE);
      if (!m) continue;
      const title = stripTitleEdge(cleanOcrLine(m[2] ?? ""));
      if (title.length < 2) continue;
      consumedTitle.add(lineIdx);

      const meta = findMetaNearTitle(lineIdx, nextIdx);
      const artist = meta?.artist ?? "";
      if (meta) consumedMeta.add(meta.metaIdx);
      const confidence: "high" | "low" = artist.length > 0 ? "high" : "low";
      const query = limitSearchQuery(artist ? `${title} ${artist}` : title);
      candidates.push({
        query,
        title: title.slice(0, 100),
        artist: artist.slice(0, 100),
        confidence,
      });
    }

    // Rescue orphan metadata rows whose title's number token was misread by OCR.
    for (let j = 0; j < textLines.length; j += 1) {
      if (consumedMeta.has(j)) continue;
      const mLine = textLines[j];
      if (!mLine) continue;
      const artist = parseDurationMetaArtist(mLine.text);
      if (artist === null) continue;
      // Find closest unconsumed title line immediately above within tight dy.
      for (let t = j - 1; t >= 0; t -= 1) {
        const tLine = textLines[t];
        if (!tLine) continue;
        const dyUp = mLine.top - tLine.top;
        if (dyUp > Math.max(60, 2.8 * tLine.height)) break;
        if (dyUp < 0) continue;
        if (
          consumedTitle.has(t) ||
          NUMBERED_TITLE_RE.test(tLine.text) ||
          parseDurationMetaArtist(tLine.text) !== null
        ) {
          if (
            NUMBERED_TITLE_RE.test(tLine.text) ||
            parseDurationMetaArtist(tLine.text) !== null
          )
            break;
          continue;
        }
        const rawTitle = stripTitleEdge(cleanOcrLine(tLine.text));
        const title = rawTitle.replace(/^\S{1,4}[.,)]\s+/u, "").trim();
        if (title.length < 2) break;
        consumedMeta.add(j);
        consumedTitle.add(t);
        candidates.push({
          query: limitSearchQuery(`${title} ${artist}`),
          title: title.slice(0, 100),
          artist: artist.slice(0, 100),
          confidence: "low",
        });
        break;
      }
    }

    return deduplicateTrackCandidates(candidates);
  }

  // Non-numbered mode: pair title line with close duration+artist line below it.
  for (let i = 0; i < textLines.length - 1; i += 1) {
    const line = textLines[i];
    if (!line || consumedTitle.has(i)) continue;
    if (parseDurationMetaArtist(line.text) !== null) continue;
    const meta = findMetaNearTitle(i, textLines.length);
    if (meta === null) continue;
    const title = stripTitleEdge(cleanOcrLine(line.text));
    if (title.length < 2) continue;
    const noise: readonly string[] = texts.ocr.noisePhrases;
    if (noise.includes(title.toLowerCase())) continue;
    consumedTitle.add(i);
    consumedMeta.add(meta.metaIdx);
    candidates.push({
      query: limitSearchQuery(`${title} ${meta.artist}`),
      title: title.slice(0, 100),
      artist: meta.artist.slice(0, 100),
      confidence: "high",
    });
  }

  for (let i = 0; i < textLines.length; i += 1) {
    if (consumedTitle.has(i) || consumedMeta.has(i)) continue;
    const line = textLines[i];
    if (!line) continue;
    if (parseDurationMetaArtist(line.text) !== null) continue;
    const parsed = parseTrackLine(line.text);
    if (parsed) {
      candidates.push(parsed);
    }
  }

  return deduplicateTrackCandidates(candidates);
}

export function parseOcrPagesToCandidates(
  pages: readonly OcrPageResult[],
  maxCandidates = 60,
): OcrTrackCandidate[] {
  const combined: Array<Omit<OcrTrackCandidate, "id">> = [];
  for (const page of pages) {
    if (page.tsv && page.tsv.trim() !== "") {
      const fromTsv = extractTrackCandidatesFromTsv(page.tsv, {
        imageWidth: page.width,
        imageHeight: page.height,
      });
      if (fromTsv.length > 0) {
        combined.push(
          ...fromTsv.map(({ query, title, artist, confidence }) => ({
            query,
            title,
            artist,
            confidence,
          })),
        );
        continue;
      }
    }
    if (page.text.trim() !== "") {
      combined.push(
        ...extractTrackCandidates([page.text]).map(
          ({ query, title, artist, confidence }) => ({
            query,
            title,
            artist,
            confidence,
          }),
        ),
      );
    }
  }
  return deduplicateTrackCandidates(combined, maxCandidates);
}
