import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

async function stepNextBeat(page: import("@playwright/test").Page) {
  const readKey = async () => {
    const loc = page.locator(".deck-slide").first();
    return `${await loc.getAttribute("data-slide-id")}:${await loc.getAttribute("data-act-index")}`;
  };
  const before = await readKey();
  await page.keyboard.press("ArrowRight");
  await expect.poll(readKey, { timeout: 2500 }).not.toBe(before);
}

async function confirmVerify(
  page: Page,
  options: {
    selectMe?: boolean;
    chapter0Name?: string;
    hideNames?: boolean;
  } = {},
) {
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  if (options.selectMe === true) {
    await page.selectOption("#verify-me", { index: 1 });
  }
  if (options.chapter0Name !== undefined) {
    await page.fill("#verify-chapter-0", options.chapter0Name);
  }
  if (options.hideNames === true) {
    await page.getByLabel("Скрыть имена").check();
  }
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
}

test("uploads result.json, passes verification, renders a prologue slide and exports PNG", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Telegram Wrapped 2026" }),
  ).toBeVisible();

  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });

  const canvas = page.locator(".deck-slide");
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".stage > p.sr-only")).toContainText(
    "С чего начался год",
  );
  await expect(page.locator(".stage > p.sr-only")).toContainText("сообщений");

  const fontLoaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(document.fonts).some(
      (face) => face.family.includes("Onest") && face.status === "loaded",
    );
  });
  expect(fontLoaded).toBe(true);

  await expect(canvas).toContainText("сообщений");
  // Prologue details (active days) are their own beat now.
  await page.keyboard.press("ArrowRight");
  await expect(canvas).toContainText("активных дней");
  // Return to the prologue hero for the export.
  await page.keyboard.press("ArrowLeft");
  await expect(canvas).toContainText("сообщений");

  // The minimal chrome reveals the download circle when the deck is paused.
  await page.keyboard.press(" ");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать PNG" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("wrapped-01.png");
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath as string);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(bytes.readUInt32BE(16)).toBe(1080);
  // Exports are always vertical 4:5 (1080×1350) regardless of window aspect.
  expect(bytes.readUInt32BE(20)).toBe(1350);
  expect(bytes.byteLength).toBeGreaterThan(10_000);
});

test("verification screen renames a chapter and hides names", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("button", { name: "Подтвердить и продолжить" }),
  ).toBeDisabled();
  await confirmVerify(page, {
    selectMe: true,
    chapter0Name: "Моя глава",
    hideNames: true,
  });
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  // Walk the segment-1 beats (prologue beats, then s20 topAuthor).
  for (let i = 0; i < 6; i++) {
    if (
      (await page.locator(".deck-slide").getAttribute("data-slide-id")) ===
      "s20"
    ) {
      break;
    }
    await stepNextBeat(page);
  }
  await expect(page.locator(".deck-slide")).toHaveAttribute(
    "data-slide-id",
    "s20",
  );
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10");
  for (let i = 0; i < 6; i++) {
    if ((await page.locator(".deck-counter").textContent()) === "2 / 10") break;
    await stepNextBeat(page);
  }
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
  await expect(page.locator(".stage > p.sr-only")).toContainText("Моя глава");
  await expect(page.locator(".stage > p.sr-only")).not.toContainText("Аня");
});

test("timezone change reparses the export and changes deck stats", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.selectOption("#verify-me", { index: 1 });
  await page.selectOption("#verify-tz", "Pacific/Kiritimati");
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  // Year-scoped active days: Kiritimati shifts the day boundary (357 vs 346 in Moscow).
  await expect(page.locator(".stage > p.sr-only")).toContainText("357");
});

test("hideNames keeps names and message text out of DOM, ARIA and restore checkpoint after reload", async ({
  page,
}) => {
  const forbidden = ["Вера", "Аня", "Борис", "Гоша", "Синтетическая группа"];
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, {
    selectMe: true,
    chapter0Name: "Вера и Борис",
    hideNames: true,
  });
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });

  const html = await page.evaluate(() => document.documentElement.outerHTML);
  for (const value of forbidden) expect(html).not.toContain(value);

  // The minimal chrome reveals the download circle when the deck is paused.
  await page.keyboard.press(" ");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать PNG" }).click();
  const download = await downloadPromise;
  const png = await readFile((await download.path()) as string);
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");

  const readRestore = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("tgwrapped-restore", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const values = await new Promise<unknown[]>((resolve, reject) => {
        const tx = db.transaction("sessions", "readonly");
        const request = tx.objectStore("sessions").getAll();
        request.onsuccess = () => resolve(request.result as unknown[]);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return JSON.stringify(values);
    });

  const stored = await readRestore();
  for (const value of forbidden) expect(stored).not.toContain(value);
  expect(stored).not.toContain("хорошо как дела хорошо план");

  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Есть незаконченный обзор: продолжить или удалить",
    }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  const afterReload = await page.evaluate(
    () => document.documentElement.outerHTML,
  );
  for (const value of forbidden) expect(afterReload).not.toContain(value);
  const storedAfter = await readRestore();
  for (const value of forbidden) expect(storedAfter).not.toContain(value);
});

test("opens a 10-segment deck skeleton in the browser", async ({ page }) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });

  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await expect(page.locator(".deck-slide")).toBeVisible({
    timeout: 15_000,
  });

  const segmentButtons = page.locator(".deck-segment-nav button");
  for (let index = 2; index <= 10; index += 1) {
    await segmentButtons.nth(index - 1).click();
    await expect(page.locator(".deck-counter")).toHaveText(`${index} / 10`);
  }
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".deck-counter")).toHaveText("10 / 10");
  for (let i = 0; i < 6; i++) {
    if ((await page.locator(".deck-counter").textContent()) === "9 / 10") break;
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(220);
  }
  await expect(page.locator(".deck-counter")).toHaveText("9 / 10");
});

test("navigation works via keyboard, tap zones, swipe and pause key", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  // Jump to chapter I (segment 2, single slide) for deterministic gesture steps.
  await page.locator(".deck-segment-nav button").nth(1).click();
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  // Beats inside a segment are their own slides now: step across boundaries.
  const stepToSegment = async (
    key: "ArrowRight" | "ArrowLeft",
    target: string,
  ) => {
    for (let i = 0; i < 8; i++) {
      if ((await page.locator(".deck-counter").textContent()) === target)
        return;
      await page.keyboard.press(key);
      await page.waitForTimeout(220);
    }
  };
  await stepToSegment("ArrowRight", "3 / 10");
  await expect(page.locator(".deck-counter")).toHaveText("3 / 10");
  await stepToSegment("ArrowLeft", "2 / 10");
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");

  const shell = page.locator(".deck-shell");
  await expect(shell).toHaveAttribute("data-paused", "false");
  await page.keyboard.press(" ");
  await expect(shell).toHaveAttribute("data-paused", "true");
  await page.keyboard.press(" ");
  await expect(shell).toHaveAttribute("data-paused", "false");

  const surface = page.locator(".deck-surface");
  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error("missing deck surface box");
  for (let i = 0; i < 8; i++) {
    if ((await page.locator(".deck-counter").textContent()) === "3 / 10") break;
    await page.mouse.click(box.x + box.width * 0.85, box.y + box.height / 2);
    await page.waitForTimeout(220);
  }
  await expect(page.locator(".deck-counter")).toHaveText("3 / 10");

  await page.locator(".deck-segment-nav button").nth(1).click();
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
  for (let i = 0; i < 8; i++) {
    if ((await page.locator(".deck-counter").textContent()) === "3 / 10") break;
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, {
      steps: 5,
    });
    await page.mouse.up();
    await page.waitForTimeout(220);
  }
  await expect(page.locator(".deck-counter")).toHaveText("3 / 10");
});

test("uploaded file opens a deck with visible slide content after verification", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });
  const slide = page.locator(".deck-slide");
  await expect(slide).toBeVisible({ timeout: 15_000 });
  await expect(slide).not.toHaveText("");
});

test("default music plays and pauses with the deck", async ({ page }) => {
  await page.addInitScript(() => {
    const OriginalAudio = window.Audio;
    const stats = { count: 0, audio: null as HTMLAudioElement | null };
    (window as unknown as { __tgAudioStats?: typeof stats }).__tgAudioStats =
      stats;
    window.Audio = new Proxy(OriginalAudio, {
      construct(target, args) {
        const instance = new target(...(args as []));
        stats.count += 1;
        stats.audio = instance;
        return instance;
      },
    });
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
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });

  const shell = page.locator(".deck-shell");
  await expect(shell).toBeVisible({ timeout: 15_000 });

  const audioState = () =>
    page.evaluate(() => {
      const stats = (
        window as unknown as {
          __tgAudioStats?: { count: number; audio: HTMLAudioElement | null };
        }
      ).__tgAudioStats;
      return {
        count: stats?.count ?? 0,
        blob: stats?.audio?.src.startsWith("blob:") ?? false,
        paused: stats?.audio?.paused ?? null,
      };
    });

  // The seeded default track is generated locally as a blob (the initial
  // default loop crossfades into it, so up to two audio decks exist).
  await expect
    .poll(
      async () => {
        const state = await audioState();
        return {
          blob: state.blob,
          decks: state.count <= 2 && state.count >= 1,
        };
      },
      { timeout: 15_000 },
    )
    .toEqual({ blob: true, decks: true });

  // The minimal chrome has no music chip: pausing the deck pauses the music.
  await page.keyboard.press(" ");
  await expect(shell).toHaveAttribute("data-paused", "true");
  await expect
    .poll(async () => (await audioState()).paused, { timeout: 10_000 })
    .toBe(true);

  await page.keyboard.press(" ");
  await expect(shell).toHaveAttribute("data-paused", "false");
  await expect
    .poll(async () => (await audioState()).paused, { timeout: 10_000 })
    .toBe(false);
});

test("soundtrack search, track prefetch and playback work through the API", async ({
  page,
}) => {
  const wav = await readFile(path.resolve("web/public/audio/default-loop.wav"));
  let trackFetches = 0;
  const catalog = Array.from({ length: 5 }, (_, index) => ({
    id: String(index + 1),
    title: `Синтетический трек ${index + 1}`,
    artist: "Тестовый артист",
    preview: `https://cdn.example/preview-${index + 1}.wav`,
  }));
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
  await page.route("**/api/search**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ items: catalog }),
    }),
  );
  await page.route("**/api/track/*", (route) => {
    const id = route.request().url().split("/").pop() ?? "";
    const item = catalog.find((track) => track.id === id);
    if (!item) {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_found" }),
      });
    }
    trackFetches += 1;
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(item),
    });
  });
  await page.route("https://cdn.example/**", (route) =>
    route.fulfill({ contentType: "audio/wav", body: wav }),
  );

  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("heading", { name: "Любимые треки" }),
  ).toBeVisible();
  await page.locator(".soundtrack-search-input").fill("синтетический трек");
  const addButtons = page.getByRole("button", {
    name: /Выбрать: Тестовый артист/,
  });
  await expect(addButtons).toHaveCount(5);
  for (let index = 0; index < 5; index += 1) {
    await page
      .getByRole("button", { name: /Выбрать: Тестовый артист/ })
      .first()
      .click();
  }
  await expect(page.locator(".soundtrack-picker-ready")).toContainText(
    "Готово",
  );
  await confirmVerify(page, { selectMe: true });

  // A custom track surfaces in the deck island; all five previews were prefetched.
  const island = page.locator(".deck-dynamic-island");
  await expect(island).toBeAttached({ timeout: 15_000 });
  await expect(island).toContainText("Синтетический трек");
  await expect(island).toContainText("Тестовый артист");
  expect(trackFetches).toBeGreaterThanOrEqual(5);
});

test("demo landing shows instructions and opens the synthetic demo deck", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Как экспортировать чат" }).click();
  await expect(
    page.getByRole("heading", { name: "Экспорт чата в 3 шага" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Назад" }).click();
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await expect(page.locator(".deck-slide")).toBeVisible();
  await expect(page.locator(".stage > p.sr-only")).not.toContainText(
    "заглушка",
  );
  for (let i = 0; i < 8; i++) {
    if ((await page.locator(".deck-counter").textContent()) === "2 / 10") break;
    await stepNextBeat(page);
  }
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
});

test("share link creates a link and deletes it by token", async ({ page }) => {
  const id = "a".repeat(32);
  const deleteToken = "t".repeat(43);
  let posted = 0;
  let deleted = false;
  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: true,
        serverNlp: false,
        links: true,
      }),
    }),
  );
  await page.route("**/api/w", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    posted += 1;
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        id,
        deleteToken,
        expiresAt: "2026-12-30T12:00:00Z",
      }),
    });
  });
  await page.route(`**/api/w/${id}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    deleted = route.request().headers()["x-delete-token"] === deleteToken;
    return route.fulfill({ status: 204, body: "" });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  // Sharing lives on the finale slide.
  await page.locator(".deck-segment-nav button").last().click();
  const shareBtn = page.getByRole("button", { name: "Поделиться ссылкой" });
  await expect(shareBtn).toBeVisible();
  await shareBtn.click();
  await expect(page.locator(".share-url")).toContainText(`/w/${id}#`);
  expect(posted).toBe(1);
  await page.getByRole("button", { name: "Удалить сейчас" }).click();
  await expect(page.locator(".deck-share-toast")).toContainText(
    "Ссылка удалена",
  );
  expect(deleted).toBe(true);
});

test("phone start screen opens the phone helper and can watch the demo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Telegram Wrapped 2026" }),
  ).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeVisible();
  await page.getByRole("button", { name: "Открыть на телефоне" }).click();
  await expect(
    page.getByRole("heading", { name: "Открой на компьютере" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Сделать свой" }).click();
  await expect(page.locator('input[type="file"]')).toBeVisible();
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
});

test("restore prompt continues and deletes an unfinished review", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });

  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Есть незаконченный обзор: продолжить или удалить",
    }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await expect(page.locator(".deck-slide")).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Есть незаконченный обзор: продолжить или удалить",
    }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Удалить" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Есть незаконченный обзор: продолжить или удалить",
    }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Смотреть демо" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Есть незаконченный обзор: продолжить или удалить",
    }),
  ).toHaveCount(0);
});

test("asks to choose a chat before parsing a full-account export", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/full/result.json"));

  await expect(
    page.getByText("Найдено несколько чатов. Выберите один:"),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".deck-slide")).toHaveCount(0);
  await expect(page.locator(".flow-shell--processing")).toBeVisible();
  await expect(
    page.locator(".flow-shell--processing select").first(),
  ).toBeVisible();

  await page.getByRole("button", { name: "Разобрать выбранный чат" }).click();
  await confirmVerify(page);
  await expect(page.locator(".deck-slide")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".stage > p.sr-only")).toContainText("сообщений");
});
