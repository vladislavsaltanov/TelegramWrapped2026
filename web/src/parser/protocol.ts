import type { TelegramChatSummary } from "./parseTelegram.ts";

export interface ParseRequest {
  type: "parse";
  file: File;
  tz: string;
  chatIndex?: number;
}

export type ParseResponse =
  | { type: "progress"; bytesRead: number; totalBytes: number }
  | { type: "result"; summary: TelegramChatSummary }
  | { type: "error"; message: string };
