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

function makeTableWordTsv(
  items: Array<{ left: number; top: number; text: string; conf?: number }>,
): string {
  const header =
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const lines = [header, "1\t1\t0\t0\t0\t0\t0\t0\t740\t520\t-1\t"];
  let prevTop = -999;
  let lineId = 0;
  let wordNum = 0;
  let blockId = 0;
  for (const item of items) {
    if (Math.abs(item.top - prevTop) > 6) {
      lineId += 1;
      wordNum = 0;
      blockId += 1;
    }
    wordNum += 1;
    prevTop = item.top;
    const width = Math.max(10, item.text.length * 9);
    lines.push(
      [
        "5",
        "1",
        String(blockId),
        "1",
        String(lineId),
        String(wordNum),
        String(item.left),
        String(item.top),
        String(width),
        "14",
        String(item.conf ?? 95),
        item.text,
      ].join("\t"),
    );
  }
  return lines.join("\n");
}

function pushWordsAtLeft(
  out: Array<{ left: number; top: number; text: string }>,
  startLeft: number,
  top: number,
  text: string,
): void {
  let x = startLeft;
  for (const w of text.split(/\s+/u).filter(Boolean)) {
    out.push({ left: x, top, text: w });
    x += w.length * 9 + 5;
  }
}

describe("3-column table OCR layout and strict Deezer match scoring", () => {
  it("pairs title/artist columns on number lattice, skips album/date/covers, cleans badges and ellipses", () => {
    const specs = [
      { title: "Neon Horizon", artist: "Quartz Band", badge: false },
      { title: "Paper Comet", artist: "Volt Crew, Guest Name...", badge: true },
      { title: "Silent Harbor...", artist: "Delta Voice...", badge: false },
      { title: "Glass Atlas", artist: "North Echo", badge: false },
      { title: "Velvet Signal", artist: "Silver Line", badge: false },
    ];
    const items: Array<{ left: number; top: number; text: string }> = [];
    for (let k = 0; k < specs.length; k += 1) {
      const s = 40 + k * 56;
      // Omit numbers of rows k=0 and k=2 (simulating missed single-digit numbers).
      if (k !== 0 && k !== 2) {
        items.push({ left: 16, top: s, text: String(41 + k) });
      }
      const spec = specs[k];
      if (!spec) continue;
      pushWordsAtLeft(items, 110, s - 12, spec.title);
      if (spec.badge) items.push({ left: 110, top: s + 14, text: "E" });
      pushWordsAtLeft(
        items,
        spec.badge ? 132 : 110,
        s + 14,
        spec.badge ? spec.artist : spec.artist,
      );
      // Cover text, album column and date column distractors.
      items.push({ left: 53, top: s + 8, text: "coverart" });
      pushWordsAtLeft(items, 370, s - 10, "Collector Album");
      items.push({ left: 590, top: s, text: "Jun" });
      items.push({ left: 625, top: s, text: "23," });
      items.push({ left: 660, top: s, text: "2025" });
    }
    const tsv = makeTableWordTsv(items);
    const cands = parseOcrPagesToCandidates([
      { text: "", tsv, width: 740, height: 340 },
    ]);
    expect(cands.map((c) => c.title)).toEqual([
      "Neon Horizon",
      "Paper Comet",
      "Silent Harbor",
      "Glass Atlas",
      "Velvet Signal",
    ]);
    // Ellipsized multi-artist list drops the cut last item; plain ellipsis only strips dots.
    expect(cands.map((c) => c.artist)).toEqual([
      "Quartz Band",
      "Volt Crew",
      "Delta Voice",
      "North Echo",
      "Silver Line",
    ]);
    expect(cands[1]?.query).toBe("Paper Comet Volt Crew");
    for (const c of cands) {
      expect(c.query).not.toContain("2025");
      expect(c.query).not.toContain("Collector");
      expect(c.confidence).toBe("high");
    }
  });

  it("uses line lattice when fewer than 3 numbers are recognized and ignores top-cut orphan artist", () => {
    const rows = [
      { title: "Amber Field", artist: "First Band" },
      { title: "Mist River", artist: "Second Band" },
      { title: "Cobalt Pine", artist: "Third Band" },
      { title: "Lunar Gate", artist: "Fourth Band" },
      { title: "Echo Ridge", artist: "Fifth Band" },
    ];
    const items: Array<{ left: number; top: number; text: string }> = [];
    // Orphan artist from a row whose title is above the crop.
    pushWordsAtLeft(items, 120, 6, "Orphan Artist");
    for (let k = 0; k < rows.length; k += 1) {
      const s = 40 + k * 56;
      // Only 2 numbers survive OCR (k=1 and k=2).
      if (k === 1 || k === 2)
        items.push({ left: 16, top: s, text: String(301 + k) });
      const r = rows[k];
      if (!r) continue;
      pushWordsAtLeft(items, 120, s - 12, r.title);
      pushWordsAtLeft(items, 120, s + 14, r.artist);
      pushWordsAtLeft(items, 375, s - 10, "AlbumName");
    }
    const tsv = makeTableWordTsv(items);
    const cands = parseOcrPagesToCandidates([
      { text: "", tsv, width: 740, height: 330 },
    ]);
    expect(cands.map((c) => c.title)).toEqual(rows.map((r) => r.title));
    expect(cands.map((c) => c.artist)).toEqual(rows.map((r) => r.artist));
  });

  it("deduplicates overlapping table screenshots without merging distinct tracks by the same artist", () => {
    const rows = [
      { title: "First Beacon", artist: "Same Band" },
      { title: "Second Beacon", artist: "Same Band" },
      { title: "Third Beacon", artist: "Same Band" },
      { title: "Fourth Beacon", artist: "Same Band" },
    ];
    const renderPage = (slice: typeof rows, startIndex: number) => {
      const items: Array<{ left: number; top: number; text: string }> = [];
      slice.forEach((r, k) => {
        const s = 40 + k * 56;
        items.push({ left: 14, top: s, text: String(50 + startIndex + k) });
        pushWordsAtLeft(items, 120, s - 12, r.title);
        pushWordsAtLeft(items, 120, s + 14, r.artist);
        pushWordsAtLeft(items, 370, s - 10, "Album X");
      });
      return {
        text: "",
        tsv: makeTableWordTsv(items),
        width: 740,
        height: 260,
      };
    };
    const cands = parseOcrPagesToCandidates([
      renderPage(rows.slice(0, 3), 0),
      renderPage(rows.slice(1), 1),
    ]);
    expect(cands).toHaveLength(4);
    expect(cands.map((c) => c.title)).toEqual(rows.map((r) => r.title));
  });

  it("scores title and artist separately, rejects wrong-artist hits and finds fuzzy artist at pos 5", async () => {
    const mk = (id: string, title: string, artist: string) => ({
      id,
      title,
      artist,
      preview: "https://cdn.example/p.mp3",
    });
    // 1) Exact title at pos 0 but wrong artist, right track at pos 3 -> picks right artist track.
    const s1 = await searchOcrCandidates(
      [
        {
          id: "c1",
          query: "Silver Comet Kite Band",
          title: "Silver Comet",
          artist: "Kite Band",
        },
      ],
      async () => ({
        items: [
          mk("1", "Silver Comet", "Famous Pop Star"),
          mk("2", "Other Song", "Kite Band"),
          mk("3", "Silver", "Famous Pop Star"),
          mk("4", "Silver Comet", "Kite Band"),
        ],
      }),
    );
    expect(s1.matches[0]?.track?.id).toBe("4");

    // 2) Slight artist OCR error (BRE vs BR8): right track at pos 5 beats title-mismatched artist at pos 0.
    const s2 = await searchOcrCandidates(
      [{ id: "c2", query: "LYON BRE", title: "LYON", artist: "BRE" }],
      async () => ({
        items: [
          mk("10", "Be The One", "Lyon"),
          mk("11", "Lyon Presqu", "Someone"),
          mk("15", "LYON", "BR8"),
        ],
      }),
    );
    expect(s2.matches[0]?.track?.id).toBe("15");

    // 3) No result matches artist -> honest null instead of wrong-artist track.
    const s3 = await searchOcrCandidates(
      [
        {
          id: "c3",
          query: "Civil Signal ЗТЕЕТН",
          title: "Civil Signal",
          artist: "ЗТЕЕТН",
        },
      ],
      async () => ({
        items: [mk("20", "Civil Signal", "Popular Rock Band")],
      }),
    );
    expect(s3.matches[0]?.track).toBeNull();
  });
});
