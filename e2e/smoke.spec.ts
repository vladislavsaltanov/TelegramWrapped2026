import { expect, test } from "@playwright/test";

test("renders the shell", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Telegram Wrapped 2026" }),
  ).toBeVisible();
  await expect(
    page.getByText("Выберите result.json из Telegram Desktop"),
  ).toBeVisible();
});
