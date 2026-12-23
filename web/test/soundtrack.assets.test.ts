// @ts-expect-error web tsconfig intentionally has no Node types
import { execFileSync } from "node:child_process";
// @ts-expect-error web tsconfig intentionally has no Node types
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
// @ts-expect-error web tsconfig intentionally has no Node types
import { tmpdir } from "node:os";
// @ts-expect-error web tsconfig intentionally has no Node types
import { join, resolve } from "node:path";
// @ts-expect-error web tsconfig intentionally has no Node types
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const assetPath = fileURLToPath(
  new URL("../public/audio/default-loop.wav", import.meta.url),
);
const noticePath = fileURLToPath(
  new URL("../public/audio/NOTICE.md", import.meta.url),
);
const scriptPath = fileURLToPath(
  new URL("../../scripts/generate-default-music.mjs", import.meta.url),
);
const nodeProcess = (globalThis as unknown as { process: { execPath: string } })
  .process;

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let text = "";
  for (let index = start; index < end; index++) {
    text += String.fromCharCode(bytes[index] ?? 0);
  }
  return text;
}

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

function readI16(bytes: Uint8Array, offset: number): number {
  const value = readU16(bytes, offset);
  return value >= 0x8000 ? value - 0x10000 : value;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

describe("default music asset", () => {
  it("exists, is a small non-silent PCM WAV and loops smoothly", () => {
    const bytes: Uint8Array = readFileSync(assetPath);
    expect(bytes.length).toBeGreaterThan(9_000_000);
    expect(bytes.length).toBeLessThanOrEqual(10_000_000);
    expect(ascii(bytes, 0, 4)).toBe("RIFF");
    expect(ascii(bytes, 8, 12)).toBe("WAVE");
    expect(ascii(bytes, 12, 16)).toBe("fmt ");
    expect(readU16(bytes, 20)).toBe(1); // PCM
    expect(readU16(bytes, 22)).toBe(1); // mono
    expect(readU32(bytes, 24)).toBe(16_000); // sample rate
    expect(readU16(bytes, 34)).toBe(16); // bits per sample
    const dataBytes = readU32(bytes, 40);
    expect(44 + dataBytes).toBe(bytes.length);
    const sampleCount = dataBytes / 2;
    expect(sampleCount).toBe(16_000 * 300);

    let peak = 0;
    let sumSquares = 0;
    let first = 0;
    let last = 0;
    for (let index = 0; index < sampleCount; index++) {
      const value = readI16(bytes, 44 + index * 2);
      if (index === 0) first = value;
      if (index === sampleCount - 1) last = value;
      const magnitude = Math.abs(value);
      if (magnitude > peak) peak = magnitude;
      sumSquares += value * value;
    }
    const rms = Math.sqrt(sumSquares / sampleCount);
    expect(peak).toBeGreaterThan(15_000);
    expect(peak).toBeLessThanOrEqual(32_767);
    expect(rms).toBeGreaterThan(2_000);
    // Adjacent samples across the loop seam stay within the waveform slope.
    const seam = Math.abs(first - last);
    expect(seam).toBeLessThan(5_000);
  });

  it("documents provenance and license", () => {
    const notice = readFileSync(noticePath, "utf8") as string;
    expect(notice).toContain("CC0");
    expect(notice).toContain("generate-default-music.mjs");
    expect(notice).toContain("300 s");
  });

  it("is regenerated deterministically by the Node built-ins script", () => {
    const dir = mkdtempSync(join(tmpdir(), "tgwrapped-music-"));
    try {
      const outA = resolve(dir, "a.wav");
      const outB = resolve(dir, "b.wav");
      execFileSync(nodeProcess.execPath, [scriptPath, outA], {
        stdio: "ignore",
      });
      execFileSync(nodeProcess.execPath, [scriptPath, outB], {
        stdio: "ignore",
      });
      const committed: Uint8Array = readFileSync(assetPath);
      const first: Uint8Array = readFileSync(outA);
      const second: Uint8Array = readFileSync(outB);
      expect(sameBytes(first, second)).toBe(true);
      expect(sameBytes(first, committed)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
