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
}

export interface SearchResponse {
  items: SearchItem[];
}

export interface TrackResponse {
  id: string;
  title: string;
  artist: string;
  preview: string | null;
}

export interface ToneRequestItem {
  i: number;
  text: string;
}

export interface ToneRequest {
  items: ToneRequestItem[];
}

export interface ToneResult {
  i: number;
  scores: Record<string, number>;
}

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
