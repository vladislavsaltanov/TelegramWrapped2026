import type { MessageRecord, ReactionRecord } from "../shared/pipeline.ts";
import {
  isRecord,
  parseUnixSeconds,
  resolveAuthorId,
} from "../stats/message.ts";
import { extractMessageText } from "../stats/text.ts";

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function resolveMediaType(message: Record<string, unknown>): string | null {
  if (typeof message.media_type === "string" && message.media_type !== "") {
    return message.media_type;
  }
  if (
    message.photo !== undefined &&
    message.photo !== null &&
    message.photo !== ""
  ) {
    return "photo";
  }
  if (
    message.file !== undefined &&
    message.file !== null &&
    message.file !== ""
  ) {
    return "file";
  }
  return null;
}

function resolveReactions(
  message: Record<string, unknown>,
): ReactionRecord[] | null {
  if (!("reactions" in message) || message.reactions === undefined) {
    return null;
  }
  if (!Array.isArray(message.reactions)) return null;
  const reactions: ReactionRecord[] = [];
  for (const item of message.reactions) {
    if (!isRecord(item)) continue;
    const count = parseFiniteNumber(item.count) ?? 0;
    reactions.push({
      type:
        typeof item.type === "string" && item.type !== "" ? item.type : "emoji",
      count: Math.max(0, count),
      emoji: typeof item.emoji === "string" ? item.emoji : null,
    });
  }
  return reactions;
}

function resolveEdited(message: Record<string, unknown>): {
  edited: boolean;
  editedSec: number | null;
} {
  const editedSec = parseUnixSeconds(message.edited_unixtime);
  let edited = editedSec !== null && editedSec > 0;
  if (!edited) {
    const raw = message.edited;
    if (typeof raw === "boolean") edited = raw;
    else if (typeof raw === "number") edited = raw > 0;
    else if (typeof raw === "string") edited = raw !== "" && raw !== "0";
  }
  return {
    edited,
    editedSec: edited && editedSec !== null && editedSec > 0 ? editedSec : null,
  };
}

function resolveForwardedFromId(
  message: Record<string, unknown>,
): string | null {
  const raw = message.forwarded_from_id;
  if (typeof raw === "string" && raw !== "") return raw;
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  return null;
}

/** Maps a raw Telegram msg_ok object into the shared MessageRecord shape. */
export function toMessageRecord(
  message: Record<string, unknown>,
  day: string,
  minimal = false,
): MessageRecord | null {
  const timestampSec = parseUnixSeconds(message.date_unixtime);
  if (timestampSec === null) return null;

  const id = parseFiniteNumber(message.id) ?? 0;
  const replyToId = parseFiniteNumber(message.reply_to_message_id);
  const mediaType = resolveMediaType(message);
  const authorId = resolveAuthorId(message);
  const authorName = typeof message.from === "string" ? message.from : null;
  const text = extractMessageText(message);
  if (minimal) {
    return {
      id,
      timestampSec,
      day,
      authorId,
      authorName,
      text,
      replyToId,
      mediaType,
    };
  }
  const duration = parseFiniteNumber(message.duration_seconds);
  const { edited, editedSec } = resolveEdited(message);
  const photo = message.photo;
  const hasPhoto =
    (typeof photo === "string" && photo !== "") ||
    (photo !== undefined && photo !== null && typeof photo !== "string") ||
    mediaType === "photo";

  return {
    id,
    timestampSec,
    day,
    authorId,
    authorName,
    text,
    replyToId,
    edited,
    editedSec,
    mediaType,
    voiceDurationSec:
      mediaType === "voice_message" && duration !== null && duration >= 0
        ? duration
        : null,
    reactions: resolveReactions(message),
    hasPhoto,
    forwardedFromId: resolveForwardedFromId(message),
  };
}
