import { limitSearchQuery } from "../soundtrack/selection.ts";
import { texts } from "../ui/texts.ts";
import {
  deduplicateTrackCandidates,
  type OcrTrackCandidate,
} from "./parseTrackLines.ts";
import type { TsvPageOptions } from "./parseTrackTsv.ts";

interface TableWord {
  left: number;
  top: number;
  right: number;
  bottom: number;
  height: number;
  conf: number;
  text: string;
  block: number;
  par: number;
  line: number;
}

interface NativeLine {
  words: TableWord[];
  mt: number;
}

export interface TableLayout {
  pitch: number;
  slotNumberTops: number[];
  titleColLeft: number;
  titleColRight: number;
  numberRight: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0
    ? ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2
    : (s[mid] ?? 0);
}

function parseTableWords(tsv: string): TableWord[] {
  const rows = tsv.split(/\r?\n/u);
  const out: TableWord[] = [];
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
    if (
      text === "" ||
      !Number.isFinite(left) ||
      !Number.isFinite(top) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    ) {
      continue;
    }
    out.push({
      left,
      top,
      right: left + width,
      bottom: top + height,
      height,
      conf: Number.isFinite(conf) ? conf : 50,
      text,
      block: Number(cols[2]) || 0,
      par: Number(cols[3]) || 0,
      line: Number(cols[4]) || 0,
    });
  }
  return out;
}

function buildTitleLines(
  words: readonly TableWord[],
  titleColLeft: number,
  titleColRight: number,
): NativeLine[] {
  const kept = words
    .filter(
      (w) =>
        w.left >= titleColLeft - 8 &&
        w.left < titleColRight &&
        /[\p{L}\p{N}]/u.test(w.text),
    )
    .sort((a, b) => a.top - b.top || a.left - b.left);

  const groups: TableWord[][] = [];
  for (const w of kept) {
    let placed = false;
    for (let gi = groups.length - 1; gi >= 0; gi -= 1) {
      const g = groups[gi];
      if (!g || g.length === 0) continue;
      const gTop = Math.min(...g.map((x) => x.top));
      const gBottom = Math.max(...g.map((x) => x.top + x.height));
      const overlap = Math.min(gBottom, w.bottom) - Math.max(gTop, w.top);
      const minH = Math.min(gBottom - gTop, w.height);
      if (overlap >= 0.5 * minH) {
        g.push(w);
        placed = true;
        break;
      }
      if (gTop > w.bottom) break;
    }
    if (!placed) groups.push([w]);
  }

  const lines: NativeLine[] = [];
  for (const g of groups) {
    const sorted = [...g].sort((a, b) => a.left - b.left);
    const mt = median(sorted.map((w) => w.top));
    lines.push({ words: sorted, mt });
  }
  lines.sort(
    (a, b) => a.mt - b.mt || (a.words[0]?.left ?? 0) - (b.words[0]?.left ?? 0),
  );
  return lines;
}

/** Assigns lines to disjoint slot windows defined by number-top anchors s. */
function slotWindows(s: number, p: number) {
  return {
    titleMin: s - 0.5 * p,
    titleMax: s - 0.11 * p,
    artistMin: s - 0.1 * p,
    artistMax: s + 0.42 * p,
  };
}

function latticeSlots(
  phase: number,
  pitch: number,
  pageHeight: number,
): number[] {
  const mMin = Math.floor((0 - phase) / pitch);
  const mMax = Math.ceil((pageHeight - phase) / pitch);
  const out: number[] = [];
  for (let m = mMin; m <= mMax; m += 1) out.push(phase + m * pitch);
  return out;
}

/**
 * Fits a regular vertical lattice to right-aligned standalone track numbers.
 * Recovers missing number slots because slots sit on the fitted lattice.
 */
function fitNumberLattice(tops: readonly number[]): {
  pitch: number;
  phase: number;
  inlierTops: number[];
} | null {
  const sorted = [...new Set(tops.map((t) => Math.round(t)))].sort(
    (a, b) => a - b,
  );
  const deduped: number[] = [];
  for (const t of sorted) {
    if (deduped.length === 0 || t - (deduped[deduped.length - 1] ?? 0) >= 20) {
      deduped.push(t);
    }
  }
  if (deduped.length < 3) return null;

  let best: {
    pitch: number;
    phase: number;
    count: number;
    err: number;
  } | null = null;

  const evalFit = (p: number, ph: number, tol: number) => {
    const inliers: number[] = [];
    let err = 0;
    for (const t of deduped) {
      const m = Math.round((t - ph) / p);
      const dist = Math.abs(t - (ph + m * p));
      if (dist <= tol) {
        inliers.push(t);
        err += dist;
      }
    }
    return { inliers, err };
  };

  for (let i = 0; i < deduped.length; i += 1) {
    const ti = deduped[i] ?? 0;
    for (let j = i + 1; j < deduped.length; j += 1) {
      const tj = deduped[j] ?? 0;
      const span = tj - ti;
      if (span < 30 || span > 1200) continue;
      for (let k = 1; k <= 6; k += 1) {
        const p = span / k;
        if (p < 32 || p > 160) continue;
        const { inliers, err } = evalFit(p, ti, Math.max(5, 0.13 * p));
        if (inliers.length < 3) continue;
        if (
          !best ||
          inliers.length > best.count ||
          (inliers.length === best.count && err < best.err)
        ) {
          best = { pitch: p, phase: ti, count: inliers.length, err };
        }
      }
    }
  }
  if (!best || best.count < 3 || best.count < 0.6 * deduped.length) return null;

  let pitch = best.pitch;
  let phase = best.phase;
  for (let pass = 0; pass < 2; pass += 1) {
    const inliers = evalFit(pitch, phase, Math.max(5, 0.13 * pitch)).inliers;
    const pairs = inliers.map((t) => ({
      m: Math.round((t - phase) / pitch),
      t,
    }));
    const n = pairs.length;
    if (n < 3) break;
    const sumM = pairs.reduce((s, x) => s + x.m, 0);
    const sumT = pairs.reduce((s, x) => s + x.t, 0);
    const sumMM = pairs.reduce((s, x) => s + x.m * x.m, 0);
    const sumMT = pairs.reduce((s, x) => s + x.m * x.t, 0);
    const denom = n * sumMM - sumM * sumM;
    if (Math.abs(denom) > 1e-6) {
      const pNew = (n * sumMT - sumM * sumT) / denom;
      if (pNew >= 32 && pNew <= 160) pitch = pNew;
    }
    phase = (sumT - pitch * sumM) / n;
  }
  const inlierTops = evalFit(pitch, phase, Math.max(5, 0.13 * pitch)).inliers;
  if (inlierTops.length < 3) return null;
  return { pitch, phase, inlierTops };
}

/**
 * Fallback lattice for crops/pages where OCR returned fewer than 3 number tokens:
 * pitch from title/artist line spacing or number-pair gaps, phase chosen by how
 * many lines fall into disjoint slot windows and form title+artist pairs.
 */
function fitLineLattice(
  lines: readonly NativeLine[],
  numberTops: readonly number[],
  pageHeight: number,
): { pitch: number; slotNumberTops: number[] } | null {
  if (lines.length < 6) return null;
  const mts = lines.map((l) => l.mt);
  const tripleGaps: number[] = [];
  for (let i = 0; i + 2 < mts.length; i += 1) {
    const g = (mts[i + 2] ?? 0) - (mts[i] ?? 0);
    if (g >= 40 && g <= 160) tripleGaps.push(g);
  }

  const pitchCandidates = new Set<number>();
  if (tripleGaps.length > 0) pitchCandidates.add(median(tripleGaps));
  for (let i = 0; i < numberTops.length; i += 1) {
    for (let j = i + 1; j < numberTops.length; j += 1) {
      const d = Math.abs((numberTops[j] ?? 0) - (numberTops[i] ?? 0));
      for (let k = 1; k <= 4; k += 1) {
        const p = d / k;
        if (p >= 32 && p <= 160) pitchCandidates.add(p);
      }
    }
  }
  const pitches = [...pitchCandidates]
    .map((p) => Math.round(p * 2) / 2)
    .filter((p) => p >= 32 && p <= 160);
  if (pitches.length === 0) return null;

  let best: { pitch: number; slotNumberTops: number[]; score: number } | null =
    null;

  for (const pitch of pitches) {
    const phases = new Set<number>();
    for (const mt of mts) phases.add(Math.round(mt + 0.21 * pitch));
    for (const nt of numberTops) phases.add(Math.round(nt));

    for (const rawPhase of phases) {
      const phase = rawPhase % pitch;
      const slots = latticeSlots(phase, pitch, pageHeight);
      let assigned = 0;
      let bothCount = 0;
      let numberHits = 0;
      const numTol = Math.max(5, 0.16 * pitch);
      for (const s of slots) {
        const w = slotWindows(s, pitch);
        let tLines = 0;
        let aLines = 0;
        for (const l of lines) {
          if (l.mt >= w.titleMin && l.mt <= w.titleMax) tLines += 1;
          else if (l.mt >= w.artistMin && l.mt <= w.artistMax) aLines += 1;
        }
        for (const nt of numberTops) {
          if (Math.abs(nt - s) <= numTol) numberHits += 1;
        }
        assigned += tLines + aLines;
        if (tLines > 0 && aLines > 0) bothCount += 1;
      }
      const score = assigned + bothCount * 0.5 + numberHits * 5;
      if (
        !best ||
        score > best.score + 1e-6 ||
        (Math.abs(score - best.score) <= 1e-6 &&
          slots.length < best.slotNumberTops.length)
      ) {
        best = { pitch, slotNumberTops: slots, score };
      }
    }
  }

  if (!best || best.score < 5) return null;
  return { pitch: best.pitch, slotNumberTops: best.slotNumberTops };
}

function detectLayoutFromWords(
  words: readonly TableWord[],
  options: TsvPageOptions,
): TableLayout | null {
  if (words.length < 12) return null;
  const imageWidth =
    options.imageWidth && options.imageWidth > 0
      ? options.imageWidth
      : Math.max(...words.map((w) => w.right));
  const pageHeight =
    options.imageHeight && options.imageHeight > 0
      ? options.imageHeight
      : Math.max(...words.map((w) => w.bottom));

  // Duration tokens indicate the mobile two-line layout handled elsewhere.
  const timeCount = words.filter((w) =>
    /^\d{1,2}[:.]\d{2}$/u.test(w.text),
  ).length;
  if (timeCount >= 2) return null;

  const numCandidates = words.filter(
    (w) =>
      w.left < 0.12 * imageWidth &&
      /^\d{1,4}$/u.test(w.text) &&
      w.conf >= 50 &&
      w.height >= 6 &&
      w.height <= 40,
  );

  let numberRight = 0;
  let numberTops: number[] = [];
  if (numCandidates.length > 0) {
    const rightClusters: Array<{ items: number[] }> = [];
    for (const w of [...numCandidates].sort((a, b) => a.right - b.right)) {
      const last = rightClusters[rightClusters.length - 1];
      const lastRight = last ? median(last.items) : Number.NEGATIVE_INFINITY;
      if (last && Math.abs(w.right - lastRight) <= 10) {
        last.items.push(w.right);
      } else {
        rightClusters.push({ items: [w.right] });
      }
    }
    rightClusters.sort((a, b) => b.items.length - a.items.length);
    const clusterRights = rightClusters[0]?.items ?? [];
    numberRight = median(clusterRights);
    numberTops = numCandidates
      .filter((w) => Math.abs(w.right - numberRight) <= 10)
      .map((w) => w.top);
  }

  const bins = new Map<number, number>();
  for (const w of words) {
    if (
      w.left <= numberRight + 10 ||
      w.text.length < 2 ||
      w.conf < 35 ||
      !/[\p{L}]/u.test(w.text)
    ) {
      continue;
    }
    const bin = Math.round(w.left / 5) * 5;
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  const entries = [...bins.entries()].sort((a, b) => a[0] - b[0]);
  const maxCount = entries.reduce((m, e) => Math.max(m, e[1]), 0);
  if (maxCount < 6) return null;
  // Title+artist column has two left-aligned lines per row (dominates album covers
  // with scattered text and single-line album/date columns). Tie-break leftmost.
  const peakEntry = entries.find(([, c]) => c === maxCount);
  if (!peakEntry) return null;

  const anchorWords = words.filter(
    (w) => Math.abs(w.left - peakEntry[0]) <= 10 && /[\p{L}]/u.test(w.text),
  );
  const titleColLeft = Math.round(median(anchorWords.map((w) => w.left)));

  let albumPeak: number | null = null;
  for (const [bin, count] of entries) {
    if (bin >= titleColLeft + 120 && count >= 3 && count >= 0.25 * maxCount) {
      albumPeak = bin;
      break;
    }
  }
  const titleColRight =
    albumPeak !== null
      ? albumPeak - 20
      : Math.min(0.85 * imageWidth, titleColLeft + 0.48 * imageWidth);

  const lines = buildTitleLines(words, titleColLeft, titleColRight);

  const numFit = fitNumberLattice(numberTops);
  if (numFit) {
    return {
      pitch: numFit.pitch,
      slotNumberTops: latticeSlots(numFit.phase, numFit.pitch, pageHeight),
      titleColLeft,
      titleColRight,
      numberRight,
    };
  }

  const lineFit = fitLineLattice(lines, numberTops, pageHeight);
  if (!lineFit) return null;
  return {
    pitch: lineFit.pitch,
    slotNumberTops: lineFit.slotNumberTops,
    titleColLeft,
    titleColRight,
    numberRight,
  };
}

export function detectTableTrackLayout(
  tsv: string,
  options: TsvPageOptions = {},
): TableLayout | null {
  return detectLayoutFromWords(parseTableWords(tsv), options);
}

function cleanTableTitle(raw: string): string {
  return raw
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s'‘’“”"•●▪▫◦·]+/u, "")
    .replace(/\s*(?:\[E\]|\(E\))\s*$/iu, "")
    .replace(/(?:\.\s*){2,}|…+\s*$/gu, "")
    .replace(/[\s.,;:—–-]+$/u, "")
    .trim();
}

function cleanTableArtist(raw: string): string {
  let s = raw
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const hadEllipsis = /(?:\.{2,}|…)\s*$/u.test(s);
  // Strip leading explicit badge token ("E" misread as B/4/9 or kept as E).
  const tokens = s.split(/\s+/u);
  const first = tokens[0] ?? "";
  const second = tokens[1] ?? "";
  const isBadge =
    tokens.length >= 2 &&
    ((/^(?:E|B|В|Ⓔ|\[E\])$/iu.test(first) && !/\d/.test(second)) ||
      /^(?:4|9)$/u.test(first));
  if (isBadge) {
    tokens.shift();
    s = tokens.join(" ");
  }
  s = s
    .replace(/(?:\.\s*){2,}|…+\s*$/gu, "")
    .replace(/[\s,;—–-]+$/u, "")
    .trim();
  // When artist list was truncated by the UI ("A, B, X..."), drop the cut tail item.
  if (hadEllipsis && s.includes(",")) {
    const parts = s
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      parts.pop();
      s = parts.join(", ");
    }
  }
  return s;
}

/**
 * Extracts tracks from multi-column playlist tables (standalone row number on
 * left, title over artist in middle column, optional album/date columns).
 * Returns null when the page is not a lattice table layout.
 */
export function tryExtractTableTrackCandidates(
  tsv: string,
  options: TsvPageOptions = {},
): OcrTrackCandidate[] | null {
  const words = parseTableWords(tsv);
  const layout = detectLayoutFromWords(words, options);
  if (!layout) return null;

  const lines = buildTitleLines(
    words,
    layout.titleColLeft,
    layout.titleColRight,
  );
  const p = layout.pitch;
  const noise: readonly string[] = texts.ocr.noisePhrases;
  const candidates: Array<Omit<OcrTrackCandidate, "id">> = [];
  let pairsFound = 0;

  for (const s of layout.slotNumberTops) {
    const w = slotWindows(s, p);
    const titleParts: string[] = [];
    for (const l of lines) {
      if (l.mt >= w.titleMin && l.mt <= w.titleMax) {
        titleParts.push(l.words.map((x) => x.text).join(" "));
      }
    }
    const title = cleanTableTitle(titleParts.join(" ")).slice(0, 100);
    if (title.length < 2 || !/[\p{L}\p{N}]/u.test(title)) continue;
    if (noise.includes(title.toLowerCase())) continue;

    const artistParts: string[] = [];
    for (const l of lines) {
      if (l.mt >= w.artistMin && l.mt <= w.artistMax) {
        artistParts.push(l.words.map((x) => x.text).join(" "));
      }
    }
    const artist = cleanTableArtist(artistParts.join(" ")).slice(0, 100);

    const firstArtist = (artist.split(",")[0] ?? "").trim();
    const query = limitSearchQuery(
      artist.length > 0 ? `${title} ${firstArtist}` : title,
    );
    const hasArtist = artist.length > 0 && /[\p{L}\p{N}]/u.test(artist);
    if (hasArtist) pairsFound += 1;
    candidates.push({
      query,
      title,
      artist,
      confidence: hasArtist ? "high" : "low",
    });
  }

  if (pairsFound < 2 || candidates.length < 3) return null;
  return deduplicateTrackCandidates(candidates);
}
