import path from "node:path";
import { expect, test } from "@playwright/test";

test("deck slide renders content and fits the desktop viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.selectOption("#verify-me", { index: 1 });
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();

  const slide = page.locator(".deck-slide");
  await expect(slide).toBeVisible({ timeout: 15_000 });
  await expect(slide).not.toHaveText("");
  const metrics = await page.evaluate(() => {
    const el = document.querySelector(".deck-slide");
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  expect(metrics).not.toBeNull();
  if (!metrics) return;
  expect(metrics.width).toBeGreaterThan(120);
  expect(metrics.height).toBeGreaterThan(120);
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);
});
