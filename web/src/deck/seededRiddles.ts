import type { RiddleKind } from "@tgwrapped/contracts";
import type { PeopleRiddles } from "../categories/people/riddles.ts";
import { fnv1a32, mulberry32 } from "../shared/seed.ts";

export const ALL_RIDDLE_KINDS: readonly RiddleKind[] = [
  "crownWord",
  "nightOwl",
  "reviver",
  "replyFromPast",
  "fingerprint",
];

/** Extra slide ids for a second riddle inside segment s03 or s06. */
export const SEEDED_RIDDLE_EXTRA_IDS = {
  s03: "s18",
  s06: "s19",
} as const;

export const TOP_AUTHOR_SLIDE_ID = "s20";

/**
 * Picks up to `limit` distinct riddles from the 5 candidates that passed
 * data thresholds, seeded deterministically by chat export seed.
 */
export function selectSeededRiddles(
  riddles: PeopleRiddles,
  seedKey: string,
  limit = 3,
): RiddleKind[] {
  const pool = ALL_RIDDLE_KINDS.filter((kind) => riddles[kind] !== null);
  const rng = mulberry32(fnv1a32(seedKey));
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = shuffled[i] as RiddleKind;
    const b = shuffled[j] as RiddleKind;
    shuffled[i] = b;
    shuffled[j] = a;
  }
  return shuffled.slice(0, Math.max(0, Math.min(3, limit)));
}

export interface RiddlePlacement {
  /** Riddles for segment s03 (0..2 items, first goes to slide id s03). */
  s03: RiddleKind[];
  /** Riddles for segment s06 (0..2 items, first goes to slide id s06). */
  s06: RiddleKind[];
}

/** Seeded 2+1 split across the two riddle segments (3 and 6). */
export function splitSeededRiddles(
  selected: readonly RiddleKind[],
  seedKey: string,
): RiddlePlacement {
  const rng = mulberry32(fnv1a32(`${seedKey}|layout`));
  const firstTwoInS03 = rng() < 0.5;
  return firstTwoInS03
    ? { s03: selected.slice(0, 2), s06: selected.slice(2, 3) }
    : { s03: selected.slice(0, 1), s06: selected.slice(1, 3) };
}
