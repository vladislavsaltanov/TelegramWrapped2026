import type {
  Aggregates,
  ToneRequestItem,
  ToneResult,
} from "@tgwrapped/contracts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import type { VerifiedSettings } from "../ui/verify/logic.ts";

/** Stages from BUILD_SPEC §5 (L1 «Восстановление»). */
export type RestoreStage = "parse" | "stats" | "verify" | "tone" | "prefetch";

/** Only these stages persist a checkpoint; parse and prefetch save nothing. */
export type SavedRestoreStage = "stats" | "verify" | "tone";

/**
 * Chat is recognized only by these three values.
 * No browser fingerprint, no account, no file contents.
 */
export interface ChatIdentity {
  chatId: string | null;
  fileSize: number;
  messageCount: number;
}

/** Saved only after pass 2 finished, so the source file is no longer needed. */
export interface StatsCheckpoint {
  aggregates: Aggregates;
  analysis: DeckAnalysis;
}

export interface ToneCheckpoint {
  /** Anonymized sample; removed by completeToneCheckpoint. */
  sample?: ToneRequestItem[];
  /** Completed server batches; kept after completion. */
  batches?: ToneResult[][];
  /** Set when the sample was erased after all batches finished. */
  completedAt?: number;
}

export interface RestoreSession {
  version: 1;
  identity: ChatIdentity;
  stage: SavedRestoreStage;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  stats?: StatsCheckpoint;
  /** User's confirmed verification choices (privacy, chapters, period, etc.). */
  verify?: VerifiedSettings;
  tone?: ToneCheckpoint;
}
