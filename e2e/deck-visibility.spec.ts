import path from "node:path";
import { expect, test } from "@playwright/test";

test("deck slide is visible above the background and fits the desktop viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.selectOption("#verify-me", { index: 1 });
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();

  const slide = page.locator(".deck-slide, .canvas-frame");
  await expect(slide.first()).toBeVisible({ timeout: 15_000 });
  const metrics = await page.evaluate(() => {
    const frame = document.querySelector(
      ".canvas-frame, .deck-slide",
    ) as HTMLElement | null;
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  expect(metrics).not.toBeNull();
  if (!metrics) return;
  expect(metrics.width).toBeGreaterThan(120);
  expect(metrics.height).toBeGreaterThan(200);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.viewportHeight + 1);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);

  const box = await slide.first().boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const clip = {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
  const withSlide = await page.screenshot({ clip });
  await page.evaluate(() => {
    for (const element of document.querySelectorAll(
      ".deck-slide, .canvas-frame canvas",
    )) {
      (element as HTMLElement).style.visibility = "hidden";
    }
  });
  const withoutSlide = await page.screenshot({ clip });
  expect(withSlide.equals(withoutSlide)).toBe(false);
});
