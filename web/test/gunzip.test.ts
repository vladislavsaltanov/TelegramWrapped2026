import { describe, expect, it } from "vitest";
import {
  DecompressedTooLargeError,
  gunzipBounded,
  MAX_DECOMPRESSED_BYTES,
} from "../src/share/gunzip.ts";

async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data);
  const stream = new Blob([copy.buffer])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe("gunzipBounded", () => {
  it("round-trips a small payload", async () => {
    const input = new TextEncoder().encode("привет");
    const output = await gunzipBounded(await gzip(input));
    expect(new TextDecoder().decode(output)).toBe("привет");
  });

  it("aborts a gzip bomb after 1 MB of decompressed output", async () => {
    expect(MAX_DECOMPRESSED_BYTES).toBe(1024 * 1024);
    const bomb = new Uint8Array(8 * 1024 * 1024);
    const compressed = await gzip(bomb);
    expect(compressed.byteLength).toBeLessThan(64 * 1024);
    await expect(gunzipBounded(compressed)).rejects.toBeInstanceOf(
      DecompressedTooLargeError,
    );
  });
});
