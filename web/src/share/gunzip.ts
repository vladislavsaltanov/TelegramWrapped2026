import { thresholds } from "@tgwrapped/contracts";

export const MAX_DECOMPRESSED_BYTES =
  thresholds.limits.linkMaxDecompressedBytes;

export class DecompressedTooLargeError extends Error {
  constructor() {
    super("DECOMPRESSED_TOO_LARGE");
    this.name = "DecompressedTooLargeError";
  }
}

/** Streaming gzip decompression that aborts once output exceeds `limit` bytes. */
export async function gunzipBounded(
  data: Uint8Array,
  limit = MAX_DECOMPRESSED_BYTES,
): Promise<Uint8Array> {
  const copy = new Uint8Array(data);
  const stream = new Blob([copy.buffer])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new DecompressedTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
