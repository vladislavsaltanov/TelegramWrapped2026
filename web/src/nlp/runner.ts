import type { AiJobStatusResponse } from "@tgwrapped/contracts";
import {
  aggregateNlpResults,
  type NlpAggregate,
  type NlpScoredItem,
} from "./aggregator.ts";
import {
  InMemoryNlpStore,
  type NlpCheckpoint,
  type NlpCheckpointResult,
  type NlpPendingItem,
  type NlpStore,
} from "./nlpStore.ts";
import {
  type AiTransport,
  type NlpQueueClientError,
  NlpQueueClientError as QueueErr,
} from "./queueClient.ts";
import type { NlpSampleItem } from "./sampler.ts";
import {
  decryptAuthorToken,
  encryptAuthorToken,
  generateSessionAuthorKey,
} from "./sessionCrypto.ts";

export interface NlpProgress {
  phase:
    | "submitting"
    | "queued"
    | "running"
    | "finishing"
    | "done"
    | "cancelled"
    | "error";
  position?: number;
  queueLength?: number;
  reason?: "busy" | "cpu_load" | "ram_load";
  cpuLoad?: number;
  ramLoad?: number;
  verifiedCount: number;
  totalCount: number;
  errorCode?: string;
}

export type NlpRunOutcome =
  | { status: "done"; aggregate: NlpAggregate; discarded: number }
  | { status: "cancelled" }
  | { status: "error"; errorCode: string };

export interface NlpRunnerOptions {
  sessionKey: string;
  sample?: readonly NlpSampleItem[];
  store: NlpStore;
  transport: AiTransport;
  signal?: AbortSignal;
  onProgress?: (progress: NlpProgress) => void;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  randomBatchId?: () => string;
}

const MAX_429_ATTEMPTS = 30;
const SCORE_KEY_PREFIXES = ["emo:", "tilt:", "style:", "topic:", "manner:"];

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function defaultBatchId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function aadFor(batchId: string, index: number): string {
  return `${batchId}:${index}`;
}

function sanitizeScores(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 64) break;
    if (!SCORE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    out[key] = Math.max(0, Math.min(1, value));
    count += 1;
  }
  return count > 0 ? out : null;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

/**
 * Runs the whole client NLP protocol with the sender-held AES session key:
 * - one session CryptoKey (non-extractable) per run in memory only;
 * - all items submitted as ONE queued server job (never interleaved);
 * - results verified by decrypting `author` with AAD `${batchId}:${i}` and
 *   cross-checked against local participant mapping; unverifiable items dropped;
 * - de-identified pending windows checkpointed locally for reload resume with a
 *   fresh session key; wiped immediately once the whole sample finishes.
 */
export async function runNlpSession(
  options: NlpRunnerOptions,
): Promise<NlpRunOutcome> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const makeBatchId = options.randomBatchId ?? defaultBatchId;
  const { store, transport, sessionKey: storeKey } = options;
  const signal = options.signal;

  const report = (p: NlpProgress) => {
    try {
      options.onProgress?.(p);
    } catch {
      // UI listener errors must never break protocol.
    }
  };

  try {
    await store.pruneOlderThan(7 * 24 * 60 * 60 * 1000, now());
  } catch {
    // TTL cleanup is best-effort.
  }

  const existing = await store.get(storeKey);
  if (existing?.done && existing.aggregated) {
    report({
      phase: "done",
      verifiedCount: existing.aggregated.sampleSize,
      totalCount: existing.aggregated.sampleSize,
    });
    return { status: "done", aggregate: existing.aggregated, discarded: 0 };
  }

  const createdAt = existing?.createdAt ?? now();
  const accumulated = new Map<number, NlpCheckpointResult>();
  const pendingByI = new Map<number, NlpPendingItem>();
  const localEmojiByI = new Map<number, string>();
  const localParticipantByI = new Map<number, string>();

  if (existing && !existing.done) {
    // Reload resume: de-identified pending windows come from local checkpoint
    // (no need to re-select result.json), completed results stay local.
    for (const r of existing.results) {
      accumulated.set(r.i, r);
      localParticipantByI.set(r.i, r.participantId);
      if (r.emoji !== undefined) localEmojiByI.set(r.i, r.emoji);
    }
    for (const item of existing.pending) {
      if (!accumulated.has(item.i)) {
        pendingByI.set(item.i, { ...item });
        localParticipantByI.set(item.i, item.participantId);
        if (item.emoji !== undefined) localEmojiByI.set(item.i, item.emoji);
      }
    }
  }

  if (options.sample && options.sample.length > 0) {
    // Fresh run, or resume with additional metadata / never-checkpointed items.
    for (const item of options.sample) {
      localParticipantByI.set(item.i, item.participantId);
      if (item.emoji !== undefined) localEmojiByI.set(item.i, item.emoji);
      if (!accumulated.has(item.i) && !pendingByI.has(item.i)) {
        pendingByI.set(item.i, {
          i: item.i,
          text: item.text,
          participantId: item.participantId,
          ...(item.emoji !== undefined ? { emoji: item.emoji } : {}),
        });
      }
    }
  }

  const pendingItems = [...pendingByI.values()].sort((a, b) => a.i - b.i);
  const initialTotal = pendingItems.length + accumulated.size;

  if (pendingItems.length === 0) {
    if (accumulated.size > 0) {
      const aggregate = aggregateNlpResults(
        toScoredItems(accumulated, localEmojiByI),
      );
      await store.put({
        key: storeKey,
        createdAt,
        updatedAt: now(),
        done: true,
        pending: [],
        results: [],
        aggregated: aggregate,
      });
      return { status: "done", aggregate, discarded: 0 };
    }
    return { status: "error", errorCode: "empty_sample" };
  }

  // Fresh non-extractable session key in memory only (never saved to store).
  const key = await generateSessionAuthorKey();
  const batchId = makeBatchId();
  const localCreatedAt = createdAt;
  let checkpointChain: Promise<void> = Promise.resolve();
  const persistCheckpoint = (wipedDone: NlpAggregate | null) => {
    const snapshot: NlpCheckpoint = wipedDone
      ? {
          key: storeKey,
          createdAt: localCreatedAt,
          updatedAt: now(),
          done: true,
          pending: [],
          results: [],
          aggregated: wipedDone,
        }
      : {
          key: storeKey,
          createdAt: localCreatedAt,
          updatedAt: now(),
          done: false,
          pending: [...pendingByI.values()].map((item) => ({ ...item })),
          results: [...accumulated.values()].map((r) => ({
            ...r,
            scores: { ...r.scores },
          })),
        };
    checkpointChain = checkpointChain
      .then(() => store.put(snapshot))
      .catch(() => {});
    return checkpointChain;
  };

  report({
    phase: "submitting",
    verifiedCount: accumulated.size,
    totalCount: initialTotal,
  });

  let activeJobId: string | null = null;
  let activeToken: string | null = null;
  const abortListener = () => {
    if (activeJobId && activeToken) {
      void transport.cancel(activeJobId, activeToken);
    }
  };
  signal?.addEventListener("abort", abortListener, { once: true });

  try {
    // Encrypt all author tokens with this session key and AAD = batchId:i.
    const wireItems: Array<{ i: number; text: string; author: string }> = [];
    for (let offset = 0; offset < pendingItems.length; offset += 64) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const chunk = pendingItems.slice(offset, offset + 64);
      const encryptedChunk = await Promise.all(
        chunk.map(async (item) => ({
          i: item.i,
          text: item.text,
          author: await encryptAuthorToken(
            key,
            item.participantId,
            aadFor(batchId, item.i),
          ),
        })),
      );
      wireItems.push(...encryptedChunk);
    }

    await persistCheckpoint(null);

    // Submit one whole job to global FIFO queue, retrying 429 backpressure politely.
    let job: {
      id: string;
      token: string;
      position: number;
      state: string;
    } | null = null;
    for (let attempt = 0; attempt < MAX_429_ATTEMPTS; attempt += 1) {
      try {
        job = await transport.submit(wireItems, signal);
        break;
      } catch (err) {
        const qErr = err instanceof QueueErr ? err : null;
        if (qErr && qErr.status === 429 && attempt < MAX_429_ATTEMPTS - 1) {
          report({
            phase: "queued",
            ...(qErr.code !== "ip_busy" ? { position: 1 } : {}),
            ...(qErr.code === "ip_busy" ? { reason: "busy" as const } : {}),
            errorCode: qErr.code,
            verifiedCount: accumulated.size,
            totalCount: initialTotal,
          });
          const waitMs = Math.min(
            15_000,
            Math.max(1_000, (qErr.retryAfterSeconds ?? 3) * 1000),
          );
          await sleep(waitMs, signal);
          continue;
        }
        const code = qErr ? qErr.code : "network_error";
        await persistCheckpoint(null);
        report({
          phase: "error",
          errorCode: code,
          verifiedCount: accumulated.size,
          totalCount: initialTotal,
        });
        return { status: "error", errorCode: code };
      }
    }
    if (!job) {
      return { status: "error", errorCode: "queue_unavailable" };
    }
    activeJobId = job.id;
    activeToken = job.token;

    report({
      phase: job.state === "running" ? "running" : "queued",
      position: job.position,
      verifiedCount: accumulated.size,
      totalCount: initialTotal,
    });

    let verifiedThisRun = 0;
    let discarded = 0;

    const streamResult = await transport.stream(job.id, job.token, {
      ...(signal ? { signal } : {}),
      onStatus: (status: AiJobStatusResponse) => {
        report({
          phase:
            status.state === "running"
              ? "running"
              : status.state === "done"
                ? "finishing"
                : "queued",
          position: status.position,
          queueLength: status.queueLength,
          ...(status.reason !== undefined ? { reason: status.reason } : {}),
          cpuLoad: status.cpuLoad,
          ramLoad: status.ramLoad,
          verifiedCount: accumulated.size,
          totalCount: initialTotal,
        });
      },
      onResult: async (ev) => {
        if (!ev || !Number.isInteger(ev.i)) {
          discarded += 1;
          return;
        }
        if (accumulated.has(ev.i) || !pendingByI.has(ev.i)) return;
        const scores = sanitizeScores(ev.scores);
        if (!scores) {
          discarded += 1;
          return;
        }
        const expectedPid = localParticipantByI.get(ev.i);
        const decryptedPid = await decryptAuthorToken(
          key,
          ev.author,
          aadFor(batchId, ev.i),
        );
        // Author binding verified by session key + AAD and cross-checked locally.
        if (
          decryptedPid === null ||
          !expectedPid ||
          decryptedPid !== expectedPid
        ) {
          discarded += 1;
          return;
        }

        const emojiTag = localEmojiByI.get(ev.i);
        accumulated.set(ev.i, {
          i: ev.i,
          participantId: decryptedPid,
          scores,
          ...(emojiTag !== undefined ? { emoji: emojiTag } : {}),
        });
        pendingByI.delete(ev.i);
        verifiedThisRun += 1;

        report({
          phase: "running",
          verifiedCount: accumulated.size,
          totalCount: initialTotal,
        });
        if (verifiedThisRun % 25 === 0) {
          await persistCheckpoint(null);
        }
      },
    });

    await persistCheckpoint(null);

    if (signal?.aborted || !streamResult.completed) {
      if (signal?.aborted) {
        report({
          phase: "cancelled",
          verifiedCount: accumulated.size,
          totalCount: initialTotal,
        });
        return { status: "cancelled" };
      }
      const code = streamResult.errorCode ?? "stream_interrupted";
      report({
        phase: "error",
        errorCode: code,
        verifiedCount: accumulated.size,
        totalCount: initialTotal,
      });
      return { status: "error", errorCode: code };
    }

    if (accumulated.size === 0) {
      await persistCheckpoint(null);
      report({
        phase: "error",
        errorCode: "no_verified_results",
        verifiedCount: 0,
        totalCount: initialTotal,
      });
      return { status: "error", errorCode: "no_verified_results" };
    }

    const aggregate = aggregateNlpResults(
      toScoredItems(accumulated, localEmojiByI),
    );
    // Immediate wipe of all input windows and per-item score arrays.
    await persistCheckpoint(aggregate);
    await store.put({
      key: storeKey,
      createdAt: localCreatedAt,
      updatedAt: now(),
      done: true,
      pending: [],
      results: [],
      aggregated: aggregate,
    });

    report({
      phase: "done",
      verifiedCount: aggregate.sampleSize,
      totalCount: initialTotal,
    });
    return { status: "done", aggregate, discarded };
  } catch (err) {
    try {
      await persistCheckpoint(null);
      await checkpointChain;
    } catch {
      // Preserve best-effort checkpoint.
    }
    if (signal?.aborted || isAbortError(err)) {
      report({
        phase: "cancelled",
        verifiedCount: accumulated.size,
        totalCount: initialTotal,
      });
      return { status: "cancelled" };
    }
    const code =
      err instanceof Error && "code" in err
        ? String((err as NlpQueueClientError).code ?? "runner_error")
        : "runner_error";
    report({
      phase: "error",
      errorCode: code,
      verifiedCount: accumulated.size,
      totalCount: initialTotal,
    });
    return { status: "error", errorCode: code };
  } finally {
    signal?.removeEventListener("abort", abortListener);
    activeJobId = null;
    activeToken = null;
  }
}

function toScoredItems(
  accumulated: Map<number, NlpCheckpointResult>,
  localEmojiByI: Map<number, string>,
): NlpScoredItem[] {
  return [...accumulated.values()].map((r) => {
    const emoji = localEmojiByI.get(r.i) ?? r.emoji;
    return {
      i: r.i,
      participantId: r.participantId,
      scores: r.scores,
      ...(emoji !== undefined ? { emoji } : {}),
    };
  });
}

export function createFallbackMemoryStore(): NlpStore {
  return new InMemoryNlpStore();
}
