import { execFile, spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { chromium } from "@playwright/test";

const DEFAULT_FILES = [
  "fixtures/synthetic/bench/20mb/result.json",
  "fixtures/synthetic/100mb/result.json",
];
const files = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const targets = files.length > 0 ? files : DEFAULT_FILES;
const PORT = 4175;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, timeoutMs = 30_000) {
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error(`preview server did not start: ${url}`);
}

const PS_TREE_RSS = `
$root = ROOT_PID
$procs = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize
$ids = New-Object 'System.Collections.Generic.HashSet[int]'
[void]$ids.Add($root)
$changed = $true
while ($changed) {
  $changed = $false
  foreach ($p in $procs) {
    if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) {
      [void]$ids.Add([int]$p.ProcessId)
      $changed = $true
    }
  }
}
$sum = 0
foreach ($p in $procs) {
  if ($ids.Contains([int]$p.ProcessId)) { $sum += [int64]$p.WorkingSetSize }
}
Write-Output $sum
`;

function sampleTreeRss(pid) {
  return new Promise((resolve) => {
    const script = PS_TREE_RSS.replace("ROOT_PID", String(pid));
    execFile(
      "powershell",
      ["-NoProfile", "-Command", script],
      { windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        const value = Number(String(stdout).trim());
        resolve(Number.isFinite(value) ? value : null);
      },
    );
  });
}

async function measure(file) {
  const info = await stat(file);
  const server = await chromium.launchServer({
    headless: true,
    host: "127.0.0.1",
    args: ["--enable-precise-memory-info"],
  });
  const pid = server.process()?.pid;
  if (!pid) throw new Error("browser pid unavailable");
  const browser = await chromium.connect(server.wsEndpoint());
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(BASE_URL);
  await page.waitForSelector('input[type="file"]');

  let peakRss = 0;
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      const rss = await sampleTreeRss(pid);
      if (rss !== null) peakRss = Math.max(peakRss, rss);
      await sleep(400);
    }
  })();
  const baselineRss = await sampleTreeRss(pid);

  const started = performance.now();
  await page.locator('input[type="file"]').setInputFiles(file);
  await page.waitForSelector("#verify-me", { timeout: 600_000 });
  await page.selectOption("#verify-me", { index: 1 });
  await page.click(".verify-confirm");
  await page.waitForFunction(
    () => {
      const counter = document.querySelector(".deck-counter");
      return counter?.textContent?.includes("1 / 10") ?? false;
    },
    null,
    { timeout: 600_000 },
  );
  const elapsed = performance.now() - started;
  sampling = false;
  await sampler;
  const finalRss = await sampleTreeRss(pid);
  const heap = await page.evaluate(() => {
    const memory = performance.memory;
    if (!memory) return null;
    return {
      usedMB: memory.usedJSHeapSize / 1024 / 1024,
      totalMB: memory.totalJSHeapSize / 1024 / 1024,
      limitMB: memory.jsHeapSizeLimit / 1024 / 1024,
    };
  });
  const slideText = await page.locator(".stage > p.sr-only").textContent();

  await context.close();
  await browser.close();
  await server.close();

  return {
    file,
    fileBytes: info.size,
    timeMs: Math.round(elapsed),
    baselineRssMB:
      baselineRss === null
        ? null
        : Number((baselineRss / 1024 / 1024).toFixed(1)),
    finalRssMB:
      finalRss === null ? null : Number((finalRss / 1024 / 1024).toFixed(1)),
    peakRssMB: Number((peakRss / 1024 / 1024).toFixed(1)),
    pageHeapUsedMB: heap ? Number(heap.usedMB.toFixed(1)) : null,
    pageHeapTotalMB: heap ? Number(heap.totalMB.toFixed(1)) : null,
    errors,
    firstSlideTextLength: slideText?.length ?? 0,
  };
}

const preview = spawn(
  "pnpm",
  [
    "--filter",
    "@tgwrapped/web",
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    String(PORT),
  ],
  { stdio: "ignore", shell: true },
);

try {
  await waitForServer(BASE_URL);
  for (const file of targets) {
    const result = await measure(file);
    console.log(JSON.stringify(result, null, 2));
  }
} finally {
  if (process.platform === "win32" && preview.pid) {
    execFile(
      "taskkill",
      ["/PID", String(preview.pid), "/T", "/F"],
      { windowsHide: true },
      () => {},
    );
  } else {
    preview.kill();
  }
}
