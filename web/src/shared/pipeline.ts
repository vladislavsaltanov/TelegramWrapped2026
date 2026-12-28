import type { Aggregates, ChatKind } from "@tgwrapped/contracts";

export interface ReactionRecord {
  type: string;
  count: number;
  emoji: string | null;
}

/**
 * Internal record for one msg_ok message (service/unsupported excluded).
 * Parser emits it in pass 1 (stream) and pass 2 (filtered details).
 */
export interface MessageRecord {
  id: number;
  /** Unix seconds from date_unixtime. */
  timestampSec: number;
  /** Local YYYY-MM-DD in meta.tz. */
  day: string;
  /** Stable author key: from_id, or name:<from>, or "unknown". */
  authorId: string;
  authorName: string | null;
  /** Concatenated text from string or entity array; "" if empty. */
  text: string;
  replyToId: number | null;
  edited?: boolean;
  editedSec?: number | null;
  /** photo | sticker | voice_message | video_message | video_file | animation | audio_file | file | null */
  mediaType: string | null;
  voiceDurationSec?: number | null;
  /** null when reactions field is absent (unavailable, not zero). */
  reactions?: ReactionRecord[] | null;
  hasPhoto?: boolean;
  forwardedFromId?: string | null;
  /** Non-minimal records only: link targets from url/text_link entities (max 20). */
  urls?: string[];
  /** Non-minimal records only: lowercased hashtag texts without '#' (max 20). */
  hashtags?: string[];
  /** Non-minimal records only: count of custom_emoji entities in this message. */
  customEmojiCount?: number;
}

/** Service phone_call metadata kept locally for call records (never in links). */
export interface ServiceCallRecord {
  timestampSec: number;
  day: string;
  durationSec: number;
  authorId: string;
  authorName: string | null;
}

export interface ChatMeta {
  chatId: string | null;
  chatName: string | null;
  chatType: string | null;
  chatKind: ChatKind;
  tz: string;
  meId: string | null;
  firstMessageDay: string | null;
  lastMessageDay: string | null;
}

/** Pass 1: stream every MessageRecord to sink; final result carries aggregates by year. */
export type Pass1Sink = (message: MessageRecord) => void;

export interface Pass1Result {
  meta: ChatMeta;
  aggregates: Aggregates;
}

/** Pass 2: re-read the file and emit only details needed for found candidates. */
export interface Pass2Query {
  /** Local YYYY-MM-DD days (e.g. spike days). */
  days?: string[];
  /** Exact message ids. */
  messageIds?: number[];
  /** Reply target ids (to find who replied to a message). */
  replyToIds?: number[];
  /** Stems from web/src/text (first use / participants of a word). */
  stems?: string[];
  limit?: number;
}

export interface Pass2Record extends MessageRecord {
  matchedStems: string[];
}

export type Pass2Sink = (message: Pass2Record) => void;

export interface ParserPasses {
  pass1(sink?: Pass1Sink): Promise<Pass1Result>;
  pass2(query: Pass2Query, sink: Pass2Sink): Promise<void>;
}
