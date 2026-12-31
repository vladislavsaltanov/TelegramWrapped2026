import type { ChatKind } from "./aggregates.ts";
import type { DeckParticipant, DeckSlide, DeckTrack } from "./deck.ts";

export interface ConfigFlags {
  soundtrack: boolean;
  serverNlp: boolean;
  links: boolean;
}

export interface SearchItem {
  id: string;
  title: string;
  artist: string;
  preview: string;
  /** Track subtype from Deezer (title_version): "Live", "Instrumental", ... */
  version?: string;
}

export interface SearchResponse {
  items: SearchItem[];
}

export interface TrackResponse {
  id: string;
  title: string;
  artist: string;
  preview: string | null;
  /** Track subtype from Deezer (title_version): "Live", "Instrumental", ... */
  version?: string;
}

export interface ToneRequestItem {
  i: number;
  text: string;
  /** Encrypted client-side author token; server never sees the key. */
  author?: string;
}

export interface ToneRequest {
  items: ToneRequestItem[];
}

export interface ToneResult {
  i: number;
  scores: Record<string, number>;
  author?: string;
}

/** Queued AI job item: all jobs are processed sequentially by one global FIFO queue. */
export interface AiJobItem {
  i: number;
  text: string;
  /** Client-encrypted AES-GCM author token (AAD-bound); opaque to the server. */
  author?: string;
}

/** Whole user sample submitted at once so one job never interleaves with another. */
export interface AiJobCreateRequest {
  items: AiJobItem[];
}

export type AiJobState = "queued" | "running" | "done" | "error" | "cancelled";

export interface AiJobCreateResponse {
  id: string;
  /** Bearer secret sent only in the X-Job-Token header (never in URLs or logs). */
  token: string;
  position: number;
  state: AiJobState;
}

export interface AiJobStatusResponse {
  id: string;
  state: AiJobState;
  position: number;
  queueLength: number;
  cpuLoad: number;
  ramLoad: number;
  progress: number;
  reason?: "busy" | "cpu_load" | "ram_load";
  error?: string;
}

export type AiJobEvent =
  | ({
      type: "status";
    } & AiJobStatusResponse)
  | ({ type: "result" } & ToneResult)
  | { type: "done"; sampleSize: number }
  | { type: "error"; error: string };

export interface CreateLinkResponse {
  id: string;
  deleteToken: string;
  expiresAt: string;
}

export interface ApiError {
  error: string;
}

export type LinkTrack = DeckTrack;
export type LinkParticipant = DeckParticipant;
export type LinkSlide = DeckSlide;

export interface LinkPayload {
  version: 1;
  year: number;
  chatKind: ChatKind;
  chatTitle: string | null;
  period: { from: string; to: string };
  /** Seeded default-music seed so a shared deck plays the same soundtrack. */
  musicSeed?: number;
  privacy: { hideNames: boolean; hideQuotes: boolean; hideDates: boolean };
  participants: DeckParticipant[];
  slides: DeckSlide[];
  tracks: DeckTrack[];
}
