import { expect, test } from "@playwright/test";

test("volume Wake Slider changes and persists through localStorage", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  const slider = page.getByRole("slider", { name: "Громкость" });
  await expect(slider).toHaveAttribute("aria-valuenow", "80");
  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuenow", "79");
  await expect(page.locator(".deck-counter")).toHaveText("2 / 10");
  expect(
    await page.evaluate(() => localStorage.getItem("tgwrapped.volume")),
  ).toBe("0.79");

  await page.reload();
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await expect(page.getByRole("slider", { name: "Громкость" })).toHaveAttribute(
    "aria-valuenow",
    "79",
  );
});

test("riddle reveals by timer and by the reveal button", async ({ page }) => {
  test.setTimeout(45_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("3 / 10");
  await expect(page.locator(".slide-riddle")).toBeVisible();
  await expect(page.locator(".riddle-reveal")).toHaveCount(0);
  await expect(page.locator(".riddle-reveal")).toBeVisible({
    timeout: 17_000,
  });
  await expect(page.locator(".riddle-option.is-correct")).toHaveCount(1);

  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await page.getByRole("button", { name: "Следующий слайд" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("6 / 10");
  await page.getByRole("button", { name: "Показать ответ" }).click();
  await expect(page.locator(".riddle-reveal")).toBeVisible();
});

test("deck locale does not scroll on mobile 390x844", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  const metrics = await page.evaluate(() => {
    const slide = document
      .querySelector(".deck-slide")
      ?.getBoundingClientRect();
    return {
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      top: slide?.top ?? -1,
      bottom: slide?.bottom ?? 9999,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 1);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
});
