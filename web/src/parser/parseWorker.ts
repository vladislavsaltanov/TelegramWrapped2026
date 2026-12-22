import { buildDeckAnalysis } from "../deck/analyzeDeck.ts";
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
        minimalRecords: true,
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
    scope.postMessage({ type: "result", summary, analysis });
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
