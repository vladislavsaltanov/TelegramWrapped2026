import path from "node:path";
import { chromium } from "@playwright/test";

const BASE = "http://127.0.0.1:4174/";
const OUT = "docs/screenshots";
const browser = await chromium.launch();

async function deck(label, viewport, button) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(1400);
  await page.screenshot({
    path: path.join(OUT, `step3-${label}-start.jpg`),
    type: "jpeg",
    quality: 86,
  });
  await page.getByRole("button", { name: button }).click();
  await page.locator(".deck-counter").waitFor({ timeout: 15_000 });
  for (let i = 0; i < 10; i += 1) {
    const n = String(i + 1).padStart(2, "0");
    await page.waitForTimeout(1700);
    await page.screenshot({
      path: path.join(OUT, `step3-${label}-s${n}.jpg`),
      type: "jpeg",
      quality: 86,
    });
    if (i < 9) {
      await page.getByRole("button", { name: "Следующий слайд" }).click();
      await page.waitForTimeout(250);
    }
  }
  await ctx.close();
}

async function processing(label, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page
    .locator('input[type="file"]')
    .setInputFiles(path.resolve("fixtures/synthetic/bench/20mb/result.json"));
  await page.locator(".flow-shell--processing").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(OUT, `step3-${label}-processing.jpg`),
    type: "jpeg",
    quality: 86,
  });
  await ctx.close();
}

await deck("desktop-group", { width: 1440, height: 900 }, "Смотреть демо");
await deck("desktop-dm", { width: 1440, height: 900 }, "Демо личного чата");
await deck("mobile-group", { width: 390, height: 844 }, "Смотреть демо");
await deck("mobile-dm", { width: 390, height: 844 }, "Демо личного чата");
await processing("desktop", { width: 1440, height: 900 });
await processing("mobile", { width: 390, height: 844 });
await browser.close();
