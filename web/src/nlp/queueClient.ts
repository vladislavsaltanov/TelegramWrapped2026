import type {
  AiJobCreateResponse,
  AiJobEvent,
  AiJobStatusResponse,
  ToneResult,
} from "@tgwrapped/contracts";

export class NlpQueueClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds: number | null;

  constructor(
    message: string,
    status: number,
    code: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "NlpQueueClientError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface AiTransport {
  submit(
    items: Array<{ i: number; text: string; author?: string }>,
    signal?: AbortSignal,
  ): Promise<AiJobCreateResponse>;
  stream(
    id: string,
    token: string,
    handlers: {
      onStatus?: (status: AiJobStatusResponse) => void;
      onResult?: (result: ToneResult) => Promise<void> | void;
      signal?: AbortSignal;
      after?: number;
    },
  ): Promise<{ completed: boolean; errorCode?: string; sampleSize?: number }>;
  cancel(id: string, token: string): Promise<void>;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(120, Math.ceil(n)) : null;
}

async function readErrorCode(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.length <= 64)
      return body.error;
  } catch {
    // Ignore non-JSON error body.
  }
  return "http_error";
}

export function createHttpAiTransport(
  fetchImpl: typeof fetch = fetch,
): AiTransport {
  return {
    async submit(items, signal) {
      const response = await fetchImpl("/api/ai/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
        signal: signal ?? null,
      });
      if (!response.ok) {
        const code = await readErrorCode(response);
        throw new NlpQueueClientError(
          `AI queue submit failed: ${response.status}`,
          response.status,
          code,
          parseRetryAfter(response.headers.get("retry-after")),
        );
      }
      const data = (await response.json()) as Partial<AiJobCreateResponse>;
      if (
        typeof data.id !== "string" ||
        typeof data.token !== "string" ||
        typeof data.position !== "number"
      ) {
        throw new NlpQueueClientError(
          "invalid job response",
          502,
          "invalid_response",
        );
      }
      return data as AiJobCreateResponse;
    },

    async cancel(id, token) {
      if (!/^[0-9a-f]{32}$/.test(id)) return;
      try {
        await fetchImpl(`/api/ai/jobs/${id}`, {
          method: "DELETE",
          headers: { "X-Job-Token": token },
        });
      } catch {
        // Best-effort cancel; server TTLs clean abandoned jobs regardless.
      }
    },

    async stream(id, token, { onStatus, onResult, signal, after }) {
      const qs = after !== undefined && after > 0 ? `?after=${after}` : "";
      const response = await fetchImpl(`/api/ai/jobs/${id}/events${qs}`, {
        method: "GET",
        headers: {
          "X-Job-Token": token,
          Accept: "application/x-ndjson",
        },
        cache: "no-store",
        signal: signal ?? null,
      });
      if (!response.ok || !response.body) {
        const code = response.ok ? "no_stream" : await readErrorCode(response);
        throw new NlpQueueClientError(
          `AI stream failed: ${response.status}`,
          response.status,
          code,
          parseRetryAfter(response.headers.get("retry-after")),
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let completed = false;
      let errorCode: string | undefined;
      let sampleSize: number | undefined;

      const handleLine = async (rawLine: string): Promise<boolean> => {
        const line = rawLine.trim();
        if (!line) return false;
        let event: AiJobEvent;
        try {
          event = JSON.parse(line) as AiJobEvent;
        } catch {
          return false;
        }
        if (event.type === "status") {
          onStatus?.(event as AiJobStatusResponse);
          return false;
        }
        if (event.type === "result") {
          await onResult?.(event as ToneResult);
          return false;
        }
        if (event.type === "done") {
          completed = true;
          sampleSize = event.sampleSize;
          return true;
        }
        if (event.type === "error") {
          errorCode = typeof event.error === "string" ? event.error : "error";
          return true;
        }
        return false;
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newlineIndex = buffer.indexOf("\n");
          while (newlineIndex >= 0) {
            const line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            const stop = await handleLine(line);
            if (stop) {
              await reader.cancel().catch(() => {});
              return {
                completed,
                ...(errorCode !== undefined ? { errorCode } : {}),
                ...(sampleSize !== undefined ? { sampleSize } : {}),
              };
            }
            newlineIndex = buffer.indexOf("\n");
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) await handleLine(buffer);
      } finally {
        reader.releaseLock();
      }
      return {
        completed,
        ...(errorCode !== undefined ? { errorCode } : {}),
        ...(sampleSize !== undefined ? { sampleSize } : {}),
      };
    },
  };
}
