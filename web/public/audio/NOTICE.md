# Default music provenance

- File: `default-loop.wav` (static seed 0 reference; runtime default is generated
  per chat with a seed).
- Composition: original procedural ambient loop written for Telegram Wrapped 2026
  (no samples, melodies, or recordings from third parties).
- Synth: `web/src/soundtrack/synth.ts` — 300 s seamless loop, 16 kHz mono 16-bit
  PCM WAV; seeded chords/tempo/pluck pattern, plus a second bell-like synth layer
  that enters after 30–50 s depending on the seed.
- Runtime: the browser generates the 300 s WAV for the chat seed in a Web Worker
  (`web/src/soundtrack/defaultMusicWorker.ts`); `default-loop.wav` is the seed 0
  reference/fallback.
- Generator: `scripts/generate-default-music.mjs` (Node.js built-ins only,
  deterministic; optional args: `[outPath] [seed]`).
- Author: Telegram Wrapped 2026 project contributors, 2026.
- License: CC0 1.0 Universal (public domain dedication); alternatively MIT at
  your option.
- Format: 300 s seamless loop, 16 kHz mono 16-bit PCM WAV (9,600,044 bytes for
  seed 0).
