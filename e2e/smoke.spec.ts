import { expect, test } from "@playwright/test";

test("renders the start screen with adapted React Bits pieces and upload zone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Telegram Wrapped 2026" }),
  ).toBeVisible();
  await expect(page.getByText("Перетащите result.json сюда")).toBeVisible();
  await expect(page.locator(".start-topography canvas")).toBeVisible();
  await expect(page.locator(".text-pressure-title")).toBeVisible();
  await expect(page.locator(".specular-button")).toBeVisible();
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
  expect(sizes.scrollHeight).toBeLessThanOrEqual(sizes.innerHeight + 1);
});
