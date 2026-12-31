import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

async function stepNextBeat(page: import("@playwright/test").Page) {
  const readKey = async () => {
    const loc = page.locator(".deck-slide").first();
    return `${await loc.getAttribute("data-slide-id")}:${await loc.getAttribute("data-act-index")}`;
  };
  const before = await readKey();
  await page.keyboard.press("ArrowRight");
  await expect.poll(readKey, { timeout: 2500 }).not.toBe(before);
}

const GROUP_FIXTURE = path.resolve("fixtures/synthetic/group/result.json");
const FORBIDDEN_NAMES = [
  "Вера",
  "Аня",
  "Борис",
  "Гоша",
  "Синтетическая группа",
];

interface PostedJob {
  id: string;
  body: {
    items: Array<{ i: number; text: string; author?: string }>;
  };
}

async function uploadAndConfirm(page: Page) {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(GROUP_FIXTURE);
  await expect(
    page.getByRole("heading", { name: "Проверьте данные перед сборкой" }),
  ).toBeVisible({ timeout: 15_000 });
  await page.selectOption("#verify-me", { index: 1 });
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).click();
}

async function uploadAndOpenDeck(page: Page) {
  await uploadAndConfirm(page);
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
}

/** The tone analysis runs as its own step before the first slide. */
async function uploadAndOpenAnalysis(page: Page) {
  await uploadAndConfirm(page);
  await expect(page.locator(".analysis-page")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".nlp-panel")).toBeVisible();
}

async function continueToDeck(page: Page) {
  const footer = page.locator(".analysis-actions");
  const proceed = footer.getByRole("button", { name: "Продолжить" });
  if ((await proceed.count()) > 0) await proceed.click();
  else await footer.locator("button").first().click();
  await expect(page.locator(".deck-counter")).toHaveText("1 / 10", {
    timeout: 15_000,
  });
}

function mockScores() {
  return {
    "emo:joy": 0.81,
    "emo:gratitude": 0.62,
    "emo:neutral": 0.15,
    "tilt:friendly": 0.72,
    "tilt:work": 0.08,
    "tilt:study": 0.05,
    "tilt:gaming": 0.05,
    "tilt:smalltalk": 0.1,
    "style:warm_supporter": 0.85,
    "style:witty_joker": 0.15,
    "topic:travel": 0.75,
    "topic:food": 0.25,
  };
}

test("server NLP requires explicit consent, encrypts author, streams queue results and applies tilt/mood", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const posts: PostedJob[] = [];
  let aiRequests = 0;

  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: false,
        serverNlp: true,
        links: false,
      }),
    }),
  );

  await page.route("**/api/ai/jobs", async (route) => {
    if (route.request().method() !== "POST") {
      return route.fulfill({ status: 405, body: "{}" });
    }
    aiRequests += 1;
    const body = route.request().postDataJSON() as PostedJob["body"];
    // Server sees neither plaintext names inside text nor participant ids outside encrypted author.
    for (const item of body.items) {
      expect(typeof item.author).toBe("string");
      for (const name of FORBIDDEN_NAMES) {
        expect(item.text).not.toContain(name);
      }
      expect(Object.keys(item).sort()).toEqual(["author", "i", "text"]);
    }
    posts.push({ id: "a".repeat(32), body });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "a".repeat(32),
        token: "t".repeat(43),
        position: 1,
        state: "queued",
      }),
    });
  });

  await page.route("**/api/ai/jobs/*/events", async (route) => {
    const req = route.request();
    expect(req.url()).not.toContain("t".repeat(43));
    expect(req.headers()["x-job-token"]).toBe("t".repeat(43));

    const posted = posts[posts.length - 1];
    if (!posted) {
      return route.fulfill({ status: 404, body: "{}" });
    }
    const status1 = {
      type: "status",
      id: posted.id,
      state: "queued",
      position: 1,
      queueLength: 2,
      cpuLoad: 91,
      ramLoad: 40,
      progress: 0,
      reason: "cpu_load",
    };
    const status2 = {
      type: "status",
      id: posted.id,
      state: "running",
      position: 0,
      queueLength: 0,
      cpuLoad: 40,
      ramLoad: 45,
      progress: 0.1,
    };
    const results = posted.body.items.map((item) => ({
      type: "result",
      i: item.i,
      author: item.author,
      scores: mockScores(),
    }));
    const lines = [
      JSON.stringify(status1),
      JSON.stringify(status2),
      ...results.map((r) => JSON.stringify(r)),
      JSON.stringify({ type: "done", sampleSize: results.length }),
    ].join("\n");

    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: `${lines}\n`,
    });
  });

  await uploadAndOpenAnalysis(page);

  // A4.1: zero AI requests before explicit consent click.
  await page.waitForTimeout(500);
  expect(aiRequests).toBe(0);
  const banner = page.locator(".nlp-panel");

  await banner
    .getByRole("button", { name: "Согласен, отправить выборку" })
    .click();

  await expect(banner).toContainText("Готово. Разобрали", {
    timeout: 20_000,
  });
  await continueToDeck(page);
  expect(posts).toHaveLength(1);
  const sampleSize = posts[0]?.body.items.length ?? 0;
  expect(sampleSize).toBeGreaterThan(0);

  // Navigate to words chapter (segment 8); tilt & mood have their own beat.
  await page.locator(".deck-segment-nav button").nth(7).click();
  for (let i = 0; i < 6; i++) {
    if (
      (await page.locator(".deck-slide").textContent())?.includes("Уклон чата")
    )
      break;
    await stepNextBeat(page);
  }
  await expect(page.locator(".deck-slide")).toContainText("Уклон чата");
  await expect(page.locator(".deck-slide")).toContainText("Дружеское общение");
  // Tone and mood are separate beats so tall bar stacks fit one screen.
  for (let i = 0; i < 3; i++) {
    if (
      (await page.locator(".deck-slide").textContent())?.includes(
        "Настроение чата",
      )
    )
      break;
    await stepNextBeat(page);
  }
  await expect(page.locator(".deck-slide")).toContainText("Настроение чата");

  // IndexedDB checkpoint holds aggregated results only (pending texts wiped).
  const storedRaw = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("tgwrapped-nlp", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const records = await new Promise<unknown[]>((resolve, reject) => {
      const tx = db.transaction("jobs", "readonly");
      const req = tx.objectStore("jobs").getAll();
      req.onsuccess = () => resolve(req.result as unknown[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return JSON.stringify(records);
  });
  expect(storedRaw).not.toContain("pending_text_sentinel");
  const parsed = JSON.parse(storedRaw) as Array<{
    done: boolean;
    pending: unknown[];
    results: unknown[];
  }>;
  expect(parsed[0]?.done).toBe(true);
  expect(parsed[0]?.pending).toEqual([]);
  expect(parsed[0]?.results).toEqual([]);
  const storedConsent = await page.evaluate(() =>
    sessionStorage.getItem("tgwrapped.nlpConsent.v1"),
  );
  expect(storedConsent).toBeNull();
});

test("serverNlp=false renders no NLP consent banner and never calls /api/ai/jobs", async ({
  page,
}) => {
  let aiCalls = 0;
  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: false,
        serverNlp: false,
        links: false,
      }),
    }),
  );
  await page.route("**/api/ai/jobs**", (route) => {
    aiCalls += 1;
    return route.fulfill({ status: 200, body: "{}" });
  });

  await uploadAndOpenDeck(page);
  await page.waitForTimeout(500);
  await expect(page.locator(".nlp-panel")).toHaveCount(0);
  await expect(page.locator(".analysis-page")).toHaveCount(0);
  expect(aiCalls).toBe(0);
});

test("page reload resumes remaining windows from local checkpoint without re-selecting file", async ({
  page,
}) => {
  const batchSizes: number[] = [];
  let runCounter = 0;
  let lastItems: PostedJob["body"]["items"] = [];

  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: false,
        serverNlp: true,
        links: false,
      }),
    }),
  );

  await page.route("**/api/ai/jobs", async (route) => {
    const body = route.request().postDataJSON() as PostedJob["body"];
    lastItems = body.items;
    runCounter += 1;
    batchSizes.push(body.items.length);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: runCounter.toString(16).padStart(32, "0"),
        token: "t".repeat(43),
        position: 0,
        state: "running",
      }),
    });
  });

  await page.route("**/api/ai/jobs/*/events", async (route) => {
    const isFirstRun = runCounter === 1;
    const k = Math.max(1, Math.min(25, Math.floor(lastItems.length * 0.4)));
    const subset = isFirstRun ? lastItems.slice(0, k) : lastItems;
    const results = subset.map((item) => ({
      type: "result",
      i: item.i,
      author: item.author,
      scores: mockScores(),
    }));
    const lines = `${results.map((r) => JSON.stringify(r)).join("\n")}\n`;
    if (isFirstRun) {
      // Network drops mid-job: NDJSON ends at EOF WITHOUT terminal `done`.
      return route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: lines,
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: `${lines}${JSON.stringify({ type: "done", sampleSize: subset.length })}\n`,
    });
  });

  await uploadAndOpenAnalysis(page);
  await page
    .locator(".nlp-panel")
    .getByRole("button", { name: "Согласен, отправить выборку" })
    .click();

  // First run aborts at EOF without `done`; panel shows error state with saved pending checkpoint.
  await expect(page.locator(".nlp-panel")).toContainText("Разбор прервался", {
    timeout: 20_000,
  });
  expect(batchSizes).toHaveLength(1);
  const firstCount = batchSizes[0] ?? 0;
  const k = Math.max(1, Math.min(25, Math.floor(firstCount * 0.4)));

  await page.reload();

  await expect(
    page.getByRole("heading", {
      name: "Есть незаконченный обзор: продолжить или удалить",
    }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Продолжить" }).click();
  // The restored session still has an unfinished checkpoint, so the analysis
  // step comes back before the deck.
  await expect(page.locator(".analysis-page")).toBeVisible({ timeout: 15_000 });

  // Consent in sessionStorage triggers auto-resume of ONLY remaining windows from IDB.
  await expect(page.locator(".nlp-panel")).toContainText("Готово. Разобрали", {
    timeout: 25_000,
  });
  expect(batchSizes.length).toBe(2);
  expect(batchSizes[1]).toBe(firstCount - k);
  expect(batchSizes[1] ?? 0).toBeLessThan(firstCount);
});

test("explicit Cancel revokes auto-resume consent so reload never resends without new click", async ({
  page,
}) => {
  let posts = 0;
  let streamStarted = false;
  let releaseStream: () => void = () => {};

  await page.route("**/api/config", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        soundtrack: false,
        serverNlp: true,
        links: false,
      }),
    }),
  );

  await page.route("**/api/ai/jobs/*", (route) => {
    if (route.request().method() === "DELETE") {
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fallback();
  });

  await page.route("**/api/ai/jobs", async (route) => {
    posts += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "b".repeat(32),
        token: "t".repeat(43),
        position: 0,
        state: "running",
      }),
    });
  });

  await page.route("**/api/ai/jobs/*/events", async (route) => {
    streamStarted = true;
    await new Promise<void>((resolve) => {
      releaseStream = resolve;
    });
    await route
      .fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: `${JSON.stringify({ type: "done", sampleSize: 0 })}\n`,
      })
      .catch(() => {});
  });

  await uploadAndOpenAnalysis(page);
  await page
    .locator(".nlp-panel")
    .getByRole("button", { name: "Согласен, отправить выборку" })
    .click();

  const banner = page.locator(".nlp-panel");
  const cancelBtn = banner.getByRole("button", { name: "Отменить" });
  await expect(cancelBtn).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => streamStarted, { timeout: 15_000 }).toBe(true);
  expect(posts).toBe(1);
  await cancelBtn.click();
  await expect(banner).toContainText("Остановлено. Остаток сохранён", {
    timeout: 10_000,
  });
  releaseStream();

  // Reload: consent marker was cleared on Cancel, so no auto-submission occurs.
  await page.reload();
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.locator(".analysis-page")).toBeVisible({ timeout: 15_000 });
  await expect(
    page
      .locator(".nlp-panel")
      .getByRole("button", { name: /Досчитать оставшиеся фрагменты/ }),
  ).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(800);
  expect(posts).toBe(1);
});
