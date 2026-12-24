import path from "node:path";
import { chromium } from "@playwright/test";

const BASE = "http://127.0.0.1:4174/";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForTimeout(1400);
await page.getByRole("button", { name: "Смотреть демо" }).click();
await page.locator(".deck-counter").waitFor({ timeout: 15000 });
for (let i = 0; i < 10; i += 1) {
  const n = String(i + 1).padStart(2, "0");
  await page.waitForTimeout(1900);
  await page.screenshot({
    path: path.join("docs/screenshots", `step4-desktop-group-s${n}.jpg`),
    type: "jpeg",
    quality: 88,
  });
  if (i < 9) {
    await page.getByRole("button", { name: "Следующий слайд" }).click();
    await page.waitForTimeout(250);
  }
}
await ctx.close();
await browser.close();
