import type {
  MirrorData,
  PrologueBalanceEntry,
  RecordsLibrary,
  WordsData,
} from "@tgwrapped/contracts";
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
  /** Optional top words per month after cross-month dedup (months with >=3 words). */
  monthlyTop?: Array<{ month: string; words: Array<{ w: string; c: number }> }>;
  /** Only for DM: shared and personal words of the pair. */
  pairWords?: WordsData["pairWords"];
  /** Only for DM: per-participant message and word shares. */
  prologueBalance?: PrologueBalanceEntry[] | null;
  /** First message inside the wrapped year (summary.firstMessage is export-wide). */
  yearFirstMessage?: { day: string; authorId: string | null } | null;
  /** Local-only 46-record library computed in worker; never in LinkPayload. */
  recordsLibrary?: RecordsLibrary;
}
