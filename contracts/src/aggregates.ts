export type ChatKind = "dm" | "group" | "solo" | "channel";

export interface WordCount {
  w: string;
  c: number;
}

export interface EmojiCount {
  e: string;
  c: number;
}

export interface ReplyLatency {
  median: number | null;
  p90: number | null;
  n: number;
}

export interface YearAggregates {
  msgCount: number;
  activeDays: number;
  /** Keyed by local "MM-DD" in meta.tz. */
  byDay: Record<string, number>;
  hourHist: number[];
  weekdayHist: number[];
  participants: Record<string, { msgCount: number }>;
  /** Author of the first message of a conversation (session gap > sessionGapHours). */
  initiators: Record<string, number>;
  replyLatency: ReplyLatency;
  /** Largest gap in days between adjacent messages (any authors). */
  longestGapDays: number;
  maxStreakDays: number;
  topWords: WordCount[];
  topEmoji: EmojiCount[];
}

export interface Aggregates {
  meta: {
    tz: string;
    firstMessageDay: string;
    lastMessageDay: string;
    chatKind: ChatKind;
  };
  /** Keyed by calendar year, e.g. "2026". */
  years: Record<string, YearAggregates>;
}
