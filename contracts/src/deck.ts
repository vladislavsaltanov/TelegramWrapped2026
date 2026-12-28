import type { ChatKind, EmojiCount, WordCount } from "./aggregates.ts";

/** "YYYY-MM-DD" normally, "YYYY-MM" when privacy.hideDates is true. */
export type PrivacyDate = string;

export type SlideKind =
  | "prologue"
  | "chapter"
  | "riddle"
  | "spikeDay"
  | "words"
  | "mirror"
  | "finale"
  | "record";

export type RiddleKind =
  "crownWord" | "nightOwl" | "reviver" | "replyFromPast" | "fingerprint";

export type SuperpowerCode =
  | "initiator"
  | "fastReply"
  | "longMessages"
  | "emoji"
  | "night"
  | "voice"
  | "questions"
  | "universal";

export type PsychotypeCode =
  | "instigator"
  | "companion"
  | "owl"
  | "archivist"
  | "memeologist"
  | "silenceKeeper";

export type TiltCode = "work" | "study" | "friendly" | "gaming" | "smalltalk";

export interface PrivacyToggles {
  hideNames: boolean;
  hideQuotes: boolean;
  hideDates: boolean;
}

export interface DeckParticipant {
  id: string;
  name: string | null;
  msgCount: number;
}

export interface DeckTrack {
  id: string;
  title: string;
  artist: string;
}

export interface RecordFact {
  code: string;
  label: string;
  value: string | number;
  participantId: string | null;
}

export interface PrologueBalanceEntry {
  participantId: string;
  msgShare: number;
  wordShare: number;
}

export interface PrologueData {
  msgCount: number;
  activeDays: number;
  participantCount: number;
  firstMessage: { day: PrivacyDate; authorId: string | null } | null;
  /** Only for DM: two entries; null otherwise. */
  balance: PrologueBalanceEntry[] | null;
}

export interface ChapterData {
  chapterIndex: number;
  name: string;
  period: { from: PrivacyDate; to: PrivacyDate };
  msgCount: number;
  topParticipantId: string | null;
  topWords: WordCount[];
  record: RecordFact | null;
  /** "А это вы помните?" second spike inside the chapter. */
  spikeMemory: { day: PrivacyDate; msgCount: number } | null;
}

export interface RiddleOption {
  id: string;
  label: string;
}

export interface RiddleData {
  riddle: RiddleKind;
  question: string;
  /** 2–4 options; exactly 2 in DM. */
  options: RiddleOption[];
  correctOptionId: string;
  /** Text reveal; never raw chat message quotes. */
  reveal: string;
  detail: Record<string, string | number | boolean | null>;
  revealAfterSec: number;
}

export interface YoyRow {
  label: string;
  current: string;
  previous: string;
  delta: string;
}

export interface YoyCard {
  code: "volume" | "chronotype" | "words" | "initiators" | "records";
  title: string;
  rows: YoyRow[];
}

export interface YoyData {
  windowLabel: string;
  footnote: string;
  anomalyNote?: string;
  /** At most 3 comparison cards in a row (YOY_COMPARISON_SPEC §4). */
  cards: YoyCard[];
}

export interface EmotionsData {
  /** N: size of the anonymized sample. */
  sampleSize: number;
  note: string;
  labels: Array<{ label: string; value: number }>;
}

export interface SpikeDayData {
  day: PrivacyDate;
  msgCount: number;
  participantIds: string[];
  unusualWords: WordCount[];
  isFallback: boolean;
}

export interface WindowSnapshot {
  peakHour: number | null;
  medianLength: number | null;
  topEmoji: EmojiCount[];
  topWords: WordCount[];
  activePeople: number;
}

export interface TiltSummary {
  code: TiltCode;
  label: string;
  share: number;
  signs: string[];
  confidenceNote: string;
  /** Optional per-tilt shares (NLP probabilities or local shares). */
  shares?: Partial<Record<TiltCode, number>>;
}

export interface WordsData {
  topWords: WordCount[];
  /** CATEGORIES_SPEC §6.4: words born and died during the year. */
  born: WordCount[];
  died: WordCount[];
  thenNow: { before: WindowSnapshot; after: WindowSnapshot } | null;
  tilt: TiltSummary | null;
  /** Optional L5 YoY block (segment 8). */
  yoy?: YoyData;
  /** Top words per month after cross-month dedup (only months with >=3 unique words). */
  monthlyTop?: Array<{ month: string; words: WordCount[] }>;
  /** Optional chat mood from server NLP sample, "по выборке из N". */
  mood?: EmotionsData;
  /** Only for DM. */
  pairWords: {
    shared: WordCount[];
    personal: Array<{ participantId: string; words: WordCount[] }>;
  } | null;
}

export interface MirrorWindow {
  medianLength: number | null;
  peakHour: number | null;
  topEmoji: EmojiCount[];
  newWord: string | null;
}

export interface Fingerprint {
  emojiPer100: number;
  topEmoji: EmojiCount[];
  medianLength: number;
  parenthesesShare: number;
  capsShare: number;
  questionShare: number;
  voiceShare: number;
  stickerShare: number;
  nightShare: number;
  medianReplySec: number | null;
  initiatedShare: number;
}

export interface MirrorAxis {
  code: string;
  value: number;
}

export interface MirrorHighlight {
  code: string;
  label: string;
  value: string;
  detail?: string;
}

export interface MirrorCard {
  participantId: string;
  superpower: { code: SuperpowerCode; label: string; evidence: number } | null;
  fastestReplyToId: string | null;
  became: { before: MirrorWindow; after: MirrorWindow } | null;
  /** Calculation input stays local; card shows at most 5 favorite words. */
  favoriteWords: WordCount[] | null;
  fingerprint: Fingerprint;
  axes: MirrorAxis[];
  type: { code: PsychotypeCode; label: string; evidence: MirrorAxis[] };
  twinId: string | null;
  /** Optional L4 server tone, "по выборке из N". */
  emotions?: EmotionsData;
  /** Up to 7 seeded highlight kinds chosen by chat+year+participantId seed. */
  highlights?: MirrorHighlight[];
}

export interface PairRole {
  participantId: string;
  role: string;
  evidence: string;
}

export interface MirrorData {
  selectable: boolean;
  /** No more than 50 most active participants. With hideNames in payload: only the creator's card. */
  participants: DeckParticipant[];
  cards: MirrorCard[];
  /** Only for DM. */
  pairRoles: PairRole[] | null;
  /** Optional L4 chat-level server tone, "по выборке из N". */
  emotions?: EmotionsData;
}

export interface FinaleData {
  summary: Array<{ label: string; value: string | number }>;
  hasTracks: boolean;
}

export interface RecordData {
  records: RecordFact[];
}

/** Local-only library of the 46 brainstorm records/metrics (FINAL_PLAN §8.2, #60). */
export type RecordsGroupCode = "A" | "B" | "C" | "D" | "E" | "F" | "G";

export interface RecordsRow {
  /** Non-name label text (metric, date, word, bigram, domain). Empty when only people are shown. */
  label: string;
  value: string | number;
  participantId?: string;
  targetParticipantId?: string;
}

export interface RecordsMonthRow {
  /** "YYYY-MM" (month precision stays valid under hideDates). */
  month: string;
  label: string;
  value: string | number;
}

export interface RecordsGuessOption {
  id: string;
  /** Empty when participantId carries the label. */
  label: string;
  participantId?: string;
}

/** Guess-before-reveal prompt on big records (FINAL_PLAN §8.2 item 44). */
export interface RecordsGuess {
  question: string;
  options: RecordsGuessOption[];
  correctOptionId: string;
}

export interface RecordsLibraryItem {
  /** 1..46 position from FINAL_PLAN §8.2. */
  num: number;
  code: string;
  group: RecordsGroupCode;
  title: string;
  available: boolean;
  value: string | number;
  participantId?: string;
  targetParticipantId?: string;
  /** Big-number context: percentile, period share or peak-month/author-median comparison (item 46). */
  context?: string;
  detail?: string;
  /** Honest reason when available is false (never fake values). */
  reason?: string;
  /** Key auxiliary facts (max 6). */
  facts?: RecordsRow[];
  /** Top list up to 20 entries (Receipts item 45). */
  rows?: RecordsRow[];
  /** Monthly table up to 12 entries (Receipts item 45). */
  monthly?: RecordsMonthRow[];
  /** Full 7x24 matrix (168 ints) or pair curves (48 ints). */
  grid?: number[];
  guess?: RecordsGuess;
}

export interface RecordsLibrary {
  /** Number of items with available === true (0..46). */
  totalAvailable: number;
  /** Up to 20 unique item `num`s chosen by chat seed from available items. */
  featuredNums: number[];
  /** Exactly 46 items ordered by num 1..46. */
  items: RecordsLibraryItem[];
}

export type SlideData =
  | PrologueData
  | ChapterData
  | RiddleData
  | SpikeDayData
  | WordsData
  | MirrorData
  | FinaleData
  | RecordData;

export type SlideOf<K extends SlideKind, D> = {
  id: string;
  kind: K;
  title: string;
  subtitle?: string;
  data: D;
};

export type DeckSlide =
  | SlideOf<"prologue", PrologueData>
  | SlideOf<"chapter", ChapterData>
  | SlideOf<"riddle", RiddleData>
  | SlideOf<"spikeDay", SpikeDayData>
  | SlideOf<"words", WordsData>
  | SlideOf<"mirror", MirrorData>
  | SlideOf<"finale", FinaleData>
  | SlideOf<"record", RecordData>;

export interface DeckChapter {
  index: number;
  name: string;
  period: { from: PrivacyDate; to: PrivacyDate };
  msgCount: number;
  segmentId: string;
}

export interface DeckSegment {
  id: string;
  index: number;
  durationSec: number;
  slides: DeckSlide[];
}

export interface Deck {
  version: 1;
  mode: ChatKind;
  year: number;
  chatTitle: string | null;
  period: { from: PrivacyDate; to: PrivacyDate };
  privacy: PrivacyToggles;
  participants: DeckParticipant[];
  chapters: DeckChapter[];
  /** 10 segments × 30 s for L1; slides inside a segment are L5 extension. */
  segments: DeckSegment[];
  tracks: DeckTrack[];
  /**
   * Local-only 46-record library (seeded 20 + «Остальная статистика»).
   * Never included in LinkPayload; absent on shared link decks.
   */
  recordsLibrary?: RecordsLibrary;
}
