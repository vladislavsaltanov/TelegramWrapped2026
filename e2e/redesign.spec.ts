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

test("personal chat demo uses DM content, transitions and fits desktop", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Демо личного чата" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  const kinds = [
    "prologue",
    "chapter",
    "riddle",
    "chapter",
    "spikeDay",
    "riddle",
    "chapter",
    "words",
    "mirror",
    "finale",
  ];
  // У каждого из 10 сегментов свой физический переход (theme.ts).
  const transitions = [
    "bloom",
    "wipe",
    "iris",
    "bands",
    "impact",
    "flip",
    "unfold",
    "rise",
    "split",
    "drop",
  ];
  for (const [index, kind] of kinds.entries()) {
    await expect(page.locator(".deck-counter")).toHaveText(`${index + 1} / 10`);
    const slide = page.locator(".deck-slide");
    await expect(slide).toHaveAttribute("data-slide-kind", kind);
    if (index > 0) {
      await expect(slide).toHaveClass(
        new RegExp(`slide-enter--${transitions[index]}`),
      );
    }
    await page.waitForTimeout(900);
    const metrics = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".deck-slide");
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        slideScrollWidth: el.scrollWidth,
        slideClientWidth: el.clientWidth,
        slideScrollHeight: el.scrollHeight,
        slideClientHeight: el.clientHeight,
      };
    });
    expect(metrics).not.toBeNull();
    if (!metrics) continue;
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.top).toBeGreaterThanOrEqual(0);
    expect(metrics.bottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.left).toBeGreaterThanOrEqual(0);
    expect(metrics.right).toBeLessThanOrEqual(metrics.innerWidth + 1);
    expect(metrics.slideScrollWidth).toBeLessThanOrEqual(
      metrics.slideClientWidth + 1,
    );
    expect(metrics.slideScrollHeight).toBeLessThanOrEqual(
      metrics.slideClientHeight + 1,
    );

    if (index === 0) {
      await expect(slide.locator(".prologue-duo")).toBeVisible();
    }
    if (index === 7) {
      await expect(slide.locator(".pair-words")).toBeVisible();
    }
    if (index === 8) {
      await expect(slide.locator(".mirror-roles")).toBeVisible();
      await expect(slide.locator(".profile-card, .holo-card")).toHaveCount(0);
    }
    if (index < 9) {
      await expect(
        slide.locator(".lanyard, .reflective-card, .profile-card, .holo-card"),
      ).toHaveCount(0);
    }
    if (index === 9) {
      await expect(slide.locator(".finale-title")).toHaveText("Аня и Миша");
      await expect(slide.locator(".slide-kicker")).toHaveText("Награждение");
      await expect(slide.locator(".lanyard")).toBeVisible({ timeout: 10_000 });
      await expect(slide.locator(".lanyard__stats")).toContainText("15 600");
    }
    if (index < kinds.length - 1) {
      await page.getByRole("button", { name: "Следующий слайд" }).click();
    }
  }
});

test("personal chat demo fits mobile 390x844 on all slides", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Демо личного чата" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  for (let index = 0; index < 10; index += 1) {
    await expect(page.locator(".deck-counter")).toHaveText(`${index + 1} / 10`);
    const metrics = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".deck-slide");
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        top: rect.top,
        bottom: rect.bottom,
        slideScrollWidth: el.scrollWidth,
        slideClientWidth: el.clientWidth,
        slideScrollHeight: el.scrollHeight,
        slideClientHeight: el.clientHeight,
      };
    });
    expect(metrics).not.toBeNull();
    if (!metrics) continue;
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.top).toBeGreaterThanOrEqual(0);
    expect(metrics.bottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.slideScrollWidth).toBeLessThanOrEqual(
      metrics.slideClientWidth + 1,
    );
    expect(metrics.slideScrollHeight).toBeLessThanOrEqual(
      metrics.slideClientHeight + 1,
    );
    if (index === 9) {
      await expect(page.locator(".reflective-card")).toBeVisible();
      await expect(page.locator(".slide-kicker")).toHaveText("Награждение");
    } else {
      await expect(
        page.locator(".lanyard, .reflective-card, .profile-card, .holo-card"),
      ).toHaveCount(0);
    }
    if (index < 9) {
      await page.getByRole("button", { name: "Следующий слайд" }).click();
    }
  }
});

test("start screen demo buttons have visible backgrounds", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  for (const name of ["Смотреть демо", "Демо личного чата"]) {
    const style = await page.getByRole("button", { name }).evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        background: cs.backgroundColor,
        backgroundImage: cs.backgroundImage,
      };
    });
    const filled =
      (style.background !== "rgba(0, 0, 0, 0)" &&
        style.background !== "transparent") ||
      (style.backgroundImage !== "none" && style.backgroundImage !== "");
    expect(filled).toBe(true);
  }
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
