# Third-party notices

## Fonts

- Onest — SIL Open Font License 1.1 (`web/public/fonts/OFL-Onest.txt`)
- Unbounded — SIL Open Font License 1.1 (Studio Koto / NaN, self-hosted Cyrillic + Latin variable woff2)
- Sofia Sans Extra Condensed — SIL Open Font License 1.1 (Lettersoup, self-hosted Cyrillic + Latin variable woff2)

## Default music

The procedural fallback loop is original CC0/MIT work; see
`web/public/audio/NOTICE.md`.

## OCR (self-hosted, loaded on demand)

- `tesseract.js` — Apache License 2.0 (npm dependency, client worker/UI; `postinstall` script disabled via `allowBuilds` in `pnpm-workspace.yaml`)
- `tesseract.js-core` — Apache License 2.0 (WebAssembly core copied from `node_modules` by `scripts/prepare-ocr-assets.mjs`)
- `tessdata_fast` (`rus`, `eng` language data) — Apache License 2.0 (https://github.com/tesseract-ocr/tessdata_fast, pinned commit and SHA-256 in `scripts/ocr-assets-manifest.json`)

License texts are also served next to self-hosted assets in `/tesseract/` and `/tessdata/`.
