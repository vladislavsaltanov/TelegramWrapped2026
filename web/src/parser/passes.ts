import type {
  ChatMeta,
  MessageRecord,
  ParserPasses,
  Pass1Result,
  Pass1Sink,
  Pass2Query,
  Pass2Record,
  Pass2Sink,
} from "../shared/pipeline.ts";
import { analyzeText } from "../text/index.ts";
import {
  type ParseOptions,
  type ParserChunkStream,
  type TelegramChatSummary,
  TelegramStreamParser,
} from "./parseTelegram.ts";

export type PassInput =
  | { chunks: ParserChunkStream }
  | {
      parts: Iterable<ParserChunkStream> | AsyncIterable<ParserChunkStream>;
    };

export type PassInputFactory = () => PassInput;

/** A re-readable source: factory, single Blob/File, or split Blob/File list. */
export type TelegramPassSource = PassInputFactory | Blob | Blob[];

async function* readBlob(blob: Blob): AsyncGenerator<Uint8Array> {
  const reader = blob.stream().getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

async function feedChunkStream(
  parser: TelegramStreamParser,
  chunks: ParserChunkStream,
  shouldStop?: () => boolean,
): Promise<boolean> {
  if (Symbol.asyncIterator in chunks) {
    for await (const chunk of chunks) {
      if (shouldStop?.()) return true;
      parser.write(chunk);
    }
  } else {
    for (const chunk of chunks) {
      if (shouldStop?.()) return true;
      parser.write(chunk);
    }
  }
  return false;
}

async function feedInput(
  parser: TelegramStreamParser,
  input: PassInput,
  shouldStop?: () => boolean,
): Promise<boolean> {
  if ("chunks" in input) {
    return feedChunkStream(parser, input.chunks, shouldStop);
  }
  let partIndex = 0;
  const feedPart = async (part: ParserChunkStream): Promise<boolean> => {
    if (partIndex > 0) parser.nextDocument();
    partIndex += 1;
    return feedChunkStream(parser, part, shouldStop);
  };
  if (Symbol.asyncIterator in input.parts) {
    for await (const part of input.parts) {
      if (await feedPart(part)) return true;
    }
  } else {
    for (const part of input.parts) {
      if (await feedPart(part)) return true;
    }
  }
  return false;
}

function buildMeta(summary: TelegramChatSummary): ChatMeta {
  return {
    chatId: summary.chat.id,
    chatName: summary.chat.name,
    chatType: summary.chat.type,
    chatKind: summary.chat.kind,
    tz: summary.tz,
    meId: summary.meId,
    firstMessageDay: summary.firstMessageDay,
    lastMessageDay: summary.lastMessageDay,
  };
}

function stemsForText(text: string): Set<string> {
  if (text === "") return new Set();
  return new Set(analyzeText(text, { stem: true }));
}

export class TelegramParserPasses implements ParserPasses {
  private readonly open: PassInputFactory;
  private readonly options: ParseOptions;

  constructor(open: PassInputFactory, options: ParseOptions = {}) {
    this.open = open;
    this.options = options;
  }

  /**
   * Pass 1 streams MessageRecords and returns meta + aggregates. The result
   * alone is NOT a "file not needed" restore checkpoint: callers must finish
   * pass2 for all findings before dropping the source file.
   */
  async pass1(sink?: Pass1Sink): Promise<Pass1Result> {
    const parser = new TelegramStreamParser({
      ...this.options,
      ...(sink ? { onMessageRecord: sink } : {}),
    });
    await feedInput(parser, this.open());
    const summary = parser.end();
    return { meta: buildMeta(summary), aggregates: summary.aggregates };
  }

  /**
   * Pass 2 re-reads the source for details of findings. Only after pass 2 is
   * complete may the caller mark the restore checkpoint as restorable without
   * the original file.
   */
  async pass2(query: Pass2Query, sink: Pass2Sink): Promise<void> {
    const daySet = query.days === undefined ? null : new Set(query.days);
    const idSet =
      query.messageIds === undefined ? null : new Set(query.messageIds);
    const replySet =
      query.replyToIds === undefined ? null : new Set(query.replyToIds);
    const stemList =
      query.stems === undefined ? null : [...new Set(query.stems)];
    const stemSet = stemList === null ? null : new Set(stemList);
    const hasFilters =
      daySet !== null ||
      idSet !== null ||
      replySet !== null ||
      stemSet !== null;
    const limit = query.limit;
    if (limit !== undefined && limit <= 0) return;

    let emitted = 0;
    let stopped = false;
    const onRecord = (record: MessageRecord): void => {
      if (stopped) return;
      let matchedStems: string[] = [];
      if (stemList !== null && stemList.length > 0) {
        const stems = stemsForText(record.text);
        matchedStems = stemList.filter((stem) => stems.has(stem));
      }
      let matched = !hasFilters;
      if (daySet?.has(record.day)) matched = true;
      if (idSet?.has(record.id)) matched = true;
      if (record.replyToId !== null && replySet?.has(record.replyToId)) {
        matched = true;
      }
      if (stemSet !== null && matchedStems.length > 0) matched = true;
      if (!matched) return;
      const output: Pass2Record = { ...record, matchedStems };
      sink(output);
      emitted += 1;
      if (limit !== undefined && emitted >= limit) stopped = true;
    };

    const parser = new TelegramStreamParser({
      ...this.options,
      onMessageRecord: onRecord,
    });
    const stoppedEarly = await feedInput(parser, this.open(), () => stopped);
    if (!stoppedEarly) parser.end();
  }
}

export function createTelegramParserPasses(
  source: TelegramPassSource,
  options: ParseOptions = {},
): TelegramParserPasses {
  let open: PassInputFactory;
  if (typeof source === "function") {
    open = source;
  } else if (Array.isArray(source)) {
    open = () => ({
      parts: source.map((blob) => readBlob(blob)),
    });
  } else {
    open = () => ({ chunks: readBlob(source) });
  }
  return new TelegramParserPasses(open, options);
}
