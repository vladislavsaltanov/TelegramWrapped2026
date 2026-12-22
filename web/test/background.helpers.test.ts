import { describe, expect, it } from "vitest";
import {
  analyzeActivity,
  type BackgroundSource,
  capDpr,
  compositeOver,
  computeScrimOpacity,
  contrastRatio,
  createBackgroundDesign,
  createDegradationState,
  createPalette,
  deriveWaveParams,
  drawCssGradientFallback,
  FRAGMENT_SHADERS,
  fnv1a32,
  hexToRgb,
  MAX_DPR,
  mulberry32,
  PALETTE_VERSION,
  type Palette,
  PROBE_FRAMES,
  paletteToCssGradient,
  QUALITY_LADDER,
  qualityOf,
  type Rgb,
  reduceDegradation,
  relativeLuminance,
  SHADER_IDS,
  SHADER_VERSION,
  seedHashFor,
  seedHex,
  seedInputFor,
  selectShader,
  UNIFORM_NAMES,
  VERTEX_SHADER,
} from "../src/background/index.ts";

const BASE_SOURCE: BackgroundSource = {
  chatId: "chat-1",
  userId: "user-1",
  year: 2026,
  period: "2026-01-01..2026-12-31",
  slideKind: "prologue",
  hourHist: [
    1, 2, 3, 4, 5, 6, 10, 20, 30, 25, 15, 10, 12, 14, 18, 22, 26, 30, 35, 40,
    32, 24, 16, 8,
  ],
};

const WHITE: Rgb = { r: 255, g: 255, b: 255 };

function expectPaletteTextSafe(palette: Palette): void {
  for (const stop of [
    palette.deep,
    palette.mid,
    palette.accent,
    palette.glow,
  ]) {
    const composited = compositeOver(palette.scrim, stop, palette.scrimOpacity);
    expect(contrastRatio(WHITE, composited)).toBeGreaterThanOrEqual(4.5);
  }
}

describe("hash and seed", () => {
  it("FNV-1a matches known vectors and is stable", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(fnv1a32("a")).toBe(0xe40c292c);
    expect(fnv1a32(BASE_SOURCE.chatId ?? "")).toBe(
      fnv1a32(BASE_SOURCE.chatId ?? ""),
    );
    expect(fnv1a32("alpha")).not.toBe(fnv1a32("beta"));
    expect(Number.isInteger(fnv1a32("x"))).toBe(true);
    expect(fnv1a32("x")).toBeGreaterThanOrEqual(0);
    expect(fnv1a32("x")).toBeLessThan(2 ** 32);
  });

  it("mulberry32 is deterministic and returns [0, 1)", () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    const c = mulberry32(54321);
    const sequenceA = [a(), a(), a(), a()];
    const sequenceB = [b(), b(), b(), b()];
    expect(sequenceA).toEqual(sequenceB);
    for (const value of sequenceA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(c()).not.toBe(sequenceA[0]);
  });

  it("seed input follows chatId|userId|period|slideKind and defaults to year", () => {
    expect(seedInputFor(BASE_SOURCE)).toBe(
      "chat-1|user-1|2026-01-01..2026-12-31|prologue",
    );
    expect(
      seedInputFor({
        chatId: "c",
        userId: "u",
        year: 2026,
        slideKind: "finale",
      }),
    ).toBe("c|u|2026|finale");
    expect(seedHashFor(BASE_SOURCE)).toBe(fnv1a32(seedInputFor(BASE_SOURCE)));
    expect(seedHex(0x0a0b0c0d)).toBe("0x0a0b0c0d");
  });

  it("seed changes with chatId, year and slideKind", () => {
    const base = seedHashFor(BASE_SOURCE);
    expect(seedHashFor({ ...BASE_SOURCE, chatId: "chat-2" })).not.toBe(base);
    expect(seedHashFor({ ...BASE_SOURCE, year: 2025, period: null })).not.toBe(
      base,
    );
    expect(seedHashFor({ ...BASE_SOURCE, slideKind: "finale" })).not.toBe(base);
  });
});

describe("activity and wave params", () => {
  it("extracts peak hour, night share and entropy from hourHist", () => {
    const nightOnly = new Array<number>(24).fill(0);
    nightOnly[3] = 10;
    const nightStats = analyzeActivity(nightOnly, 1);
    expect(nightStats.peakHour).toBe(3);
    expect(nightStats.nightShare).toBe(1);
    expect(nightStats.energy).toBe(0);
    expect(nightStats.total).toBe(10);

    const uniform = new Array<number>(24).fill(1);
    const uniformStats = analyzeActivity(uniform, 1);
    expect(uniformStats.peakHour).toBe(0);
    expect(uniformStats.nightShare).toBeCloseTo(0.25, 6);
    expect(uniformStats.dayShare).toBeCloseTo(0.5, 6);
    expect(uniformStats.eveningShare).toBeCloseTo(0.25, 6);
    expect(uniformStats.energy).toBeCloseTo(1, 6);
  });

  it("falls back deterministically when hourHist is missing or empty", () => {
    const first = analyzeActivity(null, 77);
    const second = analyzeActivity(null, 77);
    expect(first).toEqual(second);
    expect(first.energy).toBeGreaterThanOrEqual(0);
    expect(first.energy).toBeLessThanOrEqual(1);
    expect(first.peakHour).toBeGreaterThanOrEqual(0);
    expect(first.peakHour).toBeLessThanOrEqual(23);

    const zeros = new Array<number>(24).fill(0);
    expect(analyzeActivity(zeros, 77)).toEqual(first);
    expect(analyzeActivity([1, 2, 3], 77)).toEqual(first);
  });

  it("derives wave params from activity", () => {
    const evening = deriveWaveParams({
      total: 100,
      peakHour: 21,
      nightShare: 0.1,
      dayShare: 0.5,
      eveningShare: 0.4,
      entropy: 0.8,
      energy: 0.8,
    });
    expect(evening.offsetX).toBeGreaterThan(0);
    expect(evening.warmth).toBeCloseTo(1, 5);
    expect(evening.warp).toBeCloseTo(0.6 + 0.8 * 0.8, 6);
    expect(evening.amplitude).toBeCloseTo(0.5 + 0.4 * 0.8, 6);

    const morning = deriveWaveParams({
      total: 100,
      peakHour: 9,
      nightShare: 0,
      dayShare: 0.8,
      eveningShare: 0.2,
      entropy: 0.2,
      energy: 0.2,
    });
    expect(morning.offsetX).toBeLessThan(0);
    expect(morning.warmth).toBeCloseTo(-1, 5);
    expect(evening.warp).toBeGreaterThan(morning.warp);
  });
});

describe("palette and text-safe scrim", () => {
  it("computes WCAG contrast and minimal scrim opacity", () => {
    const black: Rgb = { r: 0, g: 0, b: 0 };
    expect(contrastRatio(WHITE, black)).toBeCloseTo(21, 5);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 5);
    expect(relativeLuminance(black)).toBe(0);
    const gray = compositeOver(black, WHITE, 0.5);
    expect(gray.r).toBeCloseTo(127.5, 5);
    expect(computeScrimOpacity([black], black)).toBe(0);
    expect(hexToRgb("#ffffff")).toEqual(WHITE);
    expect(hexToRgb("bad")).toEqual(black);
  });

  it("builds a deterministic palette with a WCAG AA white-text scrim", () => {
    const mood = { nightShare: 0.2, energy: 0.6, warmth: 0.4 };
    const palette = createPalette(123456, mood);
    const same = createPalette(123456, mood);
    expect(palette).toEqual(same);
    expect(palette.id).toBe(`${palette.themeId}@${PALETTE_VERSION}`);
    expect(palette.id).toMatch(/^[a-z]+@\d+$/);
    for (const rgb of [
      palette.deep,
      palette.mid,
      palette.accent,
      palette.glow,
    ]) {
      expect(rgb.r).toBeGreaterThanOrEqual(0);
      expect(rgb.r).toBeLessThanOrEqual(255);
      expect(Number.isInteger(rgb.r)).toBe(true);
      expect(hexToRgb(palette.hex.deep)).toEqual(palette.deep);
    }
    expect(palette.scrim).toEqual(palette.deep);
    expect(palette.scrimOpacity).toBeGreaterThan(0);
    expect(palette.scrimOpacity).toBeLessThanOrEqual(1);
    expectPaletteTextSafe(palette);

    // Minimality: one hundredth less opacity breaks 4.5:1 somewhere.
    const lower = Math.max(0, palette.scrimOpacity - 0.01);
    const failsLower = [
      palette.deep,
      palette.mid,
      palette.accent,
      palette.glow,
    ].some(
      (stop) =>
        contrastRatio(WHITE, compositeOver(palette.scrim, stop, lower)) < 4.5,
    );
    expect(failsLower).toBe(true);
  });

  it("changes palette with seed and darkens base for night-heavy chats", () => {
    const day = createPalette(999, { nightShare: 0, energy: 0.6, warmth: 0 });
    const night = createPalette(999, {
      nightShare: 0.9,
      energy: 0.6,
      warmth: 0,
    });
    const otherSeed = createPalette(1000, {
      nightShare: 0,
      energy: 0.6,
      warmth: 0,
    });
    expect(otherSeed.hex.deep).not.toBe(day.hex.deep);
    expect(relativeLuminance(night.deep)).toBeLessThan(
      relativeLuminance(day.deep),
    );
    expectPaletteTextSafe(night);
  });

  it("produces layered CSS gradient without oklch", () => {
    const palette = createPalette(7, {
      nightShare: 0.1,
      energy: 0.5,
      warmth: 0,
    });
    const css = paletteToCssGradient(palette);
    expect(css).toBe(paletteToCssGradient(palette));
    expect(css).toContain("linear-gradient(");
    expect(css).toContain("radial-gradient(");
    expect(css).toContain("rgba(");
    expect(css).toContain(palette.hex.deep);
    expect(css).toContain(palette.hex.mid);
    expect(css).not.toContain("oklch");
    expect(css).not.toContain("hsl(");
  });

  it("draws the Canvas 2D gradient fallback with the same palette", () => {
    class FakeGradient {
      stops: Array<{ offset: number; color: string }> = [];
      addColorStop(offset: number, color: string): void {
        this.stops.push({ offset, color });
      }
    }
    const gradients: FakeGradient[] = [];
    const fills: Array<{ fill: string; rect: number[] }> = [];
    let fillStyle: string | FakeGradient = "#000";
    const ctx = {
      get fillStyle(): string | FakeGradient {
        return fillStyle;
      },
      set fillStyle(value: string | FakeGradient) {
        fillStyle = value;
      },
      createLinearGradient(): FakeGradient {
        const gradient = new FakeGradient();
        gradients.push(gradient);
        return gradient;
      },
      createRadialGradient(): FakeGradient {
        const gradient = new FakeGradient();
        gradients.push(gradient);
        return gradient;
      },
      fillRect(x: number, y: number, width: number, height: number): void {
        fills.push({
          fill: typeof fillStyle === "string" ? fillStyle : "gradient",
          rect: [x, y, width, height],
        });
      },
    };
    const palette = createPalette(5, {
      nightShare: 0.2,
      energy: 0.5,
      warmth: 0,
    });
    drawCssGradientFallback(
      ctx as unknown as CanvasRenderingContext2D,
      1080,
      1920,
      palette,
    );
    expect(gradients).toHaveLength(3);
    expect(gradients[0]?.stops).toHaveLength(3);
    expect(gradients[1]?.stops).toHaveLength(2);
    expect(gradients[2]?.stops).toHaveLength(2);
    expect(fills).toHaveLength(4);
    expect(fills[0]?.fill).toBe("gradient");
    expect(fills[3]?.fill.startsWith("rgba(")).toBe(true);
    expect(fills[3]?.fill).toContain(String(palette.scrimOpacity));
  });
});

describe("shader variants", () => {
  it("ships four distinct GLSL ES 1.00 fragment formulas", () => {
    expect(SHADER_IDS).toHaveLength(4);
    expect(new Set(SHADER_IDS).size).toBe(4);
    expect(SHADER_VERSION).toBe("1");
    const bodies = new Set<string>();
    for (const id of SHADER_IDS) {
      const source = FRAGMENT_SHADERS[id];
      expect(source).toContain("precision mediump float;");
      expect(source).toContain("gl_FragColor");
      expect(source).toContain("varying vec2 v_uv;");
      expect(source).not.toContain("#version 300");
      expect(source).not.toContain("texture(");
      for (const uniformName of UNIFORM_NAMES) {
        expect(source).toContain(`uniform`);
        expect(source).toContain(uniformName);
      }
      const mainIndex = source.indexOf("void main()");
      expect(mainIndex).toBeGreaterThan(0);
      bodies.add(source.slice(mainIndex));
    }
    expect(bodies.size).toBe(4);
    expect(FRAGMENT_SHADERS.warpFbm).toContain("float fbm(");
    expect(FRAGMENT_SHADERS.radialWaves).toContain("length(p - c1)");
    expect(FRAGMENT_SHADERS.flowField).toContain("for (int i = 0; i < 3; i++)");
    expect(FRAGMENT_SHADERS.softPlasma).toContain("sin(p.x * 2.1");
    expect(VERTEX_SHADER).toContain("attribute vec2 a_position;");
    expect(VERTEX_SHADER).toContain("varying vec2 v_uv;");
  });

  it("selects a deterministic variant from the seed covering all four", () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 8; seed += 1) {
      expect(selectShader(seed)).toBe(selectShader(seed));
      seen.add(selectShader(seed));
    }
    expect(seen.size).toBe(4);
    expect(selectShader(4)).toBe(selectShader(0));
  });
});

describe("background design", () => {
  it("derives seed, variant, palette, wave params and offset deterministically", () => {
    const first = createBackgroundDesign(BASE_SOURCE);
    const second = createBackgroundDesign(BASE_SOURCE);
    expect(first).toEqual(second);
    expect(first.seed).toBe(seedHashFor(BASE_SOURCE));
    expect(first.seedInput).toBe(seedInputFor(BASE_SOURCE));
    expect(first.shaderId).toBe(selectShader(first.seed));
    expect(first.params.peakHour).toBeGreaterThanOrEqual(0);
    expect(first.seedOffset[0]).toBeGreaterThanOrEqual(0);
    expect(first.seedOffset[0]).toBeLessThan(32);
    expect(first.seedOffset[1]).toBeGreaterThanOrEqual(0);
    expect(first.seedOffset[1]).toBeLessThan(32);
    expectPaletteTextSafe(first.palette);

    const other = createBackgroundDesign({
      ...BASE_SOURCE,
      chatId: "another-chat",
    });
    expect(other.seed).not.toBe(first.seed);
  });
});

describe("degradation state machine", () => {
  it("chooses initial mode from WebGL and reduced-motion flags", () => {
    expect(
      createDegradationState({ webgl: false, reducedMotion: false }).mode,
    ).toBe("css");
    expect(
      createDegradationState({ webgl: false, reducedMotion: true }).mode,
    ).toBe("css");
    expect(
      createDegradationState({ webgl: true, reducedMotion: true }).mode,
    ).toBe("static");
    const animated = createDegradationState({
      webgl: true,
      reducedMotion: false,
    });
    expect(animated.mode).toBe("animated");
    expect(animated.probing).toBe(true);
    expect(qualityOf(animated)).toEqual(QUALITY_LADDER[0]);
  });

  it("steps quality down and then freezes a static frame on slow probes", () => {
    let state = createDegradationState({ webgl: true, reducedMotion: false });
    const slow = (count: number) => {
      let changed = false;
      for (let index = 0; index < count; index += 1) {
        const transition = reduceDegradation(state, {
          type: "frame",
          durationMs: 40,
        });
        state = transition.state;
        changed = changed || transition.changed;
      }
      return changed;
    };

    expect(slow(PROBE_FRAMES - 1)).toBe(false);
    expect(qualityOf(state).renderScale).toBe(1);
    expect(slow(1)).toBe(true);
    expect(state.mode).toBe("animated");
    expect(qualityOf(state)).toEqual({ renderScale: 0.75, octaves: 3 });

    expect(slow(PROBE_FRAMES)).toBe(true);
    expect(qualityOf(state)).toEqual({ renderScale: 0.5, octaves: 2 });

    expect(slow(PROBE_FRAMES)).toBe(true);
    expect(state.mode).toBe("static");
    expect(qualityOf(state)).toEqual({ renderScale: 0.5, octaves: 2 });

    const frozen = reduceDegradation(state, { type: "frame", durationMs: 100 });
    expect(frozen.changed).toBe(false);
    expect(frozen.state).toBe(state);
  });

  it("keeps animated mode when the probe is within budget", () => {
    let state = createDegradationState({ webgl: true, reducedMotion: false });
    for (let index = 0; index < PROBE_FRAMES; index += 1) {
      state = reduceDegradation(state, { type: "frame", durationMs: 16 }).state;
    }
    expect(state.mode).toBe("animated");
    expect(state.probing).toBe(false);
    expect(state.qualityIndex).toBe(0);
    const later = reduceDegradation(state, { type: "frame", durationMs: 100 });
    expect(later.changed).toBe(false);
    expect(later.state.mode).toBe("animated");
  });

  it("drops to css on context loss or compile failure", () => {
    const animated = createDegradationState({
      webgl: true,
      reducedMotion: false,
    });
    const lost = reduceDegradation(animated, { type: "context-lost" });
    expect(lost.state.mode).toBe("css");
    expect(lost.modeChanged).toBe(true);
    const compileFailed = reduceDegradation(animated, {
      type: "compile-failed",
    });
    expect(compileFailed.state.mode).toBe("css");
    const again = reduceDegradation(lost.state, { type: "context-lost" });
    expect(again.changed).toBe(false);
    const staticState = createDegradationState({
      webgl: true,
      reducedMotion: true,
    });
    expect(
      reduceDegradation(staticState, { type: "context-lost" }).state.mode,
    ).toBe("css");
  });

  it("caps DPR at 1.5", () => {
    expect(MAX_DPR).toBe(1.5);
    expect(capDpr(undefined)).toBe(1);
    expect(capDpr(3)).toBe(1.5);
    expect(capDpr(2)).toBe(1.5);
    expect(capDpr(1.25)).toBe(1.25);
    expect(capDpr(0.5)).toBe(0.5);
    expect(capDpr(Number.NaN)).toBe(1);
    expect(capDpr(-2)).toBe(1);
    expect(capDpr(0)).toBe(1);
  });
});
