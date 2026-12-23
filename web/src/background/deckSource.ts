import type { Deck } from "@tgwrapped/contracts";
import { type BackgroundSource, seedHashFor } from "./activity.ts";

export type DeckSeedSource = Pick<Deck, "chatTitle" | "year" | "period">;

/** Background inputs for a deck; the music seed is derived from the same source. */
export function deckBackgroundSource(deck: DeckSeedSource): BackgroundSource {
  return {
    chatId: deck.chatTitle,
    year: deck.year,
    period: `${deck.period.from}..${deck.period.to}`,
  };
}

export function deckMusicSeed(deck: DeckSeedSource): number {
  return seedHashFor(deckBackgroundSource(deck));
}
