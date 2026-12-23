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
import { createNameScrubber } from "../share/scrub.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import { texts } from "../ui/texts.ts";
import { mapParticipants } from "./participants.ts";
import { scrubDeckSlidesForHideNames } from "./scrubDeck.ts";
import { buildComparison } from "./yoy.ts";

export interface ProbeDeck {
  deck: Deck;
  slide: DeckSlide;
}

export interface BuiltDeck {
  deck: Deck;
  slides: DeckSlide[];
}

export interface BuildDeckOptions {
  /** Verified chapter names by chapter index. */
  chapters?: readonly { index: number; name: string }[];
  /** Verified calendar period; takes precedence over summary first/last days. */
  period?: { year?: number; from: string; to: string };
  /** Raw participant id chosen as "you"; its mirror card goes first. */
  meId?: string | null;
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

function orderByParticipant<T>(
  items: readonly T[],
  getId: (item: T) => string,
  meId: string | null,
): T[] {
  if (meId === null) return [...items];
  const index = items.findIndex((item) => getId(item) === meId);
  if (index <= 0) return [...items];
  const first = items[index] as T;
  return [first, ...items.slice(0, index), ...items.slice(index + 1)];
}

function makeMirrorSlide(
  id: string,
  participants: DeckParticipant[],
  privacy: PrivacyToggles,
  analysis: DeckAnalysis | null,
  meId: string | null,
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
      cards: orderByParticipant(
        mirror.cards,
        (card) => card.participantId,
        meId,
      ),
      pairRoles:
        mirror.pairRoles === null
          ? null
          : orderByParticipant(
              mirror.pairRoles,
              (role) => role.participantId,
              meId,
            ),
      ...(mirror.emotions === undefined ? {} : { emotions: mirror.emotions }),
    };
    return {
      id,
      kind: "mirror",
      title: texts.slides.mirrorKicker,
      data,
    };
  }
  const cards: MirrorCard[] = orderByParticipant(
    participants.map((participant) => ({
      participantId: participant.id,
      superpower: null,
      fastestReplyToId: null,
      became: null,
      favoriteWords: null,
      fingerprint: emptyFingerprint(),
      axes: [],
      type: {
        code: "companion" as const,
        label: texts.slides.conditionalType,
        evidence: [],
      },
      twinId: null,
    })),
    (card) => card.participantId,
    meId,
  );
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
  options: BuildDeckOptions = {},
): BuiltDeck {
  const year =
    analysis?.year ??
    options.period?.year ??
    (summary.lastMessageDay
      ? Number(summary.lastMessageDay.slice(0, 4))
      : 2026);
  const rawFrom =
    options.period?.from ?? summary.firstMessageDay ?? `${year}-01-01`;
  const rawTo = options.period?.to ?? summary.lastMessageDay ?? `${year}-12-31`;
  const period = {
    from: privacy.hideDates ? rawFrom.slice(0, 7) : rawFrom,
    to: privacy.hideDates ? rawTo.slice(0, 7) : rawTo,
  };

  const { participants, idMap } = mapParticipants(
    summary.participants,
    privacy.hideNames,
  );
  const mappedMeId =
    options.meId === undefined || options.meId === null
      ? null
      : (idMap.get(options.meId) ?? null);
  const chapterNames = new Map(
    (options.chapters ?? []).map((chapter) => [chapter.index, chapter.name]),
  );
  const hiddenNames = [
    ...summary.participants.map((participant) => participant.name),
    summary.chat.name,
  ];
  const scrubber = privacy.hideNames ? createNameScrubber(hiddenNames) : null;
  const chapterFallback = (index: number) =>
    `${texts.slides.chapterKicker} ${texts.slides.roman[index] ?? index + 1}`;
  const scrubChapterName = (name: string, fallback: string): string =>
    scrubber ? scrubber.scrub(name, fallback) : name;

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
      const name = scrubChapterName(
        chapterNames.get(index) ?? real.name,
        chapterFallback(index),
      );
      return {
        index,
        name,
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
    const defaultName = chapterFallback(index);
    const name = scrubChapterName(
      chapterNames.get(index) ?? defaultName,
      defaultName,
    );
    return {
      index,
      name,
      period: chapterPeriod,
      msgCount: Math.floor(summary.msgCount / 3),
      segmentId: `s0${[2, 4, 7][index] ?? 2}`,
    };
  });

  const yearAgg = summary.aggregates?.years[String(year)] ?? null;
  const rawNameById = new Map(
    summary.participants.map((participant) => [
      participant.id,
      participant.name,
    ]),
  );
  const yoyNames: Array<string | null | undefined> = summary.aggregates
    ? Object.keys(yearAgg?.participants ?? {}).map(
        (id) => rawNameById.get(id) ?? null,
      )
    : [];
  if (privacy.hideNames) {
    for (const participant of summary.participants) {
      if (typeof participant.name === "string") {
        yoyNames.push(participant.name);
      }
    }
    if (typeof summary.chat.name === "string") {
      yoyNames.push(summary.chat.name);
    }
  }
  const yoy = summary.aggregates
    ? buildComparison(summary.aggregates, {
        year,
        hideNames: privacy.hideNames,
        names: yoyNames,
      })
    : null;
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
      const chapterName = chapter?.name ?? texts.slides.chapterKicker;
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
            name: chapterName,
            period: chapterPeriod,
            msgCount: real.msgCount,
            topParticipantId: real.topParticipantId,
            topWords: real.topWords,
            record: real.record,
            spikeMemory,
          }
        : {
            chapterIndex,
            name: chapterName,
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
        title: real ? chapterName : stubTitle(chapterName),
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
        ...(yoy ? { yoy } : {}),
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
      return makeMirrorSlide(id, participants, privacy, analysis, mappedMeId);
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
    ? scrubDeckSlidesForHideNames(slides, hiddenNames)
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
