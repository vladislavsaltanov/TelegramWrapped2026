import { JSONParser } from "@streamparser/json";
import type { Aggregates, ChatKind } from "@tgwrapped/contracts";
import type { MessageRecord, ServiceCallRecord } from "../shared/pipeline.ts";
import { MessageAggregator } from "../stats/aggregates.ts";
import {
  isRecord,
  parseUnixSeconds,
  resolveAuthorId,
} from "../stats/message.ts";
import { LocalTimeBucketer } from "../stats/time.ts";
import { toMessageRecord } from "./record.ts";

export interface TelegramChatSummary {
  chat: {
    id: string | null;
    name: string | null;
    type: string | null;
    kind: ChatKind;
  };
  tz: string;
  msgCount: number;
  activeDays: number;
  participantCount: number;
  firstMessage: { day: string; authorId: string | null } | null;
  firstMessageDay: string | null;
  lastMessageDay: string | null;
  participants: Array<{ id: string; name: string | null; msgCount: number }>;
  meId: string | null;
  /** Present on parser output; optional to keep hand-built summaries compatible. */
  aggregates?: Aggregates;
  /** Service phone_call records of the selected chat (only when non-empty). */
  calls?: ServiceCallRecord[];
}

export type ParsedChatSummary = TelegramChatSummary & {
  aggregates: Aggregates;
};

export interface TelegramChatInfo {
  index: number;
  id: string | null;
  name: string | null;
  type: string | null;
}

export class ChatSelectionRequiredError extends Error {
  readonly chats: TelegramChatInfo[];

  constructor(chats: TelegramChatInfo[]) {
    super("CHAT_SELECTION_REQUIRED");
    this.name = "ChatSelectionRequiredError";
    this.chats = chats;
  }
}

export interface ParseOptions {
  tz?: string;
  /** Required for full-account exports: index in chats.list. No default. */
  chatIndex?: number;
  /** Optional streaming hook for every emitted msg_ok record. */
  onMessageRecord?: (record: MessageRecord) => void;
  /** Emit only analysis fields (no edited/reactions/media duration). */
  minimalRecords?: boolean;
}

interface ChatMeta {
  id: string | null;
  name: string | null;
  type: string | null;
}

interface StackEntry {
  key?: string | number;
}

interface ValueArg {
  value?: unknown;
  key?: string | number;
  stack: StackEntry[];
}

function resolveTimeZone(tz?: string): string {
  if (tz) return tz;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

const PATHS = [
  "$.name",
  "$.type",
  "$.id",
  "$.messages.*",
  "$.personal_information.user_id",
  "$.chats.list.*.name",
  "$.chats.list.*.type",
  "$.chats.list.*.id",
  "$.chats.list.*.messages.*",
];

function deriveChatKind(
  chatType: string | null,
  activeParticipants: number,
): ChatKind {
  if (chatType === "saved_messages") return "solo";
  if (chatType === "personal_chat") return "dm";
  if (chatType === "private_channel" || chatType === "public_channel")
    return "channel";
  if (activeParticipants <= 1) return "solo";
  if (activeParticipants === 2) return "dm";
  return "group";
}

export class TelegramStreamParser {
  private parser: JSONParser;
  private readonly tz: string;
  private readonly chatIndex: number | undefined;
  private readonly onMessageRecord:
    | ((record: MessageRecord) => void)
    | undefined;
  private readonly minimalRecords: boolean;
  private readonly time: LocalTimeBucketer;
  private readonly aggregator: MessageAggregator;
  private readonly rootMeta: ChatMeta = { id: null, name: null, type: null };
  private readonly chatsMeta = new Map<number, ChatMeta>();
  private readonly participants = new Map<
    string,
    { name: string | null; msgCount: number }
  >();
  private readonly activeDays = new Set<string>();
  private msgCount = 0;
  private firstMs: number | null = null;
  private firstDay: string | null = null;
  private firstAuthorId: string | null = null;
  private lastMs: number | null = null;
  private lastDay: string | null = null;
  private meId: string | null = null;
  private readonly calls: ServiceCallRecord[] = [];

  constructor(options: ParseOptions = {}) {
    this.tz = resolveTimeZone(options.tz);
    this.chatIndex = options.chatIndex;
    this.onMessageRecord = options.onMessageRecord;
    this.minimalRecords = options.minimalRecords ?? false;
    this.time = new LocalTimeBucketer(this.tz);
    this.aggregator = new MessageAggregator(this.tz);
    this.parser = this.createParser();
  }

  private createParser(): JSONParser {
    const parser = new JSONParser({
      paths: PATHS,
      keepStack: false,
    });
    parser.onValue = (arg) => {
      this.handleValue(arg as ValueArg);
    };
    return parser;
  }

  write(chunk: string | Uint8Array): void {
    this.parser.write(chunk);
  }

  /** Starts the next JSON document when parsing split chat files. */
  nextDocument(): void {
    if (!this.parser.isEnded) {
      this.parser.end();
    }
    this.parser = this.createParser();
  }

  end(): ParsedChatSummary {
    if (!this.parser.isEnded) {
      this.parser.end();
    }
    return this.summary();
  }

  private handleValue(arg: ValueArg): void {
    const keys = arg.stack.map((entry) => entry.key);
    const key = arg.key;
    const value = arg.value;

    if (keys[1] === "personal_information" && key === "user_id") {
      if (typeof value === "string" || typeof value === "number") {
        this.meId = `user${value}`;
      }
      return;
    }

    if (
      keys[1] === "chats" &&
      keys[2] === "list" &&
      typeof keys[3] === "number"
    ) {
      const index = keys[3];
      if (keys[4] === "messages" && typeof key === "number") {
        if (this.chatIndex !== undefined && index === this.chatIndex) {
          this.addMessage(value);
        }
        return;
      }
      if (key === "name" || key === "type" || key === "id") {
        const meta = this.chatsMeta.get(index) ?? {
          id: null,
          name: null,
          type: null,
        };
        this.setMetaField(meta, key, value);
        this.chatsMeta.set(index, meta);
      }
      return;
    }

    if (
      keys.length === 1 &&
      (key === "name" || key === "type" || key === "id")
    ) {
      this.setMetaField(this.rootMeta, key, value);
      return;
    }

    if (keys[1] === "messages" && typeof key === "number") {
      this.addMessage(value);
    }
  }

  private setMetaField(
    meta: ChatMeta,
    key: "name" | "type" | "id",
    value: unknown,
  ): void {
    if (key === "id") {
      if (typeof value === "string" || typeof value === "number")
        meta.id = String(value);
      return;
    }
    if (typeof value === "string") {
      meta[key] = value;
    }
  }

  private addMessage(value: unknown): void {
    if (!isRecord(value)) return;
    if (value.type === "service") {
      this.addServiceRecord(value);
      return;
    }
    if (value.type !== "message") return;
    this.msgCount += 1;

    const fromName = typeof value.from === "string" ? value.from : null;
    const authorId = resolveAuthorId(value);
    const participant = this.participants.get(authorId) ?? {
      name: null,
      msgCount: 0,
    };
    participant.msgCount += 1;
    if (fromName !== null) participant.name = fromName;
    this.participants.set(authorId, participant);

    const seconds = parseUnixSeconds(value.date_unixtime);
    if (seconds === null) return;

    const day = this.dayKey(seconds);
    this.aggregator.addMessage(value);
    if (this.onMessageRecord) {
      const record = toMessageRecord(value, day, this.minimalRecords);
      if (record) this.onMessageRecord(record);
    }
    this.activeDays.add(day);
    if (this.firstMs === null || seconds < this.firstMs) {
      this.firstMs = seconds;
      this.firstDay = day;
      this.firstAuthorId = authorId;
    }
    if (this.lastMs === null || seconds > this.lastMs) {
      this.lastMs = seconds;
      this.lastDay = day;
    }
  }

  private addServiceRecord(value: Record<string, unknown>): void {
    if (value.action !== "phone_call") return;
    const seconds = parseUnixSeconds(value.date_unixtime);
    if (seconds === null) return;
    const rawDur = value.duration_seconds;
    const dur =
      typeof rawDur === "number"
        ? rawDur
        : typeof rawDur === "string" && rawDur.trim() !== ""
          ? Number(rawDur)
          : Number.NaN;
    if (!Number.isFinite(dur) || dur < 0) return;
    this.calls.push({
      timestampSec: seconds,
      day: this.dayKey(seconds),
      durationSec: Math.round(dur * 100) / 100,
      authorId: resolveAuthorId(value),
      authorName: typeof value.from === "string" ? value.from : null,
    });
  }

  private dayKey(seconds: number): string {
    return this.time.get(seconds).dayKey;
  }

  private chatList(): TelegramChatInfo[] {
    return [...this.chatsMeta.entries()]
      .map(([index, meta]) => ({
        index,
        id: meta.id,
        name: meta.name,
        type: meta.type,
      }))
      .sort((a, b) => a.index - b.index);
  }

  private summary(): ParsedChatSummary {
    const hasRootMeta =
      this.rootMeta.id !== null ||
      this.rootMeta.name !== null ||
      this.rootMeta.type !== null;
    let meta: ChatMeta;
    if (hasRootMeta) {
      meta = this.rootMeta;
    } else {
      if (this.chatsMeta.size === 0) {
        throw new Error("NO_CHAT_FOUND");
      }
      if (this.chatIndex === undefined) {
        throw new ChatSelectionRequiredError(this.chatList());
      }
      const selected = this.chatsMeta.get(this.chatIndex);
      if (!selected) {
        throw new Error("NO_CHAT_FOUND");
      }
      meta = selected;
    }

    if (meta.id === null && meta.name === null && meta.type === null) {
      throw new Error("NO_CHAT_FOUND");
    }

    const participants = [...this.participants.entries()]
      .map(([id, info]) => ({ id, name: info.name, msgCount: info.msgCount }))
      .sort((a, b) => b.msgCount - a.msgCount || a.id.localeCompare(b.id));
    const kind = deriveChatKind(meta.type, participants.length);

    return {
      chat: {
        id: meta.id,
        name: meta.name,
        type: meta.type,
        kind,
      },
      tz: this.tz,
      msgCount: this.msgCount,
      activeDays: this.activeDays.size,
      participantCount: participants.length,
      firstMessage:
        this.firstDay === null
          ? null
          : { day: this.firstDay, authorId: this.firstAuthorId },
      firstMessageDay: this.firstDay,
      lastMessageDay: this.lastDay,
      participants,
      meId: this.meId,
      aggregates: this.aggregator.finish(kind),
      ...(this.calls.length > 0 ? { calls: [...this.calls] } : {}),
    };
  }
}

export type ParserChunk = string | Uint8Array;
export type ParserChunkStream =
  Iterable<ParserChunk> | AsyncIterable<ParserChunk>;

async function feedChunks(
  parser: TelegramStreamParser,
  chunks: ParserChunkStream,
): Promise<void> {
  if (Symbol.asyncIterator in chunks) {
    for await (const chunk of chunks) {
      parser.write(chunk);
    }
  } else {
    for (const chunk of chunks) {
      parser.write(chunk);
    }
  }
}

export async function parseTelegramChunks(
  chunks: ParserChunkStream,
  options: ParseOptions = {},
): Promise<ParsedChatSummary> {
  const parser = new TelegramStreamParser(options);
  await feedChunks(parser, chunks);
  return parser.end();
}

export async function parseTelegramSplitChunks(
  parts: Iterable<ParserChunkStream> | AsyncIterable<ParserChunkStream>,
  options: ParseOptions = {},
): Promise<ParsedChatSummary> {
  const parser = new TelegramStreamParser(options);
  let partIndex = 0;
  const feedPart = async (part: ParserChunkStream): Promise<void> => {
    if (partIndex > 0) parser.nextDocument();
    partIndex += 1;
    await feedChunks(parser, part);
  };
  if (Symbol.asyncIterator in parts) {
    for await (const part of parts) await feedPart(part);
  } else {
    for (const part of parts) await feedPart(part);
  }
  return parser.end();
}
