import { describe, expect, it } from "vitest";
import {
  DEFAULT_MUSIC_CHUNK_SECONDS,
  DEFAULT_MUSIC_DURATION_SECONDS,
  DEFAULT_MUSIC_SAMPLE_RATE,
  DEFAULT_MUSIC_SEGMENTS,
  describeDefaultMusic,
  generateDefaultMusicChunkWav,
  hashSeed,
  layersForSegment,
} from "../src/soundtrack/synth.ts";

function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function peakOf(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let peak = 0;
  for (let offset = 44; offset + 1 < bytes.length; offset += 2) {
    const value = Math.abs(view.getInt16(offset, true));
    if (value > peak) peak = value;
  }
  return peak;
}

function differingSamples(a: Uint8Array, b: Uint8Array): number {
  let differences = 0;
  for (let index = 44; index < a.length; index += 401) {
    if (a[index] !== b[index]) differences += 1;
  }
  return differences;
}

describe("seeded default music synth", () => {
  it("derives stable params from a seed and varies them across seeds", () => {
    const a = describeDefaultMusic(1);
    expect(describeDefaultMusic(1)).toEqual(a);
    const variants = new Set(
      [1, 2, 3, 42, 777, hashSeed("chat:123|2026")].map((seed) => {
        const p = describeDefaultMusic(seed);
        return JSON.stringify([
          p.rootShift,
          p.barSeconds,
          p.pluckPattern,
          p.secondPattern,
        ]);
      }),
    );
    expect(variants.size).toBeGreaterThan(1);
    for (const seed of [0, 1, 42, 1234, 99999]) {
      const params = describeDefaultMusic(seed);
      expect(params.bars * params.barSeconds).toBe(
        DEFAULT_MUSIC_DURATION_SECONDS,
      );
    }
  });

  it("adds layers as the show progresses", () => {
    expect(layersForSegment(0)).toEqual({ pluck: false, secondSynth: false });
    expect(layersForSegment(1)).toEqual({ pluck: true, secondSynth: false });
    expect(layersForSegment(2)).toEqual({ pluck: true, secondSynth: true });
    expect(layersForSegment(DEFAULT_MUSIC_SEGMENTS - 1)).toEqual({
      pluck: true,
      secondSynth: true,
    });
  });

  it("renders deterministic 30 s chunks that differ by seed and segment", () => {
    const expectedLength = 44 + DEFAULT_MUSIC_SAMPLE_RATE * 30 * 2;
    expect(DEFAULT_MUSIC_CHUNK_SECONDS).toBe(30);
    expect(DEFAULT_MUSIC_SEGMENTS).toBe(10);

    const first = generateDefaultMusicChunkWav(7, 0);
    const again = generateDefaultMusicChunkWav(7, 0);
    expect(first.length).toBe(expectedLength);
    expect(readU32(first, 24)).toBe(DEFAULT_MUSIC_SAMPLE_RATE);
    expect(readU16(first, 22)).toBe(1);
    expect(readU16(first, 34)).toBe(16);
    expect(readU32(first, 40)).toBe(first.length - 44);
    expect(first).toEqual(again);

    const otherSeed = generateDefaultMusicChunkWav(8, 0);
    expect(otherSeed.length).toBe(first.length);
    expect(differingSamples(first, otherSeed)).toBeGreaterThan(100);

    const later = generateDefaultMusicChunkWav(7, 2);
    expect(later.length).toBe(first.length);
    expect(differingSamples(first, later)).toBeGreaterThan(100);

    for (const chunk of [first, later]) {
      const peak = peakOf(chunk);
      expect(peak).toBeGreaterThan(15_000);
      expect(peak).toBeLessThanOrEqual(32_767);
    }
  });

  it("keeps seed hashing stable", () => {
    expect(hashSeed("chat:123|2026")).toBe(hashSeed("chat:123|2026"));
    expect(hashSeed("chat:123|2026")).not.toBe(hashSeed("chat:124|2026"));
  });
});
