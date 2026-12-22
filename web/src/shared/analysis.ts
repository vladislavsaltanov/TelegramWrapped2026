import type { MirrorData } from "@tgwrapped/contracts";
import type {
  ChatTiltResult,
  PeopleRiddles,
} from "../categories/people/index.ts";
import type {
  ChaptersResult,
  SpikeDayResult,
  ThenNowResult,
  TypoOfYearResult,
  WordLifecycleResult,
} from "../categories/story/index.ts";

/** Serializable analysis passed from the worker to the deck builder. */
export interface DeckAnalysis {
  year: number;
  chapters: ChaptersResult;
  spikeDay: SpikeDayResult;
  wordLifecycle: WordLifecycleResult;
  thenNow: ThenNowResult | null;
  typoOfYear: TypoOfYearResult | null;
  riddles: PeopleRiddles;
  tilt: ChatTiltResult;
  mirror: MirrorData;
}
