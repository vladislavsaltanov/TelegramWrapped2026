import { buildDeckAnalysis } from "../deck/analyzeDeck.ts";
import { makeNlpNameScrubber } from "../nlp/deidentify.ts";
import { buildNlpSample } from "../nlp/sampler.ts";
import type { MessageRecord } from "../shared/pipeline.ts";
import {
  ChatSelectionRequiredError,
  type ParsedChatSummary,
  TelegramStreamParser,
} from "./parseTelegram.ts";
import type { ParseRequest, ParseResponse } from "./protocol.ts";

interface WorkerScope {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null;
  postMessage(message: ParseResponse): void;
}

const scope = self as unknown as WorkerScope;

async function parseFile(request: ParseRequest): Promise<void> {
  try {
    const messages: MessageRecord[] = [];
    const authorNames = new Map<string, string>();
    let summary: ParsedChatSummary;
    {
      const parser = new TelegramStreamParser({
        tz: request.tz,
        // Full records keep voice durations, edits, reactions, link/hashtag
        // entities and custom emoji counts needed by the 46-record library (#60).
        minimalRecords: false,
        ...(request.chatIndex === undefined
          ? {}
          : { chatIndex: request.chatIndex }),
        onMessageRecord: (record) => {
          const rawName = record.authorName;
          if (rawName !== null) {
            const cached = authorNames.get(rawName);
            if (cached === undefined) authorNames.set(rawName, rawName);
            else record.authorName = cached;
          }
          messages.push(record);
        },
      });
      const reader = request.file.stream().getReader();
      let bytesRead = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bytesRead += value.byteLength;
          parser.write(value);
          scope.postMessage({
            type: "progress",
            bytesRead,
            totalBytes: request.file.size,
          });
        }
      } finally {
        reader.releaseLock();
      }
      summary = parser.end();
    }
    const analysis = buildDeckAnalysis(summary, messages);
    // Include every historical author display name seen in messages (not just the
    // latest name per author) so old nicknames are scrubbed too.
    const nameSet = new Set<string>();
    for (const p of summary.participants) {
      if (p.name && p.name.trim() !== "") nameSet.add(p.name);
    }
    for (const m of messages) {
      if (m.authorName && m.authorName.trim() !== "") nameSet.add(m.authorName);
    }
    if (summary.chat.name && summary.chat.name.trim() !== "") {
      nameSet.add(summary.chat.name);
    }
    const names = [...nameSet];
    const topEmoji =
      summary.aggregates.years[String(analysis.year)]?.topEmoji ?? [];
    const nlpSample = buildNlpSample(messages, {
      chatId: summary.chat.id,
      year: analysis.year,
      participantIds: analysis.mirror.participants.map((p) => p.id),
      topEmoji,
      scrubber: makeNlpNameScrubber(names),
      maxItems: 5000,
    });
    scope.postMessage({
      type: "result",
      summary,
      analysis,
      ...(nlpSample.length > 0 ? { nlpSample } : {}),
    });
  } catch (error) {
    if (error instanceof ChatSelectionRequiredError) {
      scope.postMessage({ type: "chats", chats: error.chats });
      return;
    }
    scope.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "PARSE_FAILED",
    });
  }
}

scope.onmessage = (event) => {
  if (event.data?.type === "parse") {
    void parseFile(event.data);
  }
};
