import type {
  DeckParticipant,
  TiltCode,
  WordCount,
} from "@tgwrapped/contracts";
import type { ChatMeta, MessageRecord } from "../../shared/pipeline.ts";
import type { WordCache } from "../../text/cache.ts";
import type { WordStats } from "../story/scan.ts";

export interface PeoplePeriod {
  from: string;
  to: string;
}

export interface PeopleAnalysisInput {
  messages: readonly MessageRecord[];
  participants: readonly DeckParticipant[];
  meta: Pick<ChatMeta, "chatKind" | "tz">;
  /** Optional deterministic chat seed key (chatId|year) for seeded highlight kinds. */
  seedKey?: string;
  period: PeoplePeriod;
  rng?: () => number;
  cache?: WordCache;
  /** Conversation codes already computed by analyzeChatTilt (same session order). */
  conversationTilts?: readonly TiltCode[];
  /** Shared normalized word stats from the story scan (crown word riddle). */
  wordStats?: WordStats;
  /** Top-5 favorite words per author computed by the story scan. */
  favoriteWords?: ReadonlyMap<string, WordCount[]>;
  /** Per-author before-window word-id flags computed by the story scan. */
  becameBefore?: ReadonlyMap<string, number[]>;
  /** Chat-tilt keyword masks per message aligned with messages array order. */
  tiltMasks?: Uint32Array;
}

export interface TiltChapterInput {
  index: number;
  period: PeoplePeriod;
}

export interface TiltInput extends PeopleAnalysisInput {
  chapters?: readonly TiltChapterInput[];
}
