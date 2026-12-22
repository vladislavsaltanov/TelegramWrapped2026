import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import {
  ChatSelectionRequiredError,
  TelegramStreamParser,
} from "../web/src/parser/parseTelegram.ts";

const args = process.argv.slice(2);
const fileArg = args.find((arg) => !arg.startsWith("--"));
const file = fileArg ?? "fixtures/synthetic/100mb/result.json";
const tzArg = args.find((arg) => arg.startsWith("--tz="));
const chatArg = args.find((arg) => arg.startsWith("--chat-index="));
const tz = tzArg ? tzArg.slice("--tz=".length) : "UTC";
const chatIndex = chatArg
  ? Number(chatArg.slice("--chat-index=".length))
  : undefined;

const info = await stat(file);
const parser = new TelegramStreamParser({
  tz,
  ...(chatIndex === undefined ? {} : { chatIndex }),
});

let peakHeap = process.memoryUsage().heapUsed;
let peakRss = process.memoryUsage().rss;
let bytes = 0;
const started = performance.now();

try {
  for await (const chunk of createReadStream(file, {
    highWaterMark: 64 * 1024,
  })) {
    bytes += chunk.byteLength;
    parser.write(chunk);
    if (bytes % (8 * 1024 * 1024) < 64 * 1024) {
      const usage = process.memoryUsage();
      peakHeap = Math.max(peakHeap, usage.heapUsed);
      peakRss = Math.max(peakRss, usage.rss);
    }
  }
  const summary = parser.end();
  const elapsed = performance.now() - started;
  const usage = process.memoryUsage();
  peakHeap = Math.max(peakHeap, usage.heapUsed);
  peakRss = Math.max(peakRss, usage.rss);
  console.log(
    JSON.stringify(
      {
        file,
        fileBytes: info.size,
        readBytes: bytes,
        messages: summary.msgCount,
        activeDays: summary.activeDays,
        participants: summary.participantCount,
        chatKind: summary.chat.kind,
        tz,
        parseMs: Math.round(elapsed),
        mbPerSecond: Number(
          (info.size / 1024 / 1024 / (elapsed / 1000)).toFixed(1),
        ),
        peakHeapMB: Number((peakHeap / 1024 / 1024).toFixed(1)),
        peakRssMB: Number((peakRss / 1024 / 1024).toFixed(1)),
      },
      null,
      2,
    ),
  );
} catch (error) {
  if (error instanceof ChatSelectionRequiredError) {
    console.log(
      JSON.stringify(
        {
          file,
          error: "CHAT_SELECTION_REQUIRED",
          chats: error.chats.length,
          chatTypes: error.chats.map((chat) => chat.type),
        },
        null,
        2,
      ),
    );
    process.exit(2);
  }
  throw error;
}
