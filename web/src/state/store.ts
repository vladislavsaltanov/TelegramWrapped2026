import type {
  Aggregates,
  ToneRequestItem,
  ToneResult,
} from "@tgwrapped/contracts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import type { VerifiedSettings } from "../ui/verify/logic.ts";
import {
  createIndexedDbRestoreAdapter,
  type RestoreStorageAdapter,
  type StoredEntry,
} from "./adapter.ts";
import type {
  ChatIdentity,
  RestoreSession,
  RestoreStage,
  SavedRestoreStage,
  ToneCheckpoint,
} from "./types.ts";

/** BUILD_SPEC §5: everything is erased after 7 days. */
export const RESTORE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESTORE_SESSION_VERSION = 1;

export const SAVED_RESTORE_STAGES: readonly SavedRestoreStage[] = [
  "stats",
  "verify",
  "tone",
];

export function stageSavesState(
  stage: RestoreStage,
): stage is SavedRestoreStage {
  return stage === "stats" || stage === "verify" || stage === "tone";
}

/** Deterministic key from chat identity; no fingerprint or account involved. */
export function sessionKey(identity: ChatIdentity): string {
  return `session:${JSON.stringify([
    identity.chatId,
    identity.fileSize,
    identity.messageCount,
  ])}`;
}

export function sameChatIdentity(a: ChatIdentity, b: ChatIdentity): boolean {
  return (
    a.chatId === b.chatId &&
    a.fileSize === b.fileSize &&
    a.messageCount === b.messageCount
  );
}

export interface SaveStatsCheckpointInput {
  identity: ChatIdentity;
  aggregates: Aggregates;
  analysis: DeckAnalysis;
  /**
   * Must be `true`: pass 2 finished and details were collected, so the source
   * file is no longer needed (DECISIONS.md #23). A pass-1-only save throws.
   */
  pass2Completed: boolean;
}

export interface ToneCheckpointPatch {
  /** Anonymized sample; omitted means "keep existing sample". */
  sample?: ToneRequestItem[];
  /** Completed batches; omitted means "keep existing batches". */
  batches?: ToneResult[][];
}

export interface RestoreStoreOptions {
  adapter?: RestoreStorageAdapter;
  /** Injectable clock for TTL tests; defaults to Date.now. */
  now?: () => number;
  /** Defaults to RESTORE_TTL_MS (7 days). */
  ttlMs?: number;
}

export class Pass2NotCompletedError extends Error {
  constructor() {
    super("RESTORE_PASS2_NOT_COMPLETED");
    this.name = "Pass2NotCompletedError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidIdentity(value: unknown): value is ChatIdentity {
  if (!isRecord(value)) return false;
  const { chatId, fileSize, messageCount } = value;
  return (
    (chatId === null || typeof chatId === "string") &&
    typeof fileSize === "number" &&
    Number.isInteger(fileSize) &&
    fileSize >= 0 &&
    typeof messageCount === "number" &&
    Number.isInteger(messageCount) &&
    messageCount >= 0
  );
}

function isSavedStage(value: unknown): value is SavedRestoreStage {
  return value === "stats" || value === "verify" || value === "tone";
}

function isRestoreSession(value: unknown): value is RestoreSession {
  if (!isRecord(value)) return false;
  if (value.version !== RESTORE_SESSION_VERSION) return false;
  if (!isValidIdentity(value.identity)) return false;
  if (!isSavedStage(value.stage)) return false;
  if (
    !isFiniteNumber(value.createdAt) ||
    !isFiniteNumber(value.updatedAt) ||
    !isFiniteNumber(value.expiresAt)
  ) {
    return false;
  }
  if (
    value.stats !== undefined &&
    (!isRecord(value.stats) ||
      !isRecord(value.stats.aggregates) ||
      !isRecord(value.stats.analysis))
  ) {
    return false;
  }
  if (value.verify !== undefined && !isRecord(value.verify)) return false;
  if (value.tone !== undefined && !isRecord(value.tone)) return false;
  return true;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function nextBase(
  identity: ChatIdentity,
  existing: RestoreSession | null,
  now: number,
  ttlMs: number,
): RestoreSession {
  const base: RestoreSession = {
    version: RESTORE_SESSION_VERSION,
    identity: clone(identity),
    stage: existing?.stage ?? "stats",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    expiresAt: now + ttlMs,
  };
  if (existing?.stats !== undefined) base.stats = clone(existing.stats);
  if (existing?.verify !== undefined) base.verify = clone(existing.verify);
  if (existing?.tone !== undefined) base.tone = clone(existing.tone);
  return base;
}

/**
 * IndexedDB-backed restore store (BUILD_SPEC §5 L1 «Восстановление»).
 *
 * - parse and prefetch save nothing (no save methods for them);
 * - stats checkpoint requires `pass2Completed: true`;
 * - verify checkpoint stores the user's confirmed settings;
 * - tone checkpoint stores the anonymized sample and completed batches, and
 *   erases the sample on completion;
 * - records expire after 7 days and are purged on open/list/get;
 * - storage failures degrade to "no restore" (private mode, Safari cleanup).
 */
export class RestoreStore {
  private readonly adapter: RestoreStorageAdapter;
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options: RestoreStoreOptions = {}) {
    this.adapter = options.adapter ?? createIndexedDbRestoreAdapter();
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? RESTORE_TTL_MS;
  }

  /** Purges expired/corrupt records; call once on app start. */
  async open(): Promise<void> {
    await this.purgeExpired();
  }

  /** Deletes expired and corrupt records; returns how many were removed. */
  async purgeExpired(): Promise<number> {
    const { removed } = await this.readLiveSessions();
    return removed;
  }

  /** Unfinished sessions, newest first. Purges expired records first. */
  async listUnfinished(): Promise<RestoreSession[]> {
    const { sessions } = await this.readLiveSessions();
    return sessions;
  }

  /** Restores the session matching chat id + file size + message count. */
  async getSession(identity: ChatIdentity): Promise<RestoreSession | null> {
    this.assertIdentity(identity);
    const key = sessionKey(identity);
    let value: unknown;
    try {
      value = await this.adapter.get(key);
    } catch {
      return null;
    }
    if (value === undefined) return null;
    if (
      !isRestoreSession(value) ||
      !sameChatIdentity(value.identity, identity) ||
      value.expiresAt <= this.now()
    ) {
      await this.safeDelete(key);
      return null;
    }
    return clone(value);
  }

  /**
   * Saves aggregates + analysis for the "file not needed" checkpoint.
   * Rejected unless pass 2 is confirmed complete.
   */
  async saveStatsCheckpoint(
    input: SaveStatsCheckpointInput,
  ): Promise<RestoreSession> {
    if (input.pass2Completed !== true) {
      throw new Pass2NotCompletedError();
    }
    this.assertIdentity(input.identity);
    if (!isRecord(input.aggregates) || !isRecord(input.analysis)) {
      throw new TypeError("INVALID_STATS_CHECKPOINT");
    }
    return this.saveSession(input.identity, (existing, now) => {
      const next = nextBase(input.identity, existing, now, this.ttlMs);
      next.stage = "stats";
      next.stats = clone({
        aggregates: input.aggregates,
        analysis: input.analysis,
      });
      return next;
    });
  }

  /** Saves the user's confirmed verification settings/privacy/chapters. */
  async saveVerifyCheckpoint(
    identity: ChatIdentity,
    settings: VerifiedSettings,
  ): Promise<RestoreSession> {
    this.assertIdentity(identity);
    if (!isRecord(settings)) {
      throw new TypeError("INVALID_VERIFY_CHECKPOINT");
    }
    return this.saveSession(identity, (existing, now) => {
      const next = nextBase(identity, existing, now, this.ttlMs);
      next.stage = "verify";
      next.verify = clone(settings);
      return next;
    });
  }

  /**
   * Saves the anonymized tone sample and/or completed batches.
   * Omitted fields keep their previous value.
   */
  async saveToneCheckpoint(
    identity: ChatIdentity,
    patch: ToneCheckpointPatch,
  ): Promise<RestoreSession> {
    this.assertIdentity(identity);
    if (patch.sample !== undefined && !Array.isArray(patch.sample)) {
      throw new TypeError("INVALID_TONE_SAMPLE");
    }
    if (patch.batches !== undefined && !Array.isArray(patch.batches)) {
      throw new TypeError("INVALID_TONE_BATCHES");
    }
    return this.saveSession(identity, (existing, now) => {
      const next = nextBase(identity, existing, now, this.ttlMs);
      const tone: ToneCheckpoint = { ...(existing?.tone ?? {}) };
      if (patch.sample !== undefined) {
        tone.sample = clone(patch.sample);
        delete tone.completedAt;
      }
      if (patch.batches !== undefined) {
        tone.batches = clone(patch.batches);
      }
      next.stage = "tone";
      next.tone = tone;
      return next;
    });
  }

  /**
   * Marks tone complete: erases the anonymized sample and keeps the batches.
   * `batches` replaces stored batches when provided.
   */
  async completeToneCheckpoint(
    identity: ChatIdentity,
    batches?: ToneResult[][],
  ): Promise<RestoreSession> {
    this.assertIdentity(identity);
    if (batches !== undefined && !Array.isArray(batches)) {
      throw new TypeError("INVALID_TONE_BATCHES");
    }
    return this.saveSession(identity, (existing, now) => {
      const next = nextBase(identity, existing, now, this.ttlMs);
      const tone: ToneCheckpoint = {};
      const kept = batches ?? existing?.tone?.batches;
      if (kept !== undefined) tone.batches = clone(kept);
      tone.completedAt = now;
      next.stage = "tone";
      // No `sample` key: the anonymized sample is erased on completion.
      next.tone = tone;
      return next;
    });
  }

  async deleteSession(identity: ChatIdentity): Promise<void> {
    this.assertIdentity(identity);
    await this.safeDelete(sessionKey(identity));
  }

  async clearAll(): Promise<void> {
    try {
      await this.adapter.clear();
    } catch {
      // Best-effort: storage may be unavailable in private mode.
    }
  }

  private assertIdentity(identity: ChatIdentity): void {
    if (!isValidIdentity(identity)) {
      throw new TypeError("INVALID_CHAT_IDENTITY");
    }
  }

  private async readSession(
    identity: ChatIdentity,
  ): Promise<RestoreSession | null> {
    let value: unknown;
    try {
      value = await this.adapter.get(sessionKey(identity));
    } catch {
      return null;
    }
    if (
      !isRestoreSession(value) ||
      !sameChatIdentity(value.identity, identity)
    ) {
      return null;
    }
    return clone(value);
  }

  private async saveSession(
    identity: ChatIdentity,
    build: (existing: RestoreSession | null, now: number) => RestoreSession,
  ): Promise<RestoreSession> {
    const now = this.now();
    const existing = await this.readSession(identity);
    const next = build(existing, now);
    try {
      await this.adapter.put(sessionKey(identity), clone(next));
    } catch {
      // Best-effort: restore may not work in private mode (BUILD_SPEC §5).
    }
    return next;
  }

  private async safeDelete(key: string): Promise<void> {
    try {
      await this.adapter.delete(key);
    } catch {
      // Best-effort cleanup.
    }
  }

  private async readLiveSessions(): Promise<{
    sessions: RestoreSession[];
    removed: number;
  }> {
    let entries: StoredEntry[];
    try {
      entries = await this.adapter.list();
    } catch {
      return { sessions: [], removed: 0 };
    }
    const now = this.now();
    const sessions: RestoreSession[] = [];
    let removed = 0;
    for (const entry of entries) {
      const value = entry.value;
      if (!isRestoreSession(value) || value.expiresAt <= now) {
        await this.safeDelete(entry.key);
        removed += 1;
        continue;
      }
      sessions.push(clone(value));
    }
    sessions.sort(
      (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
    );
    return { sessions, removed };
  }
}

export function createRestoreStore(
  options: RestoreStoreOptions = {},
): RestoreStore {
  return new RestoreStore(options);
}
