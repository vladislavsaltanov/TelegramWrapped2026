/** Generates one 30 s default-music segment off the main thread. */
export function generateSeededDefaultMusicChunkUrl(
  seed: number,
  segment: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof Worker === "undefined") {
      reject(new Error("WORKER_UNAVAILABLE"));
      return;
    }
    const worker = new Worker(
      new URL("./defaultMusicWorker.ts", import.meta.url),
      { type: "module" },
    );
    let settled = false;
    const finish = (url: string | null): void => {
      if (settled) return;
      settled = true;
      worker.terminate();
      if (url === null) reject(new Error("DEFAULT_MUSIC_GENERATION_FAILED"));
      else resolve(url);
    };
    worker.onmessage = (event: MessageEvent<{ buffer: ArrayBuffer }>) => {
      const buffer = event.data?.buffer;
      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength <= 44) {
        finish(null);
        return;
      }
      finish(URL.createObjectURL(new Blob([buffer], { type: "audio/wav" })));
    };
    worker.onerror = () => finish(null);
    worker.postMessage({ seed, segment });
  });
}
