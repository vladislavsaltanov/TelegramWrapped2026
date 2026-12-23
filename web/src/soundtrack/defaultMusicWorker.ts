import { generateDefaultMusicWav } from "./synth.ts";

interface WorkerScope {
  onmessage: ((event: MessageEvent<{ seed: number }>) => void) | null;
  postMessage(message: { buffer: ArrayBuffer }, transfer: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  try {
    const wav = generateDefaultMusicWav(event.data.seed);
    const buffer = wav.buffer.slice(
      wav.byteOffset,
      wav.byteOffset + wav.byteLength,
    ) as ArrayBuffer;
    scope.postMessage({ buffer }, [buffer]);
  } catch {
    scope.postMessage({ buffer: new ArrayBuffer(0) }, []);
  }
};
