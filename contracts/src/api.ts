import type { ChatKind } from "./aggregates.ts";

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

export interface LinkTrack {
  id: string;
  title: string;
  artist: string;
}

export interface LinkParticipant {
  id: string;
  name: string | null;
  msgCount: number;
}

export interface LinkSlide {
  id: string;
  kind: string;
  title: string;
  subtitle?: string;
  /** Pre-aggregated slide facts only; never raw messages. */
  data: Record<string, unknown>;
}

export interface LinkPayload {
  version: 1;
  year: number;
  chatKind: ChatKind;
  chatTitle: string | null;
  period: { from: string; to: string };
  privacy: { hideNames: boolean; hideQuotes: boolean; hideDates: boolean };
  participants: LinkParticipant[];
  slides: LinkSlide[];
  tracks: LinkTrack[];
}
