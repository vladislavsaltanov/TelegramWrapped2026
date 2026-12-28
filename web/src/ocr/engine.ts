import type { OcrPageResult } from "./parseTrackTsv.ts";

export interface OcrProgress {
  phase: "loading" | "recognizing";
  fileIndex: number;
  fileCount: number;
  /** 0..1 progress for the current phase/file. */
  progress: number;
}

export const MAX_OCR_FILES = 10;

export interface RecognizeTrackOptions {
  signal?: AbortSignal;
  onProgress?: (progress: OcrProgress) => void;
}

async function readImageDimensions(
  file: File,
): Promise<{ width?: number; height?: number }> {
  try {
    if (typeof createImageBitmap === "function") {
      const bmp = await createImageBitmap(file);
      const dims = { width: bmp.width, height: bmp.height };
      bmp.close();
      return dims;
    }
  } catch {
    // Optional layout hint only; OCR still runs without dimensions.
  }
  return {};
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new DOMException("OCR aborted", "AbortError");
  }
}

/**
 * Client-only OCR for screenshot Files. tesseract.js is loaded lazily via
 * dynamic import so it never enters initial JS. Worker, WASM core and language
 * data are served strictly from our own origin (/tesseract and /tessdata) with
 * cacheMethod "none" (no IndexedDB cache). File blobs are read via FileReader
 * and never fetched from a network URL or uploaded anywhere.
 *
 * Uses SPARSE_TEXT segmentation (measured better than AUTO next to album art)
 * and requests TSV coordinates alongside plain text.
 */
export async function recognizeTrackScreenshots(
  files: readonly File[],
  options: RecognizeTrackOptions = {},
): Promise<OcrPageResult[]> {
  const batch = files.slice(0, MAX_OCR_FILES);
  if (batch.length === 0) return [];
  throwIfAborted(options.signal);

  const mod = await import("tesseract.js");
  const api = (mod as unknown as { default?: typeof mod }).default ?? mod;
  throwIfAborted(options.signal);

  let currentFile = 0;
  let worker: Awaited<ReturnType<typeof api.createWorker>> | null = null;
  let terminated = false;
  const terminateOnce = async () => {
    if (!worker || terminated) return;
    terminated = true;
    await worker.terminate().catch(() => undefined);
  };
  const onAbort = () => {
    void terminateOnce();
  };

  try {
    worker = await api.createWorker(["eng", "rus"], api.OEM.LSTM_ONLY, {
      workerPath: "/tesseract/worker.min.js",
      corePath: "/tesseract",
      langPath: "/tessdata",
      gzip: true,
      cacheMethod: "none",
      workerBlobURL: true,
      legacyCore: false,
      legacyLang: false,
      logger: (message) => {
        if (!options.onProgress || typeof message.progress !== "number") return;
        if (message.status === "recognizing text") {
          options.onProgress({
            phase: "recognizing",
            fileIndex: currentFile,
            fileCount: batch.length,
            progress: Math.max(0, Math.min(1, message.progress)),
          });
        } else {
          options.onProgress({
            phase: "loading",
            fileIndex: currentFile,
            fileCount: batch.length,
            progress: Math.max(0, Math.min(1, message.progress)),
          });
        }
      },
    });

    options.signal?.addEventListener("abort", onAbort, { once: true });
    throwIfAborted(options.signal);
    await worker.setParameters({
      tessedit_pageseg_mode: api.PSM.SPARSE_TEXT,
      preserve_interword_spaces: "0",
      user_defined_dpi: "150",
    });

    const out: OcrPageResult[] = [];
    for (let i = 0; i < batch.length; i += 1) {
      throwIfAborted(options.signal);
      currentFile = i;
      const file = batch[i];
      if (!file) continue;
      const dims = await readImageDimensions(file);
      const result = await worker.recognize(
        file,
        {},
        { text: true, tsv: true },
      );
      out.push({
        text: typeof result.data.text === "string" ? result.data.text : "",
        ...(typeof result.data.tsv === "string"
          ? { tsv: result.data.tsv }
          : {}),
        ...(dims.width !== undefined ? { width: dims.width } : {}),
        ...(dims.height !== undefined ? { height: dims.height } : {}),
      });
      options.onProgress?.({
        phase: "recognizing",
        fileIndex: i,
        fileCount: batch.length,
        progress: 1,
      });
    }
    return out;
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    await terminateOnce();
  }
}
