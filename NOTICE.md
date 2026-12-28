# Third-party notices

## Fonts

- Onest — SIL Open Font License 1.1 (`web/public/fonts/OFL-Onest.txt`)
- Rubik — SIL Open Font License 1.1 (`web/public/fonts/OFL-Rubik.txt`, self-hosted variable Cyrillic + Latin subsets)
- Oswald — SIL Open Font License 1.1 (`web/public/fonts/OFL-Oswald.txt`, self-hosted variable Cyrillic + Latin subsets)

## Default music

The procedural fallback loop is original CC0/MIT work; see
`web/public/audio/NOTICE.md`.

## OCR (self-hosted, loaded on demand)

- `tesseract.js` — Apache License 2.0 (npm dependency, client worker/UI; `postinstall` script disabled via `allowBuilds` in `pnpm-workspace.yaml`)
- `tesseract.js-core` — Apache License 2.0 (WebAssembly core copied from `node_modules` by `scripts/prepare-ocr-assets.mjs`)
- `tessdata_fast` (`rus`, `eng` language data) — Apache License 2.0 (https://github.com/tesseract-ocr/tessdata_fast, pinned commit and SHA-256 in `scripts/ocr-assets-manifest.json`)

License texts are also served next to self-hosted assets in `/tesseract/` and `/tessdata/`.

## Visual effects (adapted source, MIT + Commons Clause / MIT)

Components in `web/src/ui/effects/` are adapted from React Bits (`rb/`, `ShinyText.tsx`, `ThoughtLine.tsx`, `NeonSign.tsx`) and Knowns UI (`knowns/`). They ship as part of this web application only (not sold or redistributed as standalone components or a port).

### React Bits

MIT + Commons Clause License Condition v1.0

Copyright (c) 2026 David Haz

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, and distribute the Software **as part of an application, website, or product**, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

Commons Clause Restriction: You may use this Software, including for any commercial purpose, **so long as you do not sell, sublicense, or redistribute the components themselves-whether alone, in a bundle, or as a ported version.**

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### Knowns UI (`grain-gradient`)

MIT License

Copyright (c) 2026 Knowns Lab

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
