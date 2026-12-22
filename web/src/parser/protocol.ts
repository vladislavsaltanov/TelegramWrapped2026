import type { DeckAnalysis } from "../shared/analysis.ts";
import type { TelegramChatInfo, TelegramChatSummary } from "./parseTelegram.ts";

export interface ParseRequest {
  type: "parse";
  file: File;
  tz: string;
  chatIndex?: number;
}

export type ParseResponse =
  | { type: "progress"; bytesRead: number; totalBytes: number }
  | { type: "chats"; chats: TelegramChatInfo[] }
  | { type: "result"; summary: TelegramChatSummary; analysis: DeckAnalysis }
  | { type: "error"; message: string };
