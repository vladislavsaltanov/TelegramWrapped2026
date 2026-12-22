import { JSONParser } from "@streamparser/json";
import type { ChatKind } from "@tgwrapped/contracts";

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
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveTimeZone(tz?: string): string {
  if (tz) return tz;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function makeDayFormatter(tz: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
}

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
  private readonly parser: JSONParser;
  private readonly tz: string;
  private readonly chatIndex: number | undefined;
  private readonly dayFormatter: Intl.DateTimeFormat;
  private readonly dayCache = new Map<number, string>();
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

  constructor(options: ParseOptions = {}) {
    this.tz = resolveTimeZone(options.tz);
    this.chatIndex = options.chatIndex;
    this.dayFormatter = makeDayFormatter(this.tz);
    this.parser = new JSONParser({
      paths: [
        "$.name",
        "$.type",
        "$.id",
        "$.messages.*",
        "$.personal_information.user_id",
        "$.chats.list.*.name",
        "$.chats.list.*.type",
        "$.chats.list.*.id",
        "$.chats.list.*.messages.*",
      ],
      keepStack: false,
    });
    this.parser.onValue = (arg) => {
      this.handleValue(arg as ValueArg);
    };
  }

  write(chunk: string | Uint8Array): void {
    this.parser.write(chunk);
  }

  end(): TelegramChatSummary {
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
    if (!isRecord(value) || value.type !== "message") return;
    this.msgCount += 1;

    const fromName = typeof value.from === "string" ? value.from : null;
    const authorId =
      typeof value.from_id === "string"
        ? value.from_id
        : fromName !== null
          ? `name:${fromName}`
          : "unknown";
    const participant = this.participants.get(authorId) ?? {
      name: null,
      msgCount: 0,
    };
    participant.msgCount += 1;
    if (fromName !== null) participant.name = fromName;
    this.participants.set(authorId, participant);

    const rawTime = value.date_unixtime;
    const seconds =
      typeof rawTime === "string"
        ? Number(rawTime)
        : typeof rawTime === "number"
          ? rawTime
          : Number.NaN;
    if (!Number.isFinite(seconds)) return;

    const day = this.dayKey(seconds);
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

  private dayKey(seconds: number): string {
    // Timezone conversion is cached per 15-minute interval.
    const bucket = Math.floor(seconds / 900);
    const cached = this.dayCache.get(bucket);
    if (cached !== undefined) return cached;
    const parts = this.dayFormatter.formatToParts(new Date(seconds * 1000));
    let year = "";
    let month = "";
    let day = "";
    for (const part of parts) {
      if (part.type === "year") year = part.value;
      else if (part.type === "month") month = part.value;
      else if (part.type === "day") day = part.value;
    }
    const key = `${year}-${month}-${day}`;
    this.dayCache.set(bucket, key);
    return key;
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

  private summary(): TelegramChatSummary {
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

    return {
      chat: {
        id: meta.id,
        name: meta.name,
        type: meta.type,
        kind: deriveChatKind(meta.type, participants.length),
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
    };
  }
}

export async function parseTelegramChunks(
  chunks: Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>,
  options: ParseOptions = {},
): Promise<TelegramChatSummary> {
  const parser = new TelegramStreamParser(options);
  if (Symbol.asyncIterator in chunks) {
    for await (const chunk of chunks) {
      parser.write(chunk);
    }
  } else {
    for (const chunk of chunks) {
      parser.write(chunk);
    }
  }
  return parser.end();
}
