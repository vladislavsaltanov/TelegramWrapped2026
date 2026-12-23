import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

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

  const canvas = page.locator(".canvas-frame canvas");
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

  const pixels = await canvas.evaluate((element) => {
    const target = element as HTMLCanvasElement;
    const context = target.getContext("2d");
    if (!context) return null;
    const data = context.getImageData(0, 0, target.width, target.height).data;
    const step = 4 * 997;
    let sampled = 0;
    let bright = 0;
    for (let index = 0; index < data.length; index += step) {
      sampled += 1;
      if (
        (data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0) >
        600
      ) {
        bright += 1;
      }
    }
    return { width: target.width, height: target.height, sampled, bright };
  });
  expect(pixels?.width).toBe(1080);
  expect(pixels?.height).toBe(1920);
  expect(pixels?.bright).toBeGreaterThan(20);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать PNG" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("wrapped-01.png");
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const bytes = await readFile(filePath as string);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(bytes.readUInt32BE(16)).toBe(1080);
  expect(bytes.readUInt32BE(20)).toBe(1920);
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
  await page.getByRole("button", { name: "Следующий слайд" }).click();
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
  await expect(page.locator(".stage > p.sr-only")).toContainText("358");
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
  await expect(page.locator(".canvas-frame canvas")).toBeVisible({
    timeout: 15_000,
  });

  for (let index = 2; index <= 10; index += 1) {
    await page.getByRole("button", { name: "Следующий слайд" }).click();
    await expect(page.locator(".deck-counter")).toHaveText(`${index} / 10`);
  }
  await expect(
    page.getByRole("button", { name: "Следующий слайд" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Предыдущий слайд" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("9 / 10");
});

test("navigation works via keyboard, tap zones, swipe and pause button", async ({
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
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10");

  const pause = page.locator(".deck-pause");
  const labelBefore = await pause.getAttribute("aria-label");
  await pause.click();
  await expect(pause).not.toHaveAttribute("aria-label", labelBefore ?? "");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-label", labelBefore ?? "");

  const surface = page.locator(".deck-surface");
  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error("missing deck surface box");
  await page.mouse.click(box.x + box.width * 0.85, box.y + box.height / 2);
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");

  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(page.locator(".deck-counter")).toHaveText("3 / 10");
});

test("background canvas is mounted behind the deck", async ({ page }) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });
  const background = page.locator(".background-canvas");
  await expect(background).toBeVisible({ timeout: 15_000 });
  const info = await background.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    return {
      width: canvas.width,
      height: canvas.height,
      cssBackground: canvas.style.background,
    };
  });
  expect(info.width).toBeGreaterThan(0);
  expect(info.height).toBeGreaterThan(0);
  expect(info.cssBackground.length).toBeGreaterThan(0);
});

test("soundtrack chip uses default music and pauses with the deck", async ({
  page,
}) => {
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
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { selectMe: true });
  const chip = page.locator(".soundtrack-chip");
  await expect(chip).toBeVisible({ timeout: 15_000 });
  await expect(chip).toContainText("Фоновая музыка");
  const chipPause = chip.locator(".soundtrack-chip-button").first();
  await expect(chipPause).toHaveAttribute("aria-label", "Пауза");
  await chipPause.click();
  await expect(chipPause).toHaveAttribute("aria-label", "Продолжить");
  await expect(page.locator(".deck-pause")).toHaveAttribute(
    "aria-label",
    "Продолжить",
  );
  await chipPause.click();
  await expect(chipPause).toHaveAttribute("aria-label", "Пауза");
  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const stats = (
          window as unknown as {
            __tgAudioStats?: { count: number; audio: HTMLAudioElement | null };
          }
        ).__tgAudioStats;
        return {
          count: stats?.count ?? 0,
          blob: stats?.audio?.src.startsWith("blob:") ?? false,
        };
      }),
    )
    .toEqual({ count: 1, blob: true });
});

test("soundtrack search, track prefetch and playback work through the API", async ({
  page,
}) => {
  const wav = await readFile(path.resolve("web/public/audio/default-loop.wav"));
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
      body: JSON.stringify({
        items: [
          {
            id: "1",
            title: "Синтетический трек",
            artist: "Тестовый артист",
            preview: "https://cdn.example/preview.wav",
          },
        ],
      }),
    }),
  );
  await page.route("**/api/track/1", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        id: "1",
        title: "Синтетический трек",
        artist: "Тестовый артист",
        preview: "https://cdn.example/preview.wav",
      }),
    }),
  );
  await page.route("https://cdn.example/preview.wav", (route) =>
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
  await page.getByRole("button", { name: /Выбрать: Тестовый артист/ }).click();
  await expect(page.locator(".soundtrack-picker-ready")).toContainText(
    "Готово",
  );
  await confirmVerify(page, { selectMe: true });
  const chip = page.locator(".soundtrack-chip");
  await expect(chip).toBeVisible({ timeout: 15_000 });
  await expect(chip).toContainText("Тестовый артист — Синтетический трек");
  await chip.locator(".soundtrack-chip-button").first().click();
  await expect(chip.locator(".soundtrack-chip-button").first()).toHaveAttribute(
    "aria-label",
    "Продолжить",
  );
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
  await expect(page.locator(".canvas-frame canvas")).toBeVisible();
  await expect(page.locator(".stage > p.sr-only")).not.toContainText(
    "заглушка",
  );
  await page.getByRole("button", { name: "Следующий слайд" }).click();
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
  await page.getByRole("button", { name: "Поделиться ссылкой" }).click();
  await expect(page.locator(".share-url")).toContainText(`/w/${id}#`);
  expect(posted).toBe(1);
  await page.getByRole("button", { name: "Удалить сейчас" }).click();
  await expect(page.locator(".share-panel")).toContainText("Ссылка удалена");
  expect(deleted).toBe(true);
});

test("phone view shows the open-on-computer screen and can watch the demo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Открой на компьютере" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Сделать свой" }).click();
  await expect(page.locator('input[type="file"]')).toBeVisible();
  await page.goto("/");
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
  await expect(page.locator(".canvas-frame canvas")).toBeVisible();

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
  await expect(page.locator("canvas")).toHaveCount(0);

  await page.getByRole("button", { name: "Разобрать выбранный чат" }).click();
  await confirmVerify(page);
  await expect(page.locator(".canvas-frame canvas")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".stage > p.sr-only")).toContainText("сообщений");
});
