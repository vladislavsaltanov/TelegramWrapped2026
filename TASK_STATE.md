# Task
Goal: Fix all 14 reported UI, scratch card, pacing, finale card, New Year wishes, background transition, and 4:5 PNG export issues on `feature/wrapped-ui-redesign`.
Status: IN_PROGRESS (step 1/7)
Affected files and callers:
- `web/src/styles/fx.css` (`.fx-beat`, `.foil-card`, stale `.wake-slider` removal, dual-layer thermal crossfade)
- `web/src/styles/deck.css` (exclude `.fx-beat` from `deck-beat-rise`, word-only wrapping, `.deck-audio-dock` gaps + pause button, compact single-screen layouts, `.finale-card`, `.scratch-*` high-contrast stage, reduced motion)
- `web/src/styles.css` (word-only wrapping on `.records-*`, `.deck-slide`)
- `web/src/ui/fx/HoloCard.tsx` (rename CSS card to `.foil-card`, fix `HoloCollectible` shadow depth / export clean DOM collectible option)
- `web/src/ui/reactbits/HoloCard/HoloCard.css` (prevent `.holo-card__shadow` z=0 diagonal plane intersection via `translateZ(-60px)` / isolation)
- `web/src/ui/deck/ScratchReveal.tsx` (flat non-tilting scratch stage, dark high-contrast reveal under bright foil cover, subpixel-safe ResizeObserver, 0.35 threshold, mouse drag fallback)
- `web/src/ui/fx/GrainGradient.tsx` + `web/src/ui/knowns/GrainGradient.tsx` (smooth RGB uniform interpolation + dual-layer thermal crossfade on palette/layout change)
- `web/src/ui/texts.ts` (humanized New Year wishes, finale card labels)
- `web/src/ui/deck/SlideDom.tsx` (split tall beats so every beat fits 1 screen, redesign Finale card with nickname/achievements/fun stats, add `finale-wishes` beat, keep `slideActCount` synced)
- `web/src/ui/navigation/machine.ts` (bump `MAX_SUB_SLIDES` to 12, add optional `subSlideDurationsMs` per segment for density-weighted pacing, keep backwards-compatible defaults)
- `web/src/ui/navigation/useDeckNavigation.ts` (pass `subSlideDurationsMs` through)
- `web/src/ui/deck/DeckPlayer.tsx` (weighted per-beat durations, pause button left of mute button, do not auto-open TOC when `finished`, move records actions cleanly inside finale, pass active palette/state)
- `web/src/render/renderSlide.ts` (`CANONICAL_HEIGHT = 1350` 4:5 vertical, subtle reserved bottom signature, word-only wrapping preferring shrink before char split)
- `web/src/render/exportPng.ts` (exact 4:5 1080×1350 PNG capture with live WebGL backdrop + palette thermal waves + 540×675 portrait DOM clone inside `.deck-shell` + solid text-clip fallback + reserved bottom signature)
- Tests: `web/test/render.test.ts`, `web/test/deck.flatten.test.ts`, `web/test/navigation.test.ts`, `e2e/upload.spec.ts`, `scripts/check-csp.mjs` (4:5 assertions, weighted pacing, wishes beat, no auto-TOC on finish)
Verified APIs (source or doc checked):
- `web/src/ui/knowns/GrainGradient.tsx` uses `preserveDrawingBuffer: true` (line 480), so `ctx.drawImage(grainCanvas, ...)` captures live pixels safely.
- `Caddyfile` CSP: `default-src 'self'; img-src 'self' blob: data:;` (no `style-src 'unsafe-inline'` in main document; isolated `data:image/svg+xml` SVG inside `<img>` works with inline styles).
- No contract/schema changes, no new dependencies.
Open assumptions:
- Keep `navReducer` setting `finished: true, mode: "explore"` on final tick so existing `navigation.test.ts` assertions remain valid; `DeckPlayer` keeps TOC closed automatically when `nav.state.finished` is true (user can still toggle via Escape if desired? Actually check `resolveKey("Escape", "explore")`).
Plan:
- [ ] Step 1: Fix CSS blur (`.fx-beat` override), word-only wrapping, stale `.wake-slider` double nesting, `.deck-audio-dock` button spacing, and `.foil-card` / `HoloCard.css` shadow depth.
- [ ] Step 2: Fix `ScratchReveal` (flat high-contrast scratch stage, subpixel-safe paint, snappy reveal) and build crisp large `.finale-card` (nickname, top achievements, fun stats, no mosaic/confetti).
- [ ] Step 3: Split overloaded beats in `SlideDom.tsx` + `slideActCount()` + compact CSS so every single beat fits 1 screen; add humanized New Year wishes beat (`finale-wishes`) in `texts.ts` and `SlideDom.tsx`.
- [ ] Step 4: Add density-weighted per-beat durations in `machine.ts` / `useDeckNavigation.ts` / `DeckPlayer.tsx`, pause button left of mute button, prevent auto-opening TOC on finish, move records actions inside finale.
- [ ] Step 5: Add smooth animated background crossfade across slide switches in `GrainGradient.tsx` + `knowns/GrainGradient.tsx` + `fx.css`.
- [ ] Step 6: Rebuild 4:5 (1080×1350) PNG export in `exportPng.ts` and `renderSlide.ts` matching live colors, palette, spacing, fonts, and reserved small bottom `Telegram Wrapped 2026` signature.
- [ ] Step 7: Update tests, run typecheck/biome/targeted vitest/build/Playwright verification including visual screenshot checks of every slide & exported PNG, fix any overflow or mismatch, commit cleanly.
Later (out of scope, do not do now):
- Real device iOS Safari / Android Chrome / VPS smoke testing.
Log:
- Recon complete; all 14 root causes verified directly in source.
