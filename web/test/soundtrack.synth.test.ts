import { describe, expect, it } from "vitest";
import {
  DEFAULT_MUSIC_DURATION_SECONDS,
  DEFAULT_MUSIC_SAMPLE_RATE,
  describeDefaultMusic,
  generateDefaultMusicWav,
  hashSeed,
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
          p.secondEntrySec,
          p.pluckPattern,
          p.secondPattern,
        ]);
      }),
    );
    expect(variants.size).toBeGreaterThan(1);
    for (const seed of [0, 1, 42, 1234, 99999]) {
      const params = describeDefaultMusic(seed);
      expect(params.secondEntrySec).toBeGreaterThanOrEqual(30);
      expect(params.secondEntrySec).toBeLessThanOrEqual(50);
      expect(params.bars * params.barSeconds).toBe(
        DEFAULT_MUSIC_DURATION_SECONDS,
      );
    }
  });

  it("renders a deterministic 300 s PCM WAV that differs by seed", () => {
    const a = generateDefaultMusicWav(7);
    const b = generateDefaultMusicWav(7);
    expect(a.length).toBe(44 + DEFAULT_MUSIC_SAMPLE_RATE * 300 * 2);
    expect(readU32(a, 24)).toBe(DEFAULT_MUSIC_SAMPLE_RATE);
    expect(readU16(a, 22)).toBe(1);
    expect(readU16(a, 34)).toBe(16);
    expect(readU32(a, 40)).toBe(a.length - 44);
    expect(a).toEqual(b);

    const other = generateDefaultMusicWav(8);
    expect(other.length).toBe(a.length);
    let differences = 0;
    for (let index = 44; index < a.length; index += 401) {
      if (a[index] !== other[index]) differences += 1;
    }
    expect(differences).toBeGreaterThan(100);

    let peak = 0;
    let first = 0;
    let last = 0;
    const sampleCount = (a.length - 44) / 2;
    const view = new DataView(a.buffer, a.byteOffset, a.byteLength);
    for (let index = 0; index < sampleCount; index += 1) {
      const value = view.getInt16(44 + index * 2, true);
      if (index === 0) first = value;
      if (index === sampleCount - 1) last = value;
      peak = Math.max(peak, Math.abs(value));
    }
    expect(peak).toBeGreaterThan(15_000);
    expect(peak).toBeLessThanOrEqual(32_767);
    expect(Math.abs(first - last)).toBeLessThan(5_000);
  });
});
