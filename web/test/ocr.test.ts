import type { SearchResponse } from "@tgwrapped/contracts";
import { describe, expect, it, vi } from "vitest";
import ocrManifest from "../../scripts/ocr-assets-manifest.json" with {
  type: "json",
};
import { searchOcrCandidates } from "../src/ocr/matchCandidates.ts";
import {
  cleanOcrLine,
  extractTrackCandidates,
  parseTrackLine,
  trackLineSimilarity,
} from "../src/ocr/parseTrackLines.ts";
import { parseOcrPagesToCandidates } from "../src/ocr/parseTrackTsv.ts";
import { mergeSelectedTracks } from "../src/soundtrack/selection.ts";

function okResponse(
  query: string,
  extra: Array<{ id: string; title: string; artist: string }> = [],
): SearchResponse {
  const items: SearchResponse["items"] = [
    ...extra.map((it) => ({
      ...it,
      preview: "https://cdn.example/preview.mp3",
    })),
    {
      id: `t-${query}`,
      title: query,
      artist: "Исполнитель",
      preview: "https://cdn.example/preview.mp3",
    },
  ];
  return { items };
}

describe("OCR track line parser and overlap deduplication (A5.2)", () => {
  it("cleans list indices, bullets, trailing durations and badges", () => {
    expect(cleanOcrLine("1. Кино — Ночь 3:45")).toBe("Кино — Ночь");
    expect(cleanOcrLine("12) Aurora — Северный свет 03:18 Explicit")).toBe(
      "Aurora — Северный свет",
    );
    expect(cleanOcrLine("• Лана — Песня 4:12 ♡")).toBe("Лана — Песня");
  });

  it("filters app UI headers and non-track noise lines", () => {
    const pages = [
      [
        "Моя музыка",
        "Плейлисты",
        "Треки",
        "3:45",
        "12",
        "Кино — Ночь",
        "Aurora — Северный свет",
      ].join("\n"),
    ];
    const candidates = extractTrackCandidates(pages);
    expect(candidates.map((c) => c.query)).toEqual([
      "Кино Ночь",
      "Aurora Северный свет",
    ]);
  });

  it("deduplicates overlapping lines across scrolled screenshots within one batch", () => {
    const shot1 = [
      "1. Alpha — Первый трек",
      "2. Beta — Второй трек",
      "3. Gamma — Третий трек",
      "4. Delta — Четвёртый трек",
    ].join("\n");
    // Overlapping last 2 rows (with slight OCR character noise on one) + new rows.
    const shot2 = [
      "1. Beta — Второй трек",
      "2. Gamma — Третий трек",
      "3. Epsilon — Пятый трек",
      "4. Zeta — Шестой трек",
    ].join("\n");
    const out = extractTrackCandidates([shot1, shot2]);
    const queries = out.map((c) => c.query);
    expect(new Set(queries).size).toBe(6);
    expect(queries.some((q) => q.includes("Beta"))).toBe(true);
    expect(queries.some((q) => q.includes("Epsilon"))).toBe(true);

    // Fuzzy near-duplicate (1-char OCR mistake on a longer line) also merges.
    const near = extractTrackCandidates([
      "Колокольный звон над вечерним городом",
      "Колокольный звон над вечернем городом",
    ]);
    expect(near).toHaveLength(1);
    // Different track numbers NEVER merge, even when text is almost identical.
    const numbered = extractTrackCandidates([
      "Track 01 — Beautiful morning song title",
      "Track 02 — Beautiful morning song title",
    ]);
    expect(numbered).toHaveLength(2);
    expect(trackLineSimilarity("Колокольный звон", "Колокольный звон")).toBe(1);
  });

  it("keeps artist/title fields and never exceeds query length or candidate cap", () => {
    const parsed = parseTrackLine("Исполнитель — Название");
    expect(parsed).toEqual({
      query: "Исполнитель Название",
      title: "Название",
      artist: "Исполнитель",
      confidence: "high",
    });
    const long = parseTrackLine(`${"д".repeat(150)} ${"с".repeat(40)}`);
    expect(long?.query.length).toBeLessThanOrEqual(100);

    const bigPage = Array.from(
      { length: 200 },
      (_, i) => `Artist${i} — Unique title number ${i}`,
    ).join("\n");
    expect(extractTrackCandidates([bigPage]).length).toBe(60);
  });
});

describe("OCR search matching (no image ever sent, sequential, rate-limit safe)", () => {
  it("sends only trimmed text queries via searchFn, strips preview URLs from selected tracks, and picks best overlap", async () => {
    const search = vi.fn(async (query: string, options?: unknown) => {
      expect(typeof query).toBe("string");
      expect(query.length).toBeLessThanOrEqual(100);
      expect(options).toBeDefined();
      if (query === "alpha") {
        return okResponse(query, [
          { id: "exact-1", title: "Alpha", artist: "Someone" },
          { id: "other", title: "Beta", artist: "Other" },
        ]);
      }
      return okResponse(query);
    });
    const summary = await searchOcrCandidates(
      [
        { id: "a", query: "alpha" },
        { id: "b", query: "beta track" },
      ],
      search,
    );
    expect(summary.stoppedByRateLimit).toBe(false);
    expect(search).toHaveBeenCalledTimes(2);
    expect(summary.matches).toHaveLength(2);
    expect(summary.matches[0]?.track?.id).toBe("exact-1");
    // Only metadata {id,title,artist} — never preview URLs in selected tracks.
    for (const m of summary.matches) {
      expect(m.track).not.toBeNull();
      expect(Object.keys(m.track ?? {}).sort()).toEqual([
        "artist",
        "id",
        "title",
      ]);
    }
  });

  it("stops on rate_limited without inventing tracks for remaining rows and caps maxQueries at 20", async () => {
    const search = vi.fn(async (query: string) => {
      if (query === "q2") {
        throw Object.assign(new Error("too many"), { code: "rate_limited" });
      }
      return okResponse(query);
    });
    const candidates = Array.from({ length: 40 }, (_, i) => ({
      id: `c${i}`,
      query: `q${i}`,
    }));
    const summary = await searchOcrCandidates(candidates, search, {
      maxQueries: 100, // caller asks 100, implementation clamps to <=20
    });
    expect(summary.stoppedByRateLimit).toBe(true);
    expect(search).toHaveBeenCalledTimes(3); // q0 ok, q1 ok, q2 -> 429 stop
    expect(summary.matches).toHaveLength(2);
    expect(summary.matches.every((m) => m.track !== null)).toBe(true);

    const okSearch = vi.fn(async (q: string) => okResponse(q));
    await searchOcrCandidates(candidates, okSearch, { maxQueries: 999 });
    expect(okSearch.mock.calls.length).toBeLessThanOrEqual(20);
  });

  it("aborts promptly when AbortSignal is already aborted", async () => {
    const search = vi.fn(async (q: string) => okResponse(q));
    const controller = new AbortController();
    controller.abort();
    const summary = await searchOcrCandidates(
      [{ id: "x", query: "abc" }],
      search,
      { signal: controller.signal },
    );
    expect(search).not.toHaveBeenCalled();
    expect(summary.aborted).toBe(true);
    expect(summary.matches).toEqual([]);
  });
});

describe("mergeSelectedTracks respects 10-track limit", () => {
  it("appends new unique IDs without removing existing ones or exceeding 10", () => {
    const existing = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      title: `T${i}`,
      artist: `A${i}`,
    }));
    const incoming = Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      title: `T${i}`,
      artist: `A${i}`,
    }));
    const merged = mergeSelectedTracks(existing, incoming, 10);
    expect(merged).toHaveLength(10);
    expect(merged.slice(0, 8)).toEqual(existing);
    expect(new Set(merged.map((t) => t.id)).size).toBe(10);
    // Merge result never contains preview field.
    expect(
      merged.every(
        (t) => Object.keys(t).sort().join(",") === "artist,id,title",
      ),
    ).toBe(true);
  });
});

describe("OCR asset manifest (CI-safe, no network needed)", () => {
  it("pins a full git commit SHA and 64-hex SHA-256 digests for rus and eng", () => {
    const manifest = ocrManifest;
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.keys(manifest.files).sort()).toEqual([
      "eng.traineddata.gz",
      "rus.traineddata.gz",
    ]);
    for (const entry of Object.values(manifest.files)) {
      expect(entry.rawSha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

function makeSyntheticTsv(
  items: Array<{ left: number; top: number; text: string; conf?: number }>,
): string {
  const header =
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const lines = [header, "1\t1\t0\t0\t0\t0\t0\t0\t864\t1920\t-1\t"];
  items.forEach((item, i) => {
    const cols = [
      "5",
      "1",
      String(Math.floor(i / 4) + 1),
      "1",
      String((i % 4) + 1),
      "1",
      String(item.left),
      String(item.top),
      "20",
      String(Math.round(item.text.length * 11)),
      String(item.conf ?? 90),
      item.text,
    ];
    // 12 columns: level,page,block,par,line,word,left,top,width,height,conf,text
    const fixed = [
      cols[0],
      cols[1],
      cols[2],
      cols[3],
      cols[4],
      cols[5],
      cols[6],
      cols[7],
      "20",
      "22",
      cols[10],
      cols[11],
    ];
    lines.push(fixed.join("\t"));
  });
  return lines.join("\n");
}

describe("TSV two-line track screenshot parser (synthetic fixtures)", () => {
  const tracks = [
    { num: 74, title: "Amber Road", artist: "Quartz Valley" },
    { num: 75, title: "Mist Signal", artist: "Nebula Winds" },
    { num: 76, title: "Glass Harbor", artist: "Tundra Choir" },
    { num: 77, title: "Paper Beacon", artist: "Cobalt Pines" },
    { num: 78, title: "Velvet Orbit", artist: "Silver Foxglove" },
    { num: 79, title: "Lunar Drift", artist: "Harbor Lights" },
  ];

  it("pairs title line with duration+artist below, ignores covers, menu dots and playlist headers", () => {
    const items: Array<{
      left: number;
      top: number;
      text: string;
      conf?: number;
    }> = [
      { left: 68, top: 40, text: "20:28" },
      { left: 130, top: 160, text: "Synthetic" },
      { left: 250, top: 160, text: "Playlist" },
    ];
    tracks.forEach((t, k) => {
      const yTitle = 300 + k * 148;
      items.push({ left: 50, top: yTitle + 4, text: "COVERTEXT" });
      items.push({ left: 198, top: yTitle, text: `${t.num}.` });
      let x = 250;
      for (const w of t.title.split(" ")) {
        items.push({ left: x, top: yTitle + 2, text: w });
        x += w.length * 13 + 12;
      }
      items.push({ left: 795, top: yTitle, text: "..." });
      const yMeta = yTitle + 44;
      if (k === 2) items.push({ left: 206, top: yMeta, text: "E" });
      if (k === 4) items.push({ left: 204, top: yMeta, text: "4" });
      const timeLeft = k === 2 || k === 4 ? 235 : 199;
      const timeText = k === 5 ? "03.04" : "03:32";
      items.push({ left: timeLeft, top: yMeta, text: timeText });
      if (k !== 3) {
        items.push({ left: timeLeft + 48, top: yMeta, text: "•" });
      }
      let ax = timeLeft + 68;
      for (const w of t.artist.split(" ")) {
        items.push({ left: ax, top: yMeta, text: w });
        ax += w.length * 12 + 12;
      }
    });
    const tsv = makeSyntheticTsv(items);
    const cands = parseOcrPagesToCandidates([
      { text: "", tsv, width: 864, height: 1920 },
    ]);
    expect(cands).toHaveLength(tracks.length);
    for (let k = 0; k < tracks.length; k += 1) {
      expect(cands[k]?.title).toBe(tracks[k]?.title);
      expect(cands[k]?.artist).toBe(tracks[k]?.artist);
      expect(cands[k]?.confidence).toBe("high");
      expect(cands[k]?.query).not.toContain("COVERTEXT");
      expect(cands[k]?.query).not.toContain("Playlist");
    }
  });

  it("handles colonless digit duration, orphan row after misread number and incomplete bottom row without cross-track mixup", () => {
    const items: Array<{ left: number; top: number } & { text: string }> = [];
    const addTrack = (
      numText: string,
      title: string,
      metaTokens: string[],
      y: number,
    ) => {
      items.push({ left: 198, top: y, text: numText });
      let x = 250;
      for (const w of title.split(" ")) {
        items.push({ left: x, top: y + 2, text: w });
        x += w.length * 12 + 10;
      }
      if (metaTokens.length > 0) {
        let mx = 199;
        for (const mt of metaTokens) {
          items.push({ left: mx, top: y + 44, text: mt });
          mx += mt.length * 12 + 12;
        }
      }
    };
    addTrack("10.", "North Pier", ["03:10", "•", "First", "Crew"], 300);
    // Middle row number misread with letter O -> orphan rescue, not merged into row above.
    addTrack("O2.", "Middle Beacon", ["03:11", "•", "Second", "Voice"], 448);
    // Duration misread as 5 digits without colon + dot bullet.
    addTrack("12.", "Third Valley", ["031112", ".", "Third", "Band"], 596);
    // Incomplete bottom row with no metadata below.
    addTrack("13.", "Bottom Cut", [], 1800);
    const cands = parseOcrPagesToCandidates([
      { text: "", tsv: makeSyntheticTsv(items), width: 864, height: 1920 },
    ]);
    const byTitle = new Map(cands.map((c) => [c.title, c]));
    expect(byTitle.get("North Pier")?.artist).toBe("First Crew");
    expect(byTitle.get("Middle Beacon")?.artist).toBe("Second Voice");
    expect(byTitle.get("Middle Beacon")?.confidence).toBe("low");
    expect(byTitle.get("Third Valley")?.artist).toBe("Third Band");
    expect(byTitle.get("Bottom Cut")?.confidence).toBe("low");
    // Crucially, row above orphan kept its own artist (no neighbor shift).
    expect(byTitle.get("North Pier")?.artist).not.toContain("Second");
  });

  it("pairs non-numbered two-line rows and supports single-line Artist — Title lines", () => {
    const items = [
      { left: 210, top: 300, text: "Amber" },
      { left: 280, top: 300, text: "Sky" },
      { left: 210, top: 344, text: "03:14" },
      { left: 260, top: 344, text: "•" },
      { left: 282, top: 344, text: "Glass" },
      { left: 350, top: 344, text: "Harbor" },
      { left: 210, top: 480, text: "Paper Moon — Distant Road" },
      { left: 210, top: 640, text: "Silver Lining — Open Path" },
    ];
    const cands = parseOcrPagesToCandidates([
      { text: "", tsv: makeSyntheticTsv(items), width: 864, height: 1920 },
    ]);
    const titles = cands.map((c) => c.title);
    expect(titles).toContain("Amber Sky");
    expect(cands.find((c) => c.title === "Amber Sky")?.artist).toBe(
      "Glass Harbor",
    );
    expect(titles).toContain("Distant Road");
    expect(titles).toContain("Open Path");
  });
});
