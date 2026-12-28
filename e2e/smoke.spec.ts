import { expect, test } from "@playwright/test";

test("renders start screen with visible upload and opens demo deck", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Telegram Wrapped 2026" }),
  ).toBeVisible();
  await expect(page.getByText("Перетащите result.json сюда")).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeVisible();

  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await expect(page.locator(".deck-slide")).toBeVisible();
  await expect(page.locator(".deck-slide")).toHaveAttribute(
    "data-slide-id",
    "s01",
  );
});
