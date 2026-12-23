#!/usr/bin/env node
// Original seeded ambient loop for Telegram Wrapped 2026, composed procedurally
// for this project. License: CC0 1.0 Universal (public domain), or MIT at your
// option. See web/public/audio/NOTICE.md. Node built-ins only.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_MUSIC_DURATION_SECONDS,
  DEFAULT_MUSIC_SAMPLE_RATE,
  DEFAULT_MUSIC_SEED,
  generateDefaultMusicWav,
} from "../web/src/soundtrack/synth.ts";

export { generateDefaultMusicWav };

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const args = process.argv.slice(2);
  const defaultPath = fileURLToPath(
    new URL("../web/public/audio/default-loop.wav", import.meta.url),
  );
  const target = resolve(args[0] ?? defaultPath);
  const rawSeed = args[1];
  const seed =
    rawSeed === undefined ? DEFAULT_MUSIC_SEED : Number(rawSeed) >>> 0;
  const wav = generateDefaultMusicWav(seed);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, wav);
  console.log(
    `Wrote ${target} (${wav.length} bytes, ${DEFAULT_MUSIC_DURATION_SECONDS}s, ${DEFAULT_MUSIC_SAMPLE_RATE} Hz mono 16-bit, seed ${seed})`,
  );
}
