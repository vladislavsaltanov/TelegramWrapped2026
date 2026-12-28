import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

async function loadProdCsp(): Promise<string> {
  const caddy = await readFile(path.resolve("Caddyfile"), "utf8");
  const csp = caddy.match(/Content-Security-Policy\s+"([^"]+)"/)?.[1];
  if (!csp) throw new Error("CSP not found in Caddyfile");
  return csp;
}

/**
 * Renders clean synthetic track-list PNG screenshots in a separate browser page
 * (no real chat exports, no real music library screenshots). Shot 2 overlaps
 * Shot 1 on the last 3 tracks to simulate scrolling overlap.
 */
async function renderSyntheticScreenshots(page: Page): Promise<Buffer[]> {
  const helper = await page.context().newPage();
  try {
    const tracks = [
      "Aurora — Северный свет",
      "Borealis — Лунный след",
      "Cascade — Тихий дождь",
      "Delta — Утренняя трасса",
      "Echo — Ветер и соль",
      "Frost — Стеклянный звук",
      "Glacier — Белый шум",
      "Harbor — Дальний маяк",
      "Ion — Орбитальный ритм",
      "Juno — Медленный полёт",
    ];
    const style =
      "margin:0;background:#ffffff;color:#000000;font-family:Arial,'DejaVu Sans',sans-serif;font-size:38px;font-weight:600;line-height:1.25;padding:28px 36px;width:1100px;";
    const rowStyle = "padding:10px 0;border-bottom:1px solid #eeeeee;";
    const renderShot = (header: string, rows: string[]) =>
      `<html><body style="${style}"><div style="font-size:30px;color:#555555;margin-bottom:14px;">${header}</div>${rows
        .map((r) => `<div style="${rowStyle}">${r}</div>`)
        .join("")}</body></html>`;

    await helper.setViewportSize({ width: 1200, height: 1000 });
    await helper.setContent(renderShot("Моя музыка", tracks.slice(0, 7)));
    const shot1 = await helper.screenshot({ type: "png", fullPage: true });

    await helper.setContent(renderShot("Плейлист", tracks.slice(4)));
    const shot2 = await helper.screenshot({ type: "png", fullPage: true });
    return [shot1, shot2];
  } finally {
    await helper.close();
  }
}

test("OCR imports tracks locally with verification step, zero image uploads and production CSP (A5.2)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const csp = await loadProdCsp();

  const searchCalls: Array<{ url: string; method: string }> = [];
  const externalAttempts: string[] = [];
  const nonGetRequests: Array<{ url: string; size: number }> = [];

  // Catch-all route: enforce offline same-origin and inject production CSP on HTML.
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
      externalAttempts.push(req.url());
      await route.abort();
      return;
    }
    if (req.method() !== "GET") {
      const postData = req.postDataBuffer();
      nonGetRequests.push({
        url: req.url(),
        size: postData ? postData.length : 0,
      });
    }
    if (
      url.pathname === "/" ||
      (url.pathname.endsWith(".html") && req.resourceType() === "document")
    ) {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          "content-security-policy": csp,
        },
      });
      return;
    }
    await route.continue();
  });

  // Specific routes (take precedence over catch-all above).
  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: true,
        serverNlp: false,
        links: false,
      }),
    }),
  );
  const catalog = [
    "Aurora — Северный свет",
    "Borealis — Лунный след",
    "Cascade — Тихий дождь",
    "Delta — Утренняя трасса",
    "Echo — Ветер и соль",
    "Frost — Стеклянный звук",
    "Glacier — Белый шум",
    "Harbor — Дальний маяк",
    "Ion — Орбитальный ритм",
    "Juno — Медленный полёт",
  ].map((line) => {
    const [artist = "", title = ""] = line.split(" — ");
    return { title, artist };
  });
  await page.route("**/api/search**", (route) => {
    const url = new URL(route.request().url());
    searchCalls.push({
      url: route.request().url(),
      method: route.request().method(),
    });
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const matched =
      catalog.find(
        (t) =>
          q.includes(t.title.toLowerCase().slice(0, 5)) ||
          q.includes(t.artist.toLowerCase().slice(0, 4)),
      ) ?? catalog[0];
    let hash = 0;
    for (let i = 0; i < (matched?.title.length ?? 1); i += 1) {
      hash = (hash * 31 + (matched?.title.charCodeAt(i) ?? 1)) % 899999999;
    }
    const numericId = String(1000 + hash);
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: matched
          ? [
              {
                id: numericId,
                title: matched.title,
                artist: matched.artist,
                preview: "https://example.invalid/preview.mp3",
              },
            ]
          : [],
      }),
    });
  });

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Telegram Wrapped 2026" }),
  ).toBeVisible();

  const [shot1, shot2] = await renderSyntheticScreenshots(page);

  await page
    .locator('input[type="file"]:not(.ocr-file-input)')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 20_000 });
  await page.selectOption("#verify-me", { index: 1 });

  const ocrInput = page.locator(".ocr-file-input");
  await expect(ocrInput).toBeVisible();
  await ocrInput.setInputFiles([
    { name: "library-1.png", mimeType: "image/png", buffer: shot1 },
    { name: "library-2.png", mimeType: "image/png", buffer: shot2 },
  ]);

  // Before clicking OCR: zero searches, zero uploads.
  expect(searchCalls).toEqual([]);
  expect(nonGetRequests).toEqual([]);

  await page
    .getByRole("button", { name: "Распознать текст на устройстве" })
    .click();

  // Verify panel MUST appear BEFORE any Deezer request happens.
  await expect(
    page.getByRole("heading", { name: "Проверьте распознанные треки" }),
  ).toBeVisible({ timeout: 90_000 });

  expect(searchCalls).toEqual([]);
  expect(nonGetRequests).toEqual([]);
  expect(externalAttempts).toEqual([]);

  // Local OCR assets (worker, core wasm, traineddata) must have come from our origin only.
  const candidateValues = await page
    .locator(".ocr-query-input")
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));

  // No duplicate normalized candidates despite overlapping screenshots.
  const normValues = candidateValues.map((v) =>
    v.toLowerCase().replace(/[^a-zа-я0-9]/gi, ""),
  );
  expect(new Set(normValues).size).toBe(candidateValues.length);

  // Most synthetic Latin artist names survive real OCR (allow small OCR noise on some rows).
  const latinArtists = [
    "Aurora",
    "Borealis",
    "Cascade",
    "Delta",
    "Echo",
    "Frost",
    "Glacier",
    "Harbor",
    "Ion",
    "Juno",
  ];
  const joinedLower = candidateValues.join("\n").toLowerCase();
  const foundArtists = latinArtists.filter((name) =>
    joinedLower.includes(name.toLowerCase().slice(0, 4)),
  );
  expect(foundArtists.length).toBeGreaterThanOrEqual(7);
  expect(candidateValues).not.toContain("Моя музыка");
  expect(candidateValues).not.toContain("Плейлист");

  // Editing text and toggling checkbox must NOT trigger any Deezer search yet.
  const firstInput = page.locator(".ocr-query-input").first();
  await firstInput.fill("Aurora северный свет");
  const secondRowCheckbox = page
    .locator(".ocr-candidate-row")
    .nth(1)
    .locator('input[type="checkbox"]');
  if (await secondRowCheckbox.isChecked()) {
    await secondRowCheckbox.uncheck();
  } else {
    await secondRowCheckbox.check();
  }
  expect(searchCalls).toEqual([]);
  expect(nonGetRequests).toEqual([]);

  const checkedBefore = await page
    .locator(".ocr-candidate-row")
    .filter({ has: page.locator('input[type="checkbox"]:checked') })
    .count();
  expect(checkedBefore).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Найти выбранные в Deezer" }).click();

  await expect(page.locator(".ocr-results-panel")).toBeVisible({
    timeout: 45_000,
  });

  // Only now GET /api/search requests happen — all same-origin text queries, no uploads.
  expect(searchCalls.length).toBe(checkedBefore);
  expect(searchCalls.length).toBeLessThanOrEqual(20);
  for (const call of searchCalls) {
    expect(call.method).toBe("GET");
    const u = new URL(call.url);
    expect(u.origin).toBe("http://127.0.0.1:4173");
    expect(u.pathname).toBe("/api/search");
    const q = u.searchParams.get("q") ?? "";
    expect(q.length).toBeGreaterThan(0);
    expect(q.length).toBeLessThanOrEqual(100);
  }
  expect(nonGetRequests).toEqual([]);
  expect(externalAttempts).toEqual([]);

  // Deezer results must contain actual matched tracks (not empty fallback).
  await expect
    .poll(() => page.locator(".ocr-found-list li").count(), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);

  // Add all found tracks — never exceeds 10 selected tracks.
  await page.locator(".ocr-add-all-button").click();
  const counter = page.locator(".soundtrack-selected-count");
  await expect(counter).toContainText("Выбрано");
  const text = (await counter.textContent()) ?? "";
  const m = /Выбрано (\d+) из (\d+)/.exec(text);
  expect(m).not.toBeNull();
  const selectedCount = Number(m?.[1] ?? "0");
  const maxCount = Number(m?.[2] ?? "0");
  expect(maxCount).toBe(10);
  expect(selectedCount).toBeGreaterThan(0);
  expect(selectedCount).toBeLessThanOrEqual(10);

  // Clicking add-all again with same IDs must not duplicate or exceed 10.
  await page.locator(".ocr-add-all-button").click();
  await expect(counter).toHaveText(text);

  // Fits 360px narrow window without horizontal overflow.
  await page.setViewportSize({ width: 360, height: 800 });
  const metrics = await page.evaluate(() => {
    const offenders: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > window.innerWidth + 1) {
        const cls = typeof el.className === "string" ? el.className : "";
        offenders.push(
          `${el.tagName.toLowerCase()}.${cls.slice(0, 40)}[right=${Math.round(r.right)},w=${Math.round(r.width)}]`,
        );
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      offenders: offenders.slice(0, 12),
    };
  });
  expect(
    metrics.scrollWidth,
    JSON.stringify(metrics.offenders, null, 2),
  ).toBeLessThanOrEqual(361);
});

test("OCR pairs numbered two-line rows and deduplicates overlap across screenshots", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const searchCalls: string[] = [];
  const externalAttempts: string[] = [];
  const nonGetCount = { n: 0 };

  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
      externalAttempts.push(req.url());
      await route.abort();
      return;
    }
    if (req.method() !== "GET") nonGetCount.n += 1;
    await route.continue();
  });
  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: true,
        serverNlp: false,
        links: false,
      }),
    }),
  );
  await page.route("**/api/search**", (route) => {
    const q = (
      new URL(route.request().url()).searchParams.get("q") ?? ""
    ).toLowerCase();
    searchCalls.push(q);
    const matched = tracks.find((t) =>
      q.includes((t.title.split(" ")[0] ?? "").toLowerCase()),
    );
    let h = 0;
    const key = matched?.title ?? "none";
    for (let i = 0; i < key.length; i += 1)
      h = (h * 31 + key.charCodeAt(i)) % 899999999;
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: matched
          ? [
              {
                id: String(1000 + h),
                title: matched.title,
                artist: matched.artist,
                preview: "https://example.invalid/p.mp3",
              },
            ]
          : [],
      }),
    });
  });

  await page.goto("/");
  const tracks = [
    { title: "Amber Road", artist: "Quartz Band" },
    { title: "Mist Signal", artist: "Nebula Crew" },
    { title: "Glass Harbor", artist: "Tundra Choir" },
    { title: "Paper Beacon", artist: "Cobalt Pines" },
    { title: "Velvet Orbit", artist: "Ember Valley" },
    { title: "Lunar Drift", artist: "Frost Line" },
    { title: "Quiet Delta", artist: "Echo Station" },
    { title: "Silver Canyon", artist: "North Peak" },
    { title: "Cobalt Horizon", artist: "Solar Drift" },
    { title: "Night Meridian", artist: "Harbor Lights" },
  ];
  const helper = await page.context().newPage();
  const shotBuffers: Buffer[] = [];
  try {
    await helper.setViewportSize({ width: 1000, height: 900 });
    for (const rows of [tracks.slice(0, 7), tracks.slice(4)]) {
      const bodyHtml = rows
        .map((r, k) => {
          const num = tracks.indexOf(r) + 61;
          const badge = k === 2 ? "E " : "";
          return `<div style="padding:8px 0;"><div style="font-size:36px;font-weight:600;">${num}. ${r.title}</div><div style="font-size:28px;color:#333333;">${badge}03:32 • ${r.artist}</div></div>`;
        })
        .join("");
      await helper.setContent(
        `<html><body style="margin:0;background:#ffffff;color:#000000;font-family:Arial,sans-serif;padding:24px 36px;width:1000px;">${bodyHtml}</body></html>`,
      );
      shotBuffers.push(
        await helper.screenshot({ type: "png", fullPage: true }),
      );
    }
  } finally {
    await helper.close();
  }

  await page
    .locator('input[type="file"]:not(.ocr-file-input)')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 20_000 });
  await page.selectOption("#verify-me", { index: 1 });

  await page.locator(".ocr-file-input").setInputFiles([
    {
      name: "two-line-1.png",
      mimeType: "image/png",
      buffer: shotBuffers[0] as Buffer,
    },
    {
      name: "two-line-2.png",
      mimeType: "image/png",
      buffer: shotBuffers[1] as Buffer,
    },
  ]);
  await page
    .getByRole("button", { name: "Распознать текст на устройстве" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Проверьте распознанные треки" }),
  ).toBeVisible({ timeout: 90_000 });

  expect(searchCalls).toEqual([]);
  expect(nonGetCount.n).toBe(0);
  expect(externalAttempts).toEqual([]);

  const values = await page
    .locator(".ocr-query-input")
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  expect(values.length).toBeGreaterThanOrEqual(8);
  expect(values.length).toBeLessThanOrEqual(11);
  const norm = values.map((v) => v.toLowerCase().replace(/[^a-z0-9]/g, ""));
  expect(new Set(norm).size).toBe(values.length);

  const joined = values.join("\n").toLowerCase();
  const titleHits = tracks.filter((t) =>
    joined.includes((t.title.split(" ")[0] ?? "").toLowerCase()),
  ).length;
  expect(titleHits).toBeGreaterThanOrEqual(8);
  const artistHits = tracks.filter((t) =>
    joined.includes((t.artist.split(" ")[0] ?? "").toLowerCase()),
  ).length;
  expect(artistHits).toBeGreaterThanOrEqual(7);

  await page.getByRole("button", { name: "Найти выбранные в Deezer" }).click();
  await expect(page.locator(".ocr-results-panel")).toBeVisible({
    timeout: 45_000,
  });
  expect(searchCalls.length).toBeGreaterThan(0);
  await expect
    .poll(() => page.locator(".ocr-found-list li").count(), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  expect(nonGetCount.n).toBe(0);
  expect(externalAttempts).toEqual([]);
});

test("OCR parses 3-column playlist table (numbers, album, date, selected row) and dedups overlap", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const searchCalls: Array<{ q: string; method: string }> = [];
  const externalAttempts: string[] = [];
  const nonGetCount = { n: 0 };

  const tracks = [
    {
      title: "Marble Avenue",
      artist: "Quartz Choir",
      album: "Archive Volume One",
    },
    {
      title: "Indigo Signal",
      artist: "Nebula Works",
      album: "Second Pressing",
    },
    {
      title: "Satin Horizon",
      artist: "Tundra Sound",
      album: "Northern Tracks",
    },
    { title: "Velvet Circuit", artist: "Cobalt Lab", album: "Circuit Notes" },
    { title: "Paper Lantern", artist: "Ember Group", album: "Festival Cut" },
    { title: "Cinder Harbor", artist: "Frost Ensemble", album: "Cold Water" },
    { title: "Amber Tunnel", artist: "Echo Makers", album: "Tunnel Vision" },
    { title: "Silver Meadow", artist: "North Field", album: "Meadow Songs" },
    { title: "Copper Valley", artist: "Solar Union", album: "Valley Light" },
    { title: "Crimson Bridge", artist: "Harbor Band", album: "Crossings" },
  ];

  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
      externalAttempts.push(req.url());
      await route.abort();
      return;
    }
    if (req.method() !== "GET") nonGetCount.n += 1;
    await route.continue();
  });
  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: true,
        serverNlp: false,
        links: false,
      }),
    }),
  );
  await page.route("**/api/search**", (route) => {
    const q = (
      new URL(route.request().url()).searchParams.get("q") ?? ""
    ).toLowerCase();
    searchCalls.push({ q, method: route.request().method() });
    const matched = tracks.find((t) =>
      q.includes((t.title.split(" ")[0] ?? "").toLowerCase()),
    );
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: matched
          ? [
              {
                id: String(5000 + tracks.indexOf(matched)),
                title: matched.title,
                artist: matched.artist,
                preview: "https://example.invalid/p.mp3",
              },
            ]
          : [],
      }),
    });
  });

  const helper = await page.context().newPage();
  const shots: Buffer[] = [];
  try {
    await helper.setViewportSize({ width: 1160, height: 700 });
    // Two overlapping windows: indices 0..6 and 4..9 (overlap 4,5,6).
    for (const slice of [tracks.slice(0, 7), tracks.slice(4)]) {
      const rowsHtml = slice
        .map((t) => {
          const globalIndex = tracks.indexOf(t);
          const selected = globalIndex === 4;
          // Omit some standalone numbers (0, 3, and selected row with play icon).
          const omitNum = globalIndex === 0 || globalIndex === 3 || selected;
          const numHtml = omitNum
            ? selected
              ? '<div style="position:absolute;left:26px;top:22px;font-size:24px;color:#222;">▶</div>'
              : ""
            : `<div style="position:absolute;left:14px;top:20px;width:32px;text-align:right;font-size:22px;color:#333;">${31 + globalIndex}</div>`;
          const badge = globalIndex === 1 || globalIndex === 5 ? "E " : "";
          const artistText =
            globalIndex === 6
              ? `${t.artist}, Guest Duo...`
              : `${badge}${t.artist}`;
          return `<div style="position:relative;height:64px;border-bottom:1px solid #e8e8e8;background:${selected ? "#e4e4e4" : "#ffffff"};">
            ${numHtml}
            <div style="position:absolute;left:62px;top:10px;width:44px;height:44px;background:#c8c8c8;"></div>
            <div style="position:absolute;left:126px;top:7px;font-size:25px;font-weight:700;color:#111;">${t.title}</div>
            <div style="position:absolute;left:126px;top:38px;font-size:20px;color:#222;">${artistText}</div>
            <div style="position:absolute;left:540px;top:12px;font-size:20px;color:#333;">${t.album}</div>
            <div style="position:absolute;left:820px;top:12px;font-size:19px;color:#333;">Jun 23, 2025</div>
          </div>`;
        })
        .join("");
      await helper.setContent(
        `<html><body style="margin:0;background:#ffffff;color:#000000;font-family:Arial,sans-serif;width:1140px;padding:10px 0;">${rowsHtml}</body></html>`,
      );
      shots.push(await helper.screenshot({ type: "png", fullPage: true }));
    }
  } finally {
    await helper.close();
  }

  await page.goto("/");
  await page
    .locator('input[type="file"]:not(.ocr-file-input)')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 20_000 });
  await page.selectOption("#verify-me", { index: 1 });

  await page.locator(".ocr-file-input").setInputFiles([
    { name: "table-1.png", mimeType: "image/png", buffer: shots[0] as Buffer },
    { name: "table-2.png", mimeType: "image/png", buffer: shots[1] as Buffer },
  ]);
  await page
    .getByRole("button", { name: "Распознать текст на устройстве" })
    .click();

  await expect(
    page.getByRole("heading", { name: "Проверьте распознанные треки" }),
  ).toBeVisible({ timeout: 90_000 });

  expect(searchCalls).toEqual([]);
  expect(nonGetCount.n).toBe(0);
  expect(externalAttempts).toEqual([]);

  const values = await page
    .locator(".ocr-query-input")
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  expect(values.length).toBeGreaterThanOrEqual(9);
  expect(values.length).toBeLessThanOrEqual(11);
  const norm = values.map((v) => v.toLowerCase().replace(/[^a-z0-9]/g, ""));
  expect(new Set(norm).size).toBe(values.length);

  // Album and date columns must not leak into track queries.
  for (const v of values) {
    expect(v).not.toContain("2025");
    expect(v.toLowerCase()).not.toContain("archive");
    expect(v.toLowerCase()).not.toContain("volume");
  }
  const joined = values.join("\n").toLowerCase();
  // Selected row (number replaced by play icon) must be present.
  expect(joined).toContain("paper");
  expect(joined).toContain("lantern");
  const titleHits = tracks.filter((t) =>
    joined.includes((t.title.split(" ")[0] ?? "").toLowerCase()),
  ).length;
  expect(titleHits).toBeGreaterThanOrEqual(8);

  await page.getByRole("button", { name: "Найти выбранные в Deezer" }).click();
  await expect(page.locator(".ocr-results-panel")).toBeVisible({
    timeout: 45_000,
  });
  await expect
    .poll(() => page.locator(".ocr-found-list li").count(), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  for (const call of searchCalls) expect(call.method).toBe("GET");
  expect(searchCalls.length).toBeLessThanOrEqual(20);
  expect(nonGetCount.n).toBe(0);
  expect(externalAttempts).toEqual([]);
});
