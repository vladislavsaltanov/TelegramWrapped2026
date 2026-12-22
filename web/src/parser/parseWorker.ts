import { TelegramStreamParser } from "./parseTelegram.ts";
import type { ParseRequest, ParseResponse } from "./protocol.ts";

interface WorkerScope {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null;
  postMessage(message: ParseResponse): void;
}

const scope = self as unknown as WorkerScope;

async function parseFile(request: ParseRequest): Promise<void> {
  try {
    const parser = new TelegramStreamParser({
      tz: request.tz,
      chatIndex: request.chatIndex ?? 0,
    });
    const reader = request.file.stream().getReader();
    let bytesRead = 0;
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
    scope.postMessage({ type: "result", summary: parser.end() });
  } catch (error) {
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
