import path from "node:path";
import { expect, test } from "@playwright/test";

async function stepNextBeat(page: import("@playwright/test").Page) {
  const readKey = async () => {
    const loc = page.locator(".deck-slide").first();
    return `${await loc.getAttribute("data-slide-id")}:${await loc.getAttribute("data-act-index")}`;
  };
  const before = await readKey();
  await page.keyboard.press("ArrowRight");
  await expect.poll(readKey, { timeout: 2500 }).not.toBe(before);
}

test("volume native range changes and persists and does not navigate slides", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  const slider = page.getByRole("slider", { name: "Громкость" });
  await expect(slider).toHaveAttribute("aria-valuenow", "80");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuenow", "79");
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10");
  expect(
    await page.evaluate(() => localStorage.getItem("tgwrapped.volume")),
  ).toBe("0.79");

  await page.reload();
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.getByRole("slider", { name: "Громкость" })).toHaveAttribute(
    "aria-valuenow",
    "79",
  );
});

test("riddle reveals by button, by option choice with correctness feedback, and by timer", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });

  const navButtons = page.locator(".deck-segment-nav button");
  await navButtons.nth(2).click();
  await expect(page.locator(".deck-counter")).toHaveText("3 / 10");
  await expect(page.locator(".slide-riddle")).toBeVisible();
  await expect(page.locator(".riddle-reveal")).toHaveCount(0);

  await page.getByRole("button", { name: "Показать ответ" }).click();
  await expect(page.locator(".riddle-reveal")).toBeVisible();
  await expect(page.locator(".riddle-option.is-correct")).toHaveCount(1);

  // Second riddle: clicking an option stores choice and reveals with verdict.
  await navButtons.nth(5).click();
  await expect(page.locator(".deck-counter")).toHaveText("6 / 10");
  await expect(page.locator(".riddle-reveal")).toHaveCount(0);
  await page.locator(".riddle-option").first().click();
  await expect(page.locator(".riddle-reveal")).toBeVisible();
  await expect(page.locator(".riddle-verdict")).toBeVisible();

  // Re-enter first riddle -> hidden countdown runs and auto-reveals around 15s.
  await navButtons.nth(2).click();
  await expect(page.locator(".riddle-reveal")).toHaveCount(0);
  await expect(page.locator(".riddle-reveal")).toBeVisible({ timeout: 18_000 });
});

test("scratch reveal on top word supports real pointer scratching and open button", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Смотреть демо" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  await page.locator(".deck-segment-nav button").nth(7).click();
  await page.keyboard.press(" "); // manual pause -> no auto-reveal timer
  await expect(page.locator(".deck-shell")).toHaveAttribute(
    "data-paused",
    "true",
  );

  const wrap = page.locator('[data-scratch-key="s08:topWord"]');
  await expect(wrap).toHaveAttribute("data-revealed", "false");
  const canvas = wrap.locator("canvas.scratch-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("missing scratch canvas box");

  // Sweep pointer across 5 dense rows to erase well over 40% of cover.
  await page.mouse.move(box.x + 4, box.y + 6);
  await page.mouse.down();
  const rows = 6;
  for (let r = 0; r < rows; r += 1) {
    const y = box.y + (box.height * (r + 0.5)) / rows;
    await page.mouse.move(box.x + box.width - 4, y, { steps: 6 });
    await page.mouse.move(box.x + 4, y, { steps: 6 });
  }
  await page.mouse.up();

  await expect(wrap).toHaveAttribute("data-revealed", "true");
  await expect(wrap.locator("canvas")).toHaveCount(0);
});

test("topAuthor record slide s20 reveals via button on uploaded group chat", async ({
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
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
  // Segment 1 has the prologue beats then the topAuthor record s20.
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
  await expect(
    page.locator('[data-scratch-key="s20:record:topAuthor"]'),
  ).toHaveAttribute("data-revealed", "false");
  await page.getByRole("button", { name: "Открыть скрытое значение" }).click();
  await expect(
    page.locator('[data-scratch-key="s20:record:topAuthor"]'),
  ).toHaveAttribute("data-revealed", "true");
});

test("mobile 360px and 390px widths have no horizontal overflow on start and deck", async ({
  page,
}) => {
  // Two viewports x ~25 flattened beats: this walk legitimately needs >30 s.
  test.setTimeout(90_000);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    let sizes = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(sizes.sw).toBeLessThanOrEqual(sizes.iw + 1);

    await page.getByRole("button", { name: "Демо личного чата" }).click();
    await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
      timeout: 15_000,
    });
    const seen = new Set<string>();
    for (let step = 0; step < 70; step += 1) {
      const slide = page.locator(".deck-slide");
      const id = (await slide.getAttribute("data-slide-id")) ?? "";
      seen.add(id);
      sizes = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      expect(sizes.sw).toBeLessThanOrEqual(sizes.iw + 1);
      if (id === "s10") break;
      await stepNextBeat(page);
    }
    // Neutral DM shell visits all scenes (17 DM slides).
    expect(seen.size).toBeGreaterThanOrEqual(10);
  }
});
