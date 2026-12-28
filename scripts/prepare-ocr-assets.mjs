/**
 * Prepares self-hosted client-only OCR assets (never committed to git):
 * - copies tesseract.js worker + LSTM WASM cores from node_modules into web/public/tesseract
 * - downloads official tessdata_fast rus/eng at a pinned commit into web/public/tessdata
 *   as deterministic .traineddata.gz, verifying SHA-256 of the uncompressed data
 *   both on download and when reusing an already-present local .gz file.
 *
 * Usage: node scripts/prepare-ocr-assets.mjs
 */

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_DIR = path.join(ROOT, "web");
const TESS_OUT = path.join(WEB_DIR, "public", "tesseract");
const LANG_OUT = path.join(WEB_DIR, "public", "tessdata");
const MANIFEST_PATH = path.join(ROOT, "scripts", "ocr-assets-manifest.json");

const CORE_STEMS = [
  "tesseract-core-lstm",
  "tesseract-core-simd-lstm",
  "tesseract-core-relaxedsimd-lstm",
];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

function resolvePackageDirs() {
  const webRequire = createRequire(path.join(WEB_DIR, "package.json"));
  const tessPkgJson = webRequire.resolve("tesseract.js/package.json");
  const tessDir = path.dirname(tessPkgJson);
  const coreRequire = createRequire(pathToFileURL(tessPkgJson));
  const coreDir = path.dirname(coreRequire.resolve("tesseract.js-core"));
  return { tessDir, coreDir };
}

async function prepareTesseractRuntime() {
  const { tessDir, coreDir } = resolvePackageDirs();
  await mkdir(TESS_OUT, { recursive: true });
  const copies = [
    [path.join(tessDir, "dist", "worker.min.js"), "worker.min.js"],
    [path.join(tessDir, "LICENSE.md"), "LICENSE-tesseract-js.txt"],
    [path.join(coreDir, "LICENSE"), "LICENSE-tesseract-core.txt"],
  ];
  for (const stem of CORE_STEMS) {
    copies.push(
      [path.join(coreDir, `${stem}.wasm.js`), `${stem}.wasm.js`],
      [path.join(coreDir, `${stem}.wasm`), `${stem}.wasm`],
    );
  }
  for (const [src, name] of copies) {
    if (!(await exists(src))) {
      throw new Error(`OCR package asset missing (run pnpm install): ${src}`);
    }
    await copyFile(src, path.join(TESS_OUT, name));
  }
  console.log(`tesseract runtime copied -> ${path.relative(ROOT, TESS_OUT)}`);
}

async function prepareLanguageData() {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
  await mkdir(LANG_OUT, { recursive: true });
  // Copy Apache-2.0 license text alongside traineddata.
  await copyFile(
    path.join(TESS_OUT, "LICENSE-tesseract-core.txt"),
    path.join(LANG_OUT, "LICENSE.txt"),
  ).catch(async () => {
    await prepareTesseractRuntime();
    await copyFile(
      path.join(TESS_OUT, "LICENSE-tesseract-core.txt"),
      path.join(LANG_OUT, "LICENSE.txt"),
    );
  });

  const rawBase = manifest.upstream.replace(
    "https://github.com/",
    "https://raw.githubusercontent.com/",
  );
  for (const [fileName, meta] of Object.entries(manifest.files)) {
    if (
      path.basename(fileName) !== fileName ||
      !/^[a-z]{2,3}\.traineddata\.gz$/.test(fileName)
    ) {
      throw new Error(`Unsafe manifest file name rejected: ${fileName}`);
    }
    const target = path.join(LANG_OUT, fileName);
    if (await exists(target)) {
      const existing = await readFile(target);
      try {
        const unzipped = gunzipSync(existing);
        if (sha256(unzipped) === meta.rawSha256) {
          console.log(`tessdata ok (cached, SHA-256 verified): ${fileName}`);
          continue;
        }
      } catch {
        // Corrupt cache -> re-download below.
      }
      console.warn(`tessdata cache mismatch, re-downloading: ${fileName}`);
    }
    if (!fileName.endsWith(".traineddata.gz")) {
      throw new Error(`Unexpected manifest file name: ${fileName}`);
    }
    const rawName = fileName.slice(0, -".gz".length);
    const url = `${rawBase}/${manifest.commit}/${rawName}`;
    console.log(`downloading ${url}`);
    const resp = await fetch(url, { redirect: "follow" });
    if (!resp.ok) {
      throw new Error(`Failed to download ${url}: HTTP ${resp.status}`);
    }
    const raw = Buffer.from(await resp.arrayBuffer());
    const digest = sha256(raw);
    if (digest !== meta.rawSha256) {
      throw new Error(
        `SHA-256 mismatch for ${rawName}: expected ${meta.rawSha256}, got ${digest} (aborting, nothing written)`,
      );
    }
    const gz = gzipSync(raw, { level: 9 });
    await writeFile(target, gz);
    console.log(`tessdata written (verified SHA-256): ${fileName}`);
  }
}

await prepareTesseractRuntime();
await prepareLanguageData();
