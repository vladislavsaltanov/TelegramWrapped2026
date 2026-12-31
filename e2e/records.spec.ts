import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import groupFixture from "../fixtures/synthetic/group/result.json" with {
  type: "json",
};

async function confirmVerify(
  page: Page,
  options: { hideNames?: boolean } = {},
) {
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 20_000 });
  await page.selectOption("#verify-me", { index: 1 });
  if (options.hideNames) {
    await page.getByLabel("Скрыть имена").check();
  }
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
}

/**
 * Records live on the finale slide, which is the last slide of the last
 * segment — not the first one. Jump to the last segment, then step forward
 * until the finale actions appear.
 */
async function gotoFinale(page: Page) {
  const segmentCount = await page.locator(".deck-segment-nav button").count();
  await page
    .locator(".deck-segment-nav button")
    .nth(segmentCount - 1)
    .click();
  // The player swaps slides after a 150 ms exit beat; wait for the finale to
  // actually mount before stepping so the trophy act is not skipped.
  await expect(
    page.locator('.deck-slide[data-kind="finale"]').first(),
  ).toBeVisible();
  for (let i = 0; i < 4; i++) {
    if (await page.locator(".records-finale-actions").count()) return;
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(350);
  }
  throw new Error("finale slide not reached");
}

test("46 records: seeded 20 showcase, item-44 guess with pause, Receipts and «Остальная статистика» at finale (#60)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const apiCalls: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.pathname.startsWith("/api/"))
      apiCalls.push(`${req.method()} ${u.pathname}`);
  });

  await page.goto("/");
  await page
    .locator('input[type="file"]:not(.ocr-file-input)')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page);
  await expect(page.locator(".deck-slide")).toBeVisible({ timeout: 20_000 });
  await gotoFinale(page);

  const showcaseBtn = page.getByTestId("records-showcase-button");
  await expect(showcaseBtn).toBeVisible();
  // Track only records interactions; a late /api/config read is a feature-flag
  // refresh, not data leaving the device.
  apiCalls.length = 0;
  const shell = page.locator(".deck-shell");
  await expect(shell).toHaveAttribute("data-paused", "false");

  await showcaseBtn.click();
  const panel = page.getByTestId("records-library-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute("data-mode", "showcase");

  // Opening records pauses slides (and music via nav.frozen).
  await expect(shell).toHaveAttribute("data-paused", "true");
  await expect(shell).toHaveAttribute("data-nav-frozen", "true");
  await expect(panel).toContainText("Показано: 20");

  // Deterministic seeded 20 for synthetic group fixture.
  const featuredButtons = panel.locator(".records-open-card-btn");
  await expect(featuredButtons).toHaveCount(20);
  const featuredNums = await featuredButtons.evaluateAll((els) =>
    els.map((el) => Number(el.getAttribute("data-record-btn"))),
  );
  expect(featuredNums).toEqual([
    1, 4, 5, 7, 10, 13, 16, 17, 18, 19, 22, 23, 24, 25, 26, 27, 38, 42, 44, 45,
  ]);

  // Open card #4 (has guess): value hidden before reveal, then reveal with feedback.
  await panel.locator('[data-record-btn="4"]').click();
  const card4 = panel.locator('article[data-record-num="4"]');
  await expect(card4).toBeVisible();
  await expect(card4).toHaveAttribute("data-revealed", "false");
  await expect(card4.locator("[data-record-value]")).toHaveCount(0);

  await card4.locator(".records-option-btn").first().click();
  await expect(card4).toHaveAttribute("data-revealed", "true");
  await expect(card4.locator("[data-record-value]")).toBeVisible();
  await expect(card4.locator(".records-guess-feedback")).toBeVisible();
  await expect(card4.locator(".records-context")).toBeVisible();

  // Item 45 Receipts: top list expands inside card.
  await card4.locator(".records-receipts-details summary").click();
  await expect(card4.locator(".records-receipts-tables")).toBeVisible();

  // Next card from card #4 (index 1) advances to index 2 (item #5, card 3 of 20).
  await panel.locator(".records-next-card-btn").click();
  await expect(panel.locator(".records-card-counter")).toContainText("3 из 20");

  // Switch to «Остальная статистика»: remaining 18 available items, disjoint from 20.
  await panel.locator(".records-switch-other-btn").click();
  await expect(panel).toHaveAttribute("data-mode", "other");
  const otherCards = panel.locator(".records-other-list .records-card");
  await expect(otherCards).toHaveCount(18);
  const otherNums = await otherCards.evaluateAll((els) =>
    els.map((el) => Number(el.getAttribute("data-record-num"))),
  );
  for (const n of featuredNums) expect(otherNums).not.toContain(n);

  // Item with guess (#3) in remaining list hides its value until answered/skipped.
  const card3 = panel.locator('article[data-record-num="3"]');
  await expect(card3).toHaveAttribute("data-revealed", "false");
  await card3.locator(".records-skip-guess-btn").click();
  await expect(card3).toHaveAttribute("data-revealed", "true");
  await expect(card3.locator("[data-record-value]")).toBeVisible();

  // Unavailable categories listed honestly with reasons (46 - 38 = 8).
  await expect(panel.locator(".records-unavailable-details")).toContainText(
    "(8)",
  );

  // No /api/ requests happened while computing or browsing records locally.
  expect(apiCalls.filter((call) => !call.includes("/api/config"))).toEqual([]);

  // Close panel via Escape -> resumes previous playing state.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(shell).toHaveAttribute("data-paused", "false");

  // Re-enter the finale and open «Остальная статистика» from there.
  await gotoFinale(page);
  await expect(page.locator(".deck-counter")).toHaveText("10 / 10");
  const otherFinaleBtn = page.getByTestId("records-other-stats-button");
  await expect(otherFinaleBtn).toBeVisible();
  await expect(otherFinaleBtn).toHaveText("Остальная статистика");
  await otherFinaleBtn.click();
  await expect(page.getByTestId("records-library-panel")).toHaveAttribute(
    "data-mode",
    "other",
  );
  await page.getByTestId("records-close").click();

  // Narrow 360px width with panel open has no horizontal overflow.
  await page.setViewportSize({ width: 360, height: 800 });
  await otherFinaleBtn.click();
  const panelAt360 = page.getByTestId("records-library-panel");
  await expect(panelAt360).toBeVisible();
  const otherWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(otherWidth).toBeLessThanOrEqual(361);
  // Also check showcase grid with word-value buttons (#17 longest word) at 360px.
  await panelAt360.locator(".records-switch-showcase-btn").click();
  await expect(
    panelAt360.locator(".records-open-card-btn").first(),
  ).toBeVisible();
  const gridWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(gridWidth).toBeLessThanOrEqual(361);
});

test("records library respects hideNames toggle in rendered DOM (#60)", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const participantNames = [
    ...new Set(
      groupFixture.messages
        .map((m) => ("from" in m && typeof m.from === "string" ? m.from : null))
        .filter((n): n is string => n !== null && n.trim().length > 1),
    ),
  ];
  expect(participantNames.length).toBeGreaterThan(0);

  await page.goto("/");
  await page
    .locator('input[type="file"]:not(.ocr-file-input)')
    .setInputFiles(path.resolve("fixtures/synthetic/group/result.json"));
  await confirmVerify(page, { hideNames: true });
  await expect(page.locator(".deck-slide")).toBeVisible({ timeout: 20_000 });
  await gotoFinale(page);

  await page.getByTestId("records-showcase-button").click();
  const panel = page.getByTestId("records-library-panel");
  await expect(panel).toBeVisible();

  const text = (await panel.textContent()) ?? "";
  for (const name of participantNames) {
    expect(text).not.toContain(name);
  }

  // Open cards (including person-valued ones) to check DOM still hides names.
  await panel.locator(".records-open-card-btn").nth(0).click();
  const cardText = (await panel.textContent()) ?? "";
  for (const name of participantNames) {
    expect(cardText).not.toContain(name);
  }
});
