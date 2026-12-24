import { spawn } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

// Serves web/dist with the production Caddyfile CSP, proxies /api to a local
// uvicorn with links+soundtrack enabled, and checks the main flows in Chromium.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "web/dist");
const FIXTURE = path.join(ROOT, "fixtures/synthetic/group/result.json");
const WAV = path.join(ROOT, "web/public/audio/default-loop.wav");

const caddy = readFileSync(path.join(ROOT, "Caddyfile"), "utf8");
const CSP = caddy.match(/Content-Security-Policy\s+"([^"]+)"/)?.[1];
if (!CSP) {
  console.error("Content-Security-Policy not found in Caddyfile");
  process.exit(1);
}
if (!existsSync(path.join(DIST, "index.html"))) {
  console.error("web/dist/index.html not found; run `pnpm build` first");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function startStaticServer(apiPort, webPort) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const proxy = http.request(
        {
          host: "127.0.0.1",
          port: apiPort,
          path: req.url,
          method: req.method,
          headers: { ...req.headers, host: `127.0.0.1:${apiPort}` },
        },
        (upstream) => {
          res.writeHead(upstream.statusCode ?? 502, {
            ...upstream.headers,
            "content-security-policy": CSP,
            "referrer-policy": "no-referrer",
            "x-content-type-options": "nosniff",
          });
          upstream.pipe(res);
        },
      );
      proxy.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(proxy);
      return;
    }

    const pathname = decodeURIComponent(url.pathname);
    const rel = pathname.replace(/^\/+/, "") || "index.html";
    let filePath = path.resolve(DIST, rel);
    if (!filePath.startsWith(path.resolve(DIST))) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      if (path.extname(pathname)) {
        res.writeHead(404);
        res.end();
        return;
      }
      filePath = path.join(DIST, "index.html");
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "content-length": statSync(filePath).size,
      "content-security-policy": CSP,
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "cache-control":
        ext === ".html"
          ? "no-cache"
          : pathname.startsWith("/assets/")
            ? "public, max-age=31536000, immutable"
            : "public, max-age=604800",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(webPort, "127.0.0.1", () => resolve(server));
  });
}

async function waitForApi(apiPort, logs) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${apiPort}/api/config`);
      if (res.ok) return await res.json();
    } catch {
      // still starting
    }
    await sleep(200);
  }
  throw new Error(`API did not start:\n${logs.join("")}`);
}

const INIT_SCRIPT = () => {
  window.__cspViolations = [];
  const seen = new Set();
  const record = (event) => {
    const item = {
      effectiveDirective: event.effectiveDirective,
      blockedURI: event.blockedURI,
      sourceFile: event.sourceFile,
      lineNumber: event.lineNumber,
      columnNumber: event.columnNumber,
      sample: event.sample,
    };
    const key = JSON.stringify(item);
    if (seen.has(key)) return;
    seen.add(key);
    window.__cspViolations.push(item);
  };
  document.addEventListener("securitypolicyviolation", record);
  window.addEventListener("securitypolicyviolation", record, true);

  window.__audio = [];
  const OriginalAudio = window.Audio;
  window.Audio = new Proxy(OriginalAudio, {
    construct(target, args) {
      const instance = new target(...args);
      window.__audio.push(instance);
      return instance;
    },
  });
};

const results = [];

async function runFlow(browser, name, options, body) {
  const context = await browser.newContext(options);
  await context.addInitScript(INIT_SCRIPT);
  const events = {
    consoleErrors: [],
    pageErrors: [],
    requestFailures: [],
    badResponses: [],
  };
  const pages = [];
  const track = (page) => {
    pages.push(page);
    page.on("console", (msg) => {
      if (msg.type() === "error") events.consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => events.pageErrors.push(err.message));
    page.on("requestfailed", (req) => {
      const failure = req.failure()?.errorText ?? "";
      // Switching <audio> src to a seeded chunk aborts the fallback loop fetch by design.
      if (failure.includes("ERR_ABORTED")) return;
      events.requestFailures.push(`${req.method()} ${req.url()} ${failure}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 400) {
        events.badResponses.push(`${res.status()} ${res.url()}`);
      }
    });
    return page;
  };
  const violations = [];
  try {
    await body({
      context,
      track,
      newPage: async () => track(await context.newPage()),
    });
    for (const page of pages) {
      if (page.isClosed()) continue;
      violations.push(
        ...(await page.evaluate(() => window.__cspViolations ?? [])),
      );
    }
    const problems = [
      ...violations.map(
        (v) =>
          `CSP ${v.effectiveDirective} blocked ${v.blockedURI}${v.sample ? ` (${v.sample})` : ""}`,
      ),
      ...events.consoleErrors.map((text) => `console.error: ${text}`),
      ...events.pageErrors.map((text) => `pageerror: ${text}`),
      ...events.requestFailures.map((text) => `requestfailed: ${text}`),
      ...events.badResponses.map((text) => `bad response: ${text}`),
    ];
    results.push({ name, passed: problems.length === 0, problems });
  } catch (error) {
    results.push({
      name,
      passed: false,
      problems: [String(error?.message ?? error)],
    });
  } finally {
    await context.close();
  }
}

const apiLog = [];
let apiProcess = null;
let server = null;
let browser = null;
let tempDir = null;

try {
  const apiPort = await freePort();
  const webPort = await freePort();
  const base = `http://127.0.0.1:${webPort}`;
  tempDir = mkdtempSync(path.join(os.tmpdir(), "tgwrapped-csp-"));
  const flagsPath = path.join(tempDir, "flags.json");
  writeFileSync(
    flagsPath,
    JSON.stringify({ soundtrack: true, serverNlp: false, links: true }),
  );
  const python =
    process.platform === "win32"
      ? path.join(ROOT, "server/.venv/Scripts/python.exe")
      : path.join(ROOT, "server/.venv/bin/python");
  if (!existsSync(python)) {
    throw new Error("server/.venv not found; set up the API environment first");
  }
  apiProcess = spawn(
    python,
    [
      "-m",
      "uvicorn",
      "app.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      String(apiPort),
    ],
    {
      cwd: path.join(ROOT, "server"),
      env: {
        ...process.env,
        FLAGS_PATH: flagsPath,
        LINKS_DB_PATH: path.join(tempDir, "links.sqlite3"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  apiProcess.stdout.on("data", (chunk) => apiLog.push(String(chunk)));
  apiProcess.stderr.on("data", (chunk) => apiLog.push(String(chunk)));
  const config = await waitForApi(apiPort, apiLog);
  server = await startStaticServer(apiPort, webPort);
  const served = await fetch(`${base}/`);
  if (served.headers.get("content-security-policy") !== CSP) {
    throw new Error("CSP header mismatch");
  }

  browser = await chromium.launch({
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });

  await runFlow(browser, "demo deck", {}, async ({ newPage }) => {
    const page = await newPage();
    await page.goto(`${base}/`, { waitUntil: "load" });
    await page
      .getByRole("heading", { name: "Telegram Wrapped 2026" })
      .waitFor({ timeout: 15_000 });
    const startCanvas = page.locator(".start-topography canvas");
    await startCanvas.waitFor({ timeout: 15_000 });
    const startHasWebgl = await startCanvas.evaluate((el) => {
      const canvas = el;
      return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
    });
    if (!startHasWebgl)
      throw new Error("start Topography WebGL is not available");
    await page.getByRole("button", { name: "Смотреть демо" }).click();
    await page.locator(".deck-counter").waitFor({ timeout: 15_000 });
    if ((await page.locator(".deck-counter").textContent()) !== "1 / 10") {
      throw new Error("demo deck did not start at slide 1");
    }
    await page.locator(".deck-slide").waitFor({ timeout: 15_000 });
    await page.locator(".soundtrack-chip").waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () => {
        const chip = document.querySelector(".soundtrack-chip");
        const audio = window.__audio?.[0];
        return (
          chip?.textContent?.includes("Фоновая музыка") &&
          audio?.src.startsWith("blob:") &&
          !audio.paused
        );
      },
      null,
      { timeout: 10_000 },
    );
    const state = await page.evaluate(async () => {
      await document.fonts.ready;
      const background = document.querySelector(".background-canvas");
      const audio = window.__audio?.[0];
      return {
        backgroundWidth: background?.width ?? 0,
        backgroundCss: background?.style.background.length ?? 0,
        fontLoaded: Array.from(document.fonts).some(
          (face) => face.family.includes("Onest") && face.status === "loaded",
        ),
        displayLoaded: Array.from(document.fonts).some(
          (face) =>
            face.family.includes("Unbounded") && face.status === "loaded",
        ),
        audioPaused: audio?.paused ?? true,
      };
    });
    if (
      state.backgroundWidth <= 0 ||
      state.backgroundCss <= 0 ||
      !state.fontLoaded ||
      !state.displayLoaded
    ) {
      throw new Error(`background/font check failed: ${JSON.stringify(state)}`);
    }
    const pause = page.locator(".deck-pause");
    await pause.click();
    await page.waitForFunction(() => window.__audio?.[0]?.paused === true);
    await pause.click();
    await page.waitForFunction(() => window.__audio?.[0]?.paused === false);
    const chipPause = page.locator(".soundtrack-chip-button").first();
    await chipPause.click();
    await page.waitForFunction(() => window.__audio?.[0]?.paused === true);
    await chipPause.click();
    await page.waitForFunction(() => window.__audio?.[0]?.paused === false);
  });

  await runFlow(
    browser,
    "upload + preview + PNG",
    { acceptDownloads: true },
    async ({ newPage }) => {
      const page = await newPage();
      const wav = readFileSync(WAV);
      const previewUrl =
        "https://cdns-preview-1.dzcdn.net/stream/csp-check-preview.wav";
      await page.route("**/api/search**", (route) =>
        route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            items: [
              {
                id: "1",
                title: "Синтетический трек",
                artist: "Тестовый артист",
                preview: previewUrl,
              },
            ],
          }),
        }),
      );
      await page.route("**/api/track/1", (route) =>
        route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            id: "1",
            title: "Синтетический трек",
            artist: "Тестовый артист",
            preview: previewUrl,
          }),
        }),
      );
      await page.route(previewUrl, (route) =>
        route.fulfill({
          contentType: "audio/wav",
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Content-Length": String(wav.length),
          },
          body: wav,
        }),
      );

      await page.goto(`${base}/`, { waitUntil: "load" });
      await page.locator('input[type="file"]').setInputFiles(FIXTURE);
      await page
        .getByRole("heading", { name: "Проверьте данные перед сборкой" })
        .waitFor({ timeout: 20_000 });
      await page.locator(".soundtrack-search-input").fill("синтетический трек");
      await page
        .getByRole("button", { name: /Выбрать: Тестовый артист/ })
        .click({ timeout: 10_000 });
      await page.locator(".soundtrack-picker-ready").waitFor({
        timeout: 10_000,
      });
      await page.selectOption("#verify-me", { index: 1 });
      await page
        .getByRole("button", { name: "Подтвердить и продолжить" })
        .click();
      await page.locator(".deck-counter").waitFor({ timeout: 15_000 });
      await page.locator(".deck-slide").waitFor({ timeout: 15_000 });
      await page.waitForFunction(
        () => {
          const audio = window.__audio?.[0];
          return audio?.src.startsWith("blob:") && !audio.paused;
        },
        null,
        { timeout: 10_000 },
      );
      await page.getByRole("button", { name: "Следующий слайд" }).click();
      await page.waitForFunction(
        () => document.querySelector(".deck-counter")?.textContent === "2 / 10",
      );
      const downloadPromise = page.waitForEvent("download", {
        timeout: 15_000,
      });
      await page.getByRole("button", { name: "Скачать PNG" }).click();
      const download = await downloadPromise;
      const png = readFileSync(await download.path());
      if (
        png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
        png.readUInt32BE(16) !== 1080 ||
        png.readUInt32BE(20) !== 1920
      ) {
        throw new Error("invalid PNG export");
      }
    },
  );

  await runFlow(
    browser,
    "share link + viewer",
    { permissions: ["clipboard-read", "clipboard-write"] },
    async ({ newPage }) => {
      const page = await newPage();
      await page.goto(`${base}/`, { waitUntil: "load" });
      await page.getByRole("button", { name: "Смотреть демо" }).click();
      await page.locator(".deck-counter").waitFor({ timeout: 15_000 });
      await page
        .getByRole("button", { name: "Поделиться ссылкой" })
        .click({ timeout: 10_000 });
      await page.locator(".share-url").waitFor({ timeout: 15_000 });
      const shareUrl = (await page.locator(".share-url").textContent())?.trim();
      if (
        !shareUrl ||
        !new RegExp(`^${base}/w/[0-9a-f]{32}#[A-Za-z0-9_-]{43}$`).test(shareUrl)
      ) {
        throw new Error(`unexpected share URL: ${shareUrl}`);
      }
      await page.getByRole("button", { name: "Скопировать ссылку" }).click();
      await page.getByRole("button", { name: "Ссылка скопирована" }).waitFor();
      const clipboard = await page.evaluate(() =>
        navigator.clipboard.readText(),
      );
      if (clipboard !== shareUrl) {
        throw new Error("clipboard does not match share URL");
      }
      const viewer = await newPage();
      await viewer.goto(shareUrl, { waitUntil: "load" });
      const viewerSlide = viewer.locator(".link-viewer--deck .deck-slide");
      await viewerSlide.waitFor({ timeout: 15_000 });
      await viewer
        .locator(".link-viewer--deck .deck-counter")
        .filter({ hasText: "1 / 10" })
        .waitFor({ timeout: 15_000 });
      const slideBox = await viewerSlide.boundingBox();
      if (!slideBox || slideBox.width < 150 || slideBox.height < 250) {
        throw new Error("shared viewer slide is not rendered as DOM");
      }
      await viewer
        .getByRole("button", { name: "Включить музыку" })
        .click({ timeout: 10_000 });
      await viewer.waitForFunction(
        () => {
          const audio = window.__audio?.[0];
          return audio?.src.startsWith("blob:") && !audio.paused;
        },
        null,
        { timeout: 15_000 },
      );
      await viewer.getByRole("button", { name: "Следующий слайд" }).click();
      await viewer
        .locator(".link-viewer--deck .deck-counter")
        .filter({ hasText: "2 / 10" })
        .waitFor({ timeout: 15_000 });
    },
  );

  console.log(`CSP: ${CSP}`);
  console.log(`API config: ${JSON.stringify(config)}`);
  for (const result of results) {
    console.log(`${result.passed ? "PASS" : "FAIL"} ${result.name}`);
    for (const problem of result.problems) console.log(`  - ${problem}`);
  }
  if (results.some((result) => !result.passed)) process.exitCode = 1;
} catch (error) {
  console.error(error);
  if (apiLog.length > 0) console.error(apiLog.join(""));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  if (apiProcess && apiProcess.exitCode === null) apiProcess.kill();
  if (tempDir) {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
}
