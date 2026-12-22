import { performance } from "node:perf_hooks";
import { generateMillionWordsFixture } from "../fixtures/src/generate.ts";

const chat = generateMillionWordsFixture();
const texts = chat.messages.map((message) => message.text);
const RUNS = 3;

function normalizeWithCache(raw, cache) {
  let normalized = cache.get(raw);
  if (normalized === undefined) {
    normalized = raw
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/(.)\1{2,}/g, "$1$1");
    cache.set(raw, normalized);
  }
  return normalized;
}

function run() {
  const started = performance.now();
  const normalizedCache = new Map();
  const counts = new Map();
  let words = 0;
  for (const text of texts) {
    for (const raw of text.split(" ")) {
      words += 1;
      const normalized = normalizeWithCache(raw, normalizedCache);
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
  }
  const ms = performance.now() - started;
  return { ms, words, unique: normalizedCache.size, counts };
}

const heapBefore = process.memoryUsage().heapUsed;
const results = [];
for (let i = 0; i < RUNS; i += 1) {
  const result = run();
  results.push(result);
  console.log(
    `run ${i + 1}: ${result.ms.toFixed(0)} ms, words=${result.words}, unique=${result.unique}`,
  );
}
const heapAfter = process.memoryUsage().heapUsed;
const sorted = results.map((result) => result.ms).sort((a, b) => a - b);
const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
console.log(`median: ${median.toFixed(0)} ms`);
console.log(
  `heap delta: ${((heapAfter - heapBefore) / 1024 / 1024).toFixed(1)} MB`,
);
