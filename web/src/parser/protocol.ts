import type { NlpSampleItem } from "../nlp/sampler.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import type { ParsedChatSummary, TelegramChatInfo } from "./parseTelegram.ts";

export interface ParseRequest {
  type: "parse";
  file: File;
  tz: string;
  chatIndex?: number;
}

export type ParseResponse =
  | { type: "progress"; bytesRead: number; totalBytes: number }
  | { type: "chats"; chats: TelegramChatInfo[] }
  | {
      type: "result";
      summary: ParsedChatSummary;
      analysis: DeckAnalysis;
      /** Locally de-identified sample windows for optional server NLP (never persisted unencrypted). */
      nlpSample?: NlpSampleItem[];
    }
  | { type: "error"; message: string };
