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
  /** 3–4 options. */
  options: RiddleOption[];
  correctOptionId: string;
  /** Text reveal; never raw chat message quotes. */
  reveal: string;
  detail: Record<string, string | number | boolean | null>;
  revealAfterSec: number;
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
}

export interface WordsData {
  topWords: WordCount[];
  thenNow: { before: WindowSnapshot; after: WindowSnapshot } | null;
  tilt: TiltSummary | null;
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
  topWords: WordCount[];
}

export interface MirrorAxis {
  code: string;
  value: number;
}

export interface MirrorCard {
  participantId: string;
  superpower: { code: SuperpowerCode; label: string; evidence: number };
  fastestReplyToId: string | null;
  became: { before: MirrorWindow; after: MirrorWindow } | null;
  fingerprint: Fingerprint;
  axes: MirrorAxis[];
  type: { code: PsychotypeCode; label: string; evidence: MirrorAxis[] };
  twinId: string | null;
}

export interface PairRole {
  participantId: string;
  role: string;
  evidence: string;
}

export interface MirrorData {
  selectable: boolean;
  /** No more than 50 most active participants. */
  participants: DeckParticipant[];
  cards: MirrorCard[];
  /** Only for DM. */
  pairRoles: PairRole[] | null;
}

export interface FinaleData {
  summary: Array<{ label: string; value: string | number }>;
  hasTracks: boolean;
}

export interface RecordData {
  records: RecordFact[];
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
}
