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

  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText("С чего начался год", { exact: false }),
  ).toHaveCount(1);
  await expect(page.locator(".sr-only")).toContainText("сообщений");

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
  await expect(page.locator(".sr-only")).toContainText("Моя глава");
  await expect(page.locator(".sr-only")).not.toContainText("Аня");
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
  await expect(page.locator("canvas")).toBeVisible();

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
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".sr-only")).toContainText("сообщений");
});
