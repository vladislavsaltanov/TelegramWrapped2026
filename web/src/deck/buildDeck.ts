import type {
  ChapterData,
  ChatKind,
  Deck,
  DeckChapter,
  DeckParticipant,
  DeckSegment,
  DeckSlide,
  FinaleData,
  Fingerprint,
  MirrorCard,
  MirrorData,
  PrivacyToggles,
  PrologueData,
  RecordData,
  RiddleData,
  SpikeDayData,
  WordsData,
} from "@tgwrapped/contracts";
import type { TelegramChatSummary } from "../parser/parseTelegram.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import { texts } from "../ui/texts.ts";
import { mapParticipants } from "./participants.ts";
import { scrubDeckSlidesForHideNames } from "./scrubDeck.ts";

export interface ProbeDeck {
  deck: Deck;
  slide: DeckSlide;
}

export interface BuiltDeck {
  deck: Deck;
  slides: DeckSlide[];
}

const DEFAULT_PRIVACY: PrivacyToggles = {
  hideNames: false,
  hideQuotes: true,
  hideDates: false,
};

const STUB_MARK = "заглушка";

function stubTitle(title: string): string {
  return `${title} — ${STUB_MARK}`;
}

type SlotKind =
  | "prologue"
  | "chapter"
  | "riddle"
  | "spikeDay"
  | "words"
  | "mirror"
  | "finale"
  | "record";

const PLANS: Record<ChatKind, SlotKind[]> = {
  group: [
    "prologue",
    "chapter",
    "riddle",
    "chapter",
    "spikeDay",
    "riddle",
    "chapter",
    "words",
    "mirror",
    "finale",
  ],
  dm: [
    "prologue",
    "chapter",
    "riddle",
    "chapter",
    "spikeDay",
    "riddle",
    "chapter",
    "words",
    "mirror",
    "finale",
  ],
  solo: [
    "prologue",
    "chapter",
    "record",
    "chapter",
    "spikeDay",
    "record",
    "chapter",
    "words",
    "mirror",
    "finale",
  ],
  channel: [
    "prologue",
    "chapter",
    "record",
    "chapter",
    "spikeDay",
    "record",
    "chapter",
    "words",
    "record",
    "finale",
  ],
};

function periodForChapter(
  year: number,
  index: number,
  hideDates: boolean,
): { from: string; to: string } {
  const ranges = [
    ["01-01", "04-30"],
    ["05-01", "08-31"],
    ["09-01", "12-31"],
  ] as const;
  const range = ranges[index] ?? ranges[2];
  const from = `${year}-${range[0]}`;
  const to = `${year}-${range[1]}`;
  return hideDates
    ? { from: from.slice(0, 7), to: to.slice(0, 7) }
    : { from, to };
}

function emptyFingerprint(): Fingerprint {
  return {
    emojiPer100: 0,
    topEmoji: [],
    medianLength: 0,
    parenthesesShare: 0,
    capsShare: 0,
    questionShare: 0,
    voiceShare: 0,
    stickerShare: 0,
    nightShare: 0,
    medianReplySec: null,
    initiatedShare: 0,
  };
}

function makeParticipantLabel(
  participant: DeckParticipant,
  index: number,
  hideNames: boolean,
): string {
  if (hideNames || participant.name === null) {
    return `${texts.slides.person} ${index + 1}`;
  }
  return participant.name;
}

function makeRecordSlide(
  id: string,
  title: string,
  records: Array<{ code: string; label: string; value: number | string }>,
  stub = true,
): DeckSlide {
  const data: RecordData = {
    records: records.map((record) => ({
      ...record,
      participantId: null,
    })),
  };
  return {
    id,
    kind: "record",
    title: stub ? stubTitle(title) : title,
    data,
  };
}

function buildRecordPool(
  summary: TelegramChatSummary,
  yearAgg: {
    msgCount: number;
    activeDays: number;
    maxStreakDays: number;
    longestGapDays: number;
    topWords: Array<{ w: string; c: number }>;
    topEmoji: Array<{ e: string; c: number }>;
  } | null,
): Array<{ code: string; label: string; value: number | string }> {
  const topWord = yearAgg?.topWords[0]?.w ?? texts.slides.emptyValue;
  const topEmoji = yearAgg?.topEmoji[0]?.e ?? texts.slides.emptyValue;
  return [
    {
      code: "messages",
      label: texts.slides.recordMessages,
      value: yearAgg?.msgCount ?? summary.msgCount,
    },
    {
      code: "activeDays",
      label: texts.slides.recordActiveDays,
      value: yearAgg?.activeDays ?? summary.activeDays,
    },
    {
      code: "participants",
      label: texts.slides.recordParticipants,
      value: summary.participantCount,
    },
    {
      code: "longestStreak",
      label: texts.slides.recordLongestStreak,
      value: yearAgg?.maxStreakDays ?? 0,
    },
    {
      code: "longestGap",
      label: texts.slides.recordLongestGap,
      value: Math.round((yearAgg?.longestGapDays ?? 0) * 10) / 10,
    },
    { code: "topWord", label: texts.slides.recordTopWord, value: topWord },
    { code: "topEmoji", label: texts.slides.recordTopEmoji, value: topEmoji },
  ];
}

function makeRiddleOrRecord(
  id: string,
  riddle: "crownWord" | "nightOwl",
  mode: ChatKind,
  participants: DeckParticipant[],
  hideNames: boolean,
  analysis: DeckAnalysis | null,
  fallbackSlide: DeckSlide | null = null,
): DeckSlide {
  const real = analysis?.riddles[riddle] ?? null;
  if (real && !hideNames) {
    return {
      id,
      kind: "riddle",
      title: texts.slides.riddleKinds[riddle],
      data: real,
    };
  }
  if (fallbackSlide !== null) {
    return fallbackSlide;
  }
  if (participants.length < 2) {
    return makeRecordSlide(id, texts.slides.recordsKicker, [
      { code: `fallback-${id}`, label: texts.slides.recordKicker, value: 0 },
    ]);
  }
  const count = mode === "dm" ? 2 : Math.min(4, participants.length);
  const options = participants.slice(0, count).map((participant, index) => ({
    id: participant.id,
    label: makeParticipantLabel(participant, index, hideNames),
  }));
  const correct = options[0];
  const correctLabel = correct?.label ?? texts.slides.unknownPerson;
  const correctId = correct?.id ?? participants[0]?.id ?? "p1";
  const data: RiddleData = {
    riddle,
    question: texts.slides.riddleKinds[riddle],
    options,
    correctOptionId: correctId,
    reveal: `${texts.slides.riddleAnswer}: ${correctLabel}`,
    detail: { placeholder: true },
    revealAfterSec: 15,
  };
  return {
    id,
    kind: "riddle",
    title: stubTitle(texts.slides.riddleKinds[riddle]),
    data,
  };
}

function makeMirrorSlide(
  id: string,
  participants: DeckParticipant[],
  privacy: PrivacyToggles,
  analysis: DeckAnalysis | null,
): DeckSlide {
  if (analysis?.mirror) {
    const mirror = analysis.mirror;
    const data: MirrorData = {
      selectable: privacy.hideNames ? false : mirror.selectable,
      participants: privacy.hideNames
        ? mirror.participants.map((participant) => ({
            ...participant,
            name: null,
          }))
        : mirror.participants,
      cards: mirror.cards,
      pairRoles: mirror.pairRoles,
      ...(mirror.emotions === undefined ? {} : { emotions: mirror.emotions }),
    };
    return {
      id,
      kind: "mirror",
      title: texts.slides.mirrorKicker,
      data,
    };
  }
  const cards: MirrorCard[] = participants.map((participant) => ({
    participantId: participant.id,
    superpower: null,
    fastestReplyToId: null,
    became: null,
    favoriteWords: null,
    fingerprint: emptyFingerprint(),
    axes: [],
    type: {
      code: "companion",
      label: texts.slides.conditionalType,
      evidence: [],
    },
    twinId: null,
  }));
  const data: MirrorData = {
    selectable: !privacy.hideNames,
    participants,
    cards,
    pairRoles: null,
  };
  return {
    id,
    kind: "mirror",
    title: stubTitle(texts.slides.mirrorKicker),
    data,
  };
}

/** Skeleton 10-segment deck with placeholder data; filled by later streams. */
export function buildDeck(
  summary: TelegramChatSummary,
  privacy: PrivacyToggles = DEFAULT_PRIVACY,
  analysis: DeckAnalysis | null = null,
): BuiltDeck {
  const year =
    analysis?.year ??
    (summary.lastMessageDay
      ? Number(summary.lastMessageDay.slice(0, 4))
      : 2026);
  const from = summary.firstMessageDay ?? `${year}-01-01`;
  const to = summary.lastMessageDay ?? `${year}-12-31`;
  const period = {
    from: privacy.hideDates ? from.slice(0, 7) : from,
    to: privacy.hideDates ? to.slice(0, 7) : to,
  };

  const { participants, idMap } = mapParticipants(
    summary.participants,
    privacy.hideNames,
  );

  const firstAuthor = summary.firstMessage?.authorId ?? null;
  const firstDay = summary.firstMessage?.day ?? null;
  const prologueData: PrologueData = {
    msgCount: summary.msgCount,
    activeDays: summary.activeDays,
    participantCount: summary.participantCount,
    firstMessage:
      firstDay === null
        ? null
        : {
            day: privacy.hideDates ? firstDay.slice(0, 7) : firstDay,
            authorId:
              firstAuthor === null ? null : (idMap.get(firstAuthor) ?? null),
          },
    balance: null,
  };

  const realChapters = analysis?.chapters.chapters ?? null;
  const hasRealChapters = realChapters !== null && realChapters.length === 3;
  const chapters: DeckChapter[] = [0, 1, 2].map((index) => {
    const real = hasRealChapters ? realChapters[index] : undefined;
    if (real) {
      return {
        index,
        name: real.name,
        period: privacy.hideDates
          ? {
              from: real.period.from.slice(0, 7),
              to: real.period.to.slice(0, 7),
            }
          : real.period,
        msgCount: real.msgCount,
        segmentId: `s0${[2, 4, 7][index] ?? 2}`,
      };
    }
    const chapterPeriod = periodForChapter(year, index, privacy.hideDates);
    const name = `${texts.slides.chapterKicker} ${texts.slides.roman[index] ?? index + 1}`;
    return {
      index,
      name,
      period: chapterPeriod,
      msgCount: Math.floor(summary.msgCount / 3),
      segmentId: `s0${[2, 4, 7][index] ?? 2}`,
    };
  });

  const yearAgg = summary.aggregates?.years[String(year)] ?? null;
  const recordPool = buildRecordPool(summary, yearAgg);
  let recordCursor = 0;
  const takeRecordBatch = (): Array<{
    code: string;
    label: string;
    value: number | string;
  }> => {
    const batch: Array<{
      code: string;
      label: string;
      value: number | string;
    }> = [];
    while (batch.length < 3 && recordCursor < recordPool.length) {
      const item = recordPool[recordCursor];
      if (item) batch.push(item);
      recordCursor += 1;
    }
    if (batch.length === 0) {
      batch.push({
        code: "messages",
        label: texts.slides.recordMessages,
        value: summary.msgCount,
      });
    }
    return batch;
  };

  const plan = PLANS[summary.chat.kind] ?? PLANS.group;
  let chapterCursor = 0;
  const slides: DeckSlide[] = plan.map((slot, index) => {
    const id = `s${String(index + 1).padStart(2, "0")}`;
    if (slot === "prologue") {
      return {
        id,
        kind: "prologue",
        title: texts.slides.prologueTitle,
        subtitle: String(year),
        data: prologueData,
      };
    }
    if (slot === "chapter") {
      const chapterIndex = chapterCursor;
      chapterCursor += 1;
      const real = hasRealChapters ? realChapters[chapterIndex] : undefined;
      const chapter = chapters[chapterIndex] ?? chapters[2];
      const rawPeriod = real?.period ?? periodForChapter(year, 2, false);
      const chapterPeriod = privacy.hideDates
        ? { from: rawPeriod.from.slice(0, 7), to: rawPeriod.to.slice(0, 7) }
        : rawPeriod;
      let spikeMemory: ChapterData["spikeMemory"] = null;
      const secondSpike = analysis?.spikeDay.secondSpike;
      if (
        secondSpike?.day &&
        secondSpike.day >= rawPeriod.from &&
        secondSpike.day <= rawPeriod.to
      ) {
        spikeMemory = {
          day: privacy.hideDates
            ? secondSpike.day.slice(0, 7)
            : secondSpike.day,
          msgCount: secondSpike.msgCount,
        };
      }
      const data: ChapterData = real
        ? {
            chapterIndex,
            name: real.name,
            period: chapterPeriod,
            msgCount: real.msgCount,
            topParticipantId: real.topParticipantId,
            topWords: real.topWords,
            record: real.record,
            spikeMemory,
          }
        : {
            chapterIndex,
            name: chapter?.name ?? texts.slides.chapterKicker,
            period:
              chapter?.period ?? periodForChapter(year, 2, privacy.hideDates),
            msgCount: chapter?.msgCount ?? 0,
            topParticipantId: participants[0]?.id ?? null,
            topWords: [],
            record: null,
            spikeMemory: null,
          };
      return {
        id,
        kind: "chapter",
        title: real ? real.name : stubTitle(data.name),
        data,
      };
    }
    if (slot === "riddle") {
      const fallback =
        analysis === null
          ? null
          : makeRecordSlide(
              id,
              texts.slides.recordsKicker,
              takeRecordBatch(),
              false,
            );
      return makeRiddleOrRecord(
        id,
        index === 2 ? "crownWord" : "nightOwl",
        summary.chat.kind,
        participants,
        privacy.hideNames,
        analysis,
        fallback,
      );
    }
    if (slot === "spikeDay") {
      const realSpike = analysis?.spikeDay ?? null;
      const rawDay =
        realSpike?.day ?? summary.lastMessageDay ?? `${year}-12-31`;
      const data: SpikeDayData = {
        day: privacy.hideDates ? rawDay.slice(0, 7) : rawDay,
        msgCount:
          realSpike?.msgCount ??
          Math.max(0, Math.round(summary.msgCount * 0.1)),
        participantIds: realSpike
          ? realSpike.participantIds
          : participants.slice(0, 3).map((p) => p.id),
        unusualWords: realSpike?.unusualWords ?? [],
        isFallback: realSpike?.isFallback ?? true,
      };
      return {
        id,
        kind: "spikeDay",
        title: realSpike
          ? realSpike.isFallback
            ? texts.slides.spikeFallbackKicker
            : texts.slides.spikeKicker
          : stubTitle(texts.slides.spikeFallbackKicker),
        data,
      };
    }
    if (slot === "words") {
      const data: WordsData = {
        topWords: (yearAgg?.topWords ?? []).slice(0, 100),
        born: analysis?.wordLifecycle.born ?? [],
        died: analysis?.wordLifecycle.died ?? [],
        thenNow: analysis?.thenNow ?? null,
        tilt: analysis?.tilt.summary ?? null,
        pairWords: null,
      };
      return {
        id,
        kind: "words",
        title: analysis
          ? texts.slides.wordsKicker
          : stubTitle(texts.slides.wordsKicker),
        data,
      };
    }
    if (slot === "mirror") {
      return makeMirrorSlide(id, participants, privacy, analysis);
    }
    if (slot === "finale") {
      const data: FinaleData = {
        summary: [
          { label: texts.slides.messages, value: summary.msgCount },
          { label: texts.slides.activeDays, value: summary.activeDays },
          { label: texts.slides.participants, value: summary.participantCount },
        ],
        hasTracks: false,
      };
      return { id, kind: "finale", title: texts.slides.finaleKicker, data };
    }
    return analysis
      ? makeRecordSlide(
          id,
          texts.slides.recordsKicker,
          takeRecordBatch(),
          false,
        )
      : makeRecordSlide(id, texts.slides.recordsKicker, [
          {
            code: `placeholder-${id}`,
            label: `${texts.slides.recordKicker} ${index + 1}`,
            value: 0,
          },
        ]);
  });

  const finalSlides = privacy.hideNames
    ? scrubDeckSlidesForHideNames(
        slides,
        summary.participants.map((participant) => participant.name),
      )
    : slides;
  const segments: DeckSegment[] = finalSlides.map((slide, index) => ({
    id: `s${String(index + 1).padStart(2, "0")}`,
    index,
    durationSec: 30,
    slides: [slide],
  }));

  const deck: Deck = {
    version: 1,
    mode: summary.chat.kind,
    year,
    chatTitle: privacy.hideNames ? null : summary.chat.name,
    period,
    privacy,
    participants,
    chapters,
    segments,
    tracks: [],
  };

  return { deck, slides: finalSlides };
}

/** Minimal single-slide deck kept for the original vertical-slice test. */
export function buildProbeDeck(
  summary: TelegramChatSummary,
  privacy: PrivacyToggles = DEFAULT_PRIVACY,
): ProbeDeck {
  const year = summary.lastMessageDay
    ? Number(summary.lastMessageDay.slice(0, 4))
    : 2026;
  const from = summary.firstMessageDay ?? `${year}-01-01`;
  const to = summary.lastMessageDay ?? `${year}-12-31`;

  const top = summary.participants.slice(0, 50);
  const idMap = new Map<string, string>();
  const participants: DeckParticipant[] = top.map((participant, index) => {
    const id = `p${index + 1}`;
    idMap.set(participant.id, id);
    return {
      id,
      name: privacy.hideNames ? null : participant.name,
      msgCount: participant.msgCount,
    };
  });

  const firstAuthor = summary.firstMessage?.authorId ?? null;
  const firstDay = summary.firstMessage?.day ?? null;
  const data: PrologueData = {
    msgCount: summary.msgCount,
    activeDays: summary.activeDays,
    participantCount: summary.participantCount,
    firstMessage:
      firstDay === null
        ? null
        : {
            day: privacy.hideDates ? firstDay.slice(0, 7) : firstDay,
            authorId:
              firstAuthor === null ? null : (idMap.get(firstAuthor) ?? null),
          },
    balance: null,
  };

  const slide: DeckSlide = {
    id: "s01",
    kind: "prologue",
    title: texts.slides.prologueTitle,
    subtitle: String(year),
    data,
  };

  const deck: Deck = {
    version: 1,
    mode: summary.chat.kind,
    year,
    chatTitle: privacy.hideNames ? null : summary.chat.name,
    period: {
      from: privacy.hideDates ? from.slice(0, 7) : from,
      to: privacy.hideDates ? to.slice(0, 7) : to,
    },
    privacy,
    participants,
    chapters: [],
    segments: [
      {
        id: "s01",
        index: 0,
        durationSec: 30,
        slides: [slide],
      },
    ],
    tracks: [],
  };

  return { deck, slide };
}
