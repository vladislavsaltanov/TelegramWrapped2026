import type {
  ChapterData,
  ChatKind,
  Deck,
  DeckChapter,
  DeckParticipant,
  DeckSegment,
  DeckSlide,
  DeckTrack,
  FinaleData,
  Fingerprint,
  MirrorCard,
  MirrorData,
  PrivacyToggles,
  PrologueData,
  RecordData,
  RiddleData,
  RiddleKind,
  SpikeDayData,
  WordsData,
} from "@tgwrapped/contracts";
import type { TelegramChatSummary } from "../parser/parseTelegram.ts";
import { sanitizeRecordsLibrary } from "../records/sanitize.ts";
import { createNameScrubber } from "../share/scrub.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import { texts } from "../ui/texts.ts";
import { type DmSceneAggregates, withDmSceneSlides } from "./dmScenes.ts";
import { mapParticipants, yearParticipants } from "./participants.ts";
import { scrubDeckSlidesForHideNames } from "./scrubDeck.ts";
import {
  SEEDED_RIDDLE_EXTRA_IDS,
  selectSeededRiddles,
  splitSeededRiddles,
  TOP_AUTHOR_SLIDE_ID,
} from "./seededRiddles.ts";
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
  /** Selected soundtrack tracks (max 10); mirrored into finale and links. */
  tracks?: readonly DeckTrack[];
  /** Verify toggle: omit typo-of-year local record slide when true. */
  hideTypoOfYear?: boolean;
}

const DEFAULT_PRIVACY: PrivacyToggles = {
  hideNames: false,
  hideQuotes: true,
  hideDates: false,
};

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
  records: Array<{
    code: string;
    label: string;
    value: number | string;
    participantId?: string | null;
  }>,
): DeckSlide {
  const data: RecordData = {
    records: records.map((record) => ({
      code: record.code,
      label: record.label,
      value: record.value,
      participantId: record.participantId ?? null,
    })),
  };
  return {
    id,
    kind: "record",
    title,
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
  // No top-word entry here on purpose: the word of the year is the scratch
  // reveal of the words slide and must not appear in an earlier record.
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
    { code: "topEmoji", label: texts.slides.recordTopEmoji, value: topEmoji },
  ];
}

function makeRiddleSlide(
  id: string,
  riddleKind: RiddleKind,
  data: RiddleData,
): DeckSlide {
  return {
    id,
    kind: "riddle",
    title: texts.slides.riddleKinds[riddleKind],
    data,
  };
}

function makeTopAuthorRecordSlide(
  participants: readonly DeckParticipant[],
  hideNames: boolean,
): DeckSlide | null {
  let topIndex = -1;
  for (let i = 0; i < participants.length; i += 1) {
    const p = participants[i];
    if (!p) continue;
    if (topIndex < 0 || p.msgCount > (participants[topIndex]?.msgCount ?? 0)) {
      topIndex = i;
    }
  }
  const top = topIndex >= 0 ? participants[topIndex] : undefined;
  if (!top || top.msgCount <= 0) return null;
  const label = makeParticipantLabel(top, topIndex, hideNames);
  const total = participants.reduce(
    (sum, p) => sum + Math.max(0, p.msgCount),
    0,
  );
  return makeRecordSlide(TOP_AUTHOR_SLIDE_ID, texts.slides.topAuthorTitle, [
    {
      code: "topAuthor",
      label,
      value: top.msgCount,
      participantId: top.id,
    },
    {
      code: "topAuthorShare",
      label: texts.scenes.shareMessages,
      value: total > 0 ? Math.round((top.msgCount / total) * 100) : 0,
      participantId: top.id,
    },
  ]);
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
    title: texts.slides.mirrorKicker,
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

  const { participants: rawParticipants, idMap } = mapParticipants(
    yearParticipants(summary, year),
    privacy.hideNames,
  );
  const mappedMeId =
    options.meId === undefined || options.meId === null
      ? null
      : (idMap.get(options.meId) ?? null);
  // "Me" leads the deck: the finale collectible and the mirror default to
  // the viewer. In a DM the chat title is the other person's name, so a
  // finale built on participants[0] looked like it was about someone else.
  const participants =
    mappedMeId === null
      ? rawParticipants
      : orderByParticipant(rawParticipants, (p) => p.id, mappedMeId);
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

  const yearAgg = summary.aggregates?.years[String(year)] ?? null;
  // Year-scoped totals: summary.* counts the whole export, which breaks any
  // result.json spanning more than one calendar year.
  const yearMsgCount = yearAgg?.msgCount ?? summary.msgCount;
  const yearActiveDays = yearAgg?.activeDays ?? summary.activeDays;
  const yearParticipantCount =
    yearAgg !== null
      ? Object.values(yearAgg.participants).filter((p) => p.msgCount > 0).length
      : summary.participantCount;

  const firstInYear =
    analysis?.yearFirstMessage !== undefined
      ? analysis.yearFirstMessage
      : (summary.firstMessage ?? null);
  const firstAuthor = firstInYear?.authorId ?? null;
  const firstDay = firstInYear?.day ?? null;
  const prologueData: PrologueData = {
    msgCount: yearMsgCount,
    activeDays: yearActiveDays,
    participantCount: yearParticipantCount,
    firstMessage:
      firstDay === null
        ? null
        : {
            day: privacy.hideDates ? firstDay.slice(0, 7) : firstDay,
            authorId:
              firstAuthor === null ? null : (idMap.get(firstAuthor) ?? null),
          },
    balance:
      summary.chat.kind === "dm" ? (analysis?.prologueBalance ?? null) : null,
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
      msgCount: Math.floor(yearMsgCount / 3),
      segmentId: `s0${[2, 4, 7][index] ?? 2}`,
    };
  });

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
        value: yearMsgCount,
      });
    }
    return batch;
  };

  // Sanitize once, up front: the same clean items feed both the records panel
  // and the record-hero slides built below.
  const recordsLibrary = analysis?.recordsLibrary
    ? sanitizeRecordsLibrary(analysis.recordsLibrary, {
        hideNames: privacy.hideNames,
        hideDates: privacy.hideDates,
        names: hiddenNames,
      })
    : undefined;
  // Honest big-number slides straight from the 46-record library: featured
  // items first, then the rest. One record per slide, never reused.
  const heroOrder: number[] = recordsLibrary
    ? [
        ...recordsLibrary.featuredNums,
        ...recordsLibrary.items.map((item) => item.num),
      ]
    : [];
  const seenHeroNums = new Set<number>();
  let heroCursor = 0;
  const takeLibraryHero = (): { data: RecordData; title: string } | null => {
    if (!recordsLibrary) return null;
    while (heroCursor < heroOrder.length) {
      const num = heroOrder[heroCursor];
      heroCursor += 1;
      if (num === undefined || seenHeroNums.has(num)) continue;
      seenHeroNums.add(num);
      const item = recordsLibrary.items.find((entry) => entry.num === num);
      if (item?.available !== true) continue;
      const label = (item.context ?? "").trim() || item.title;
      return {
        title: item.title,
        data: {
          records: [
            {
              code: `library:${item.num}`,
              label: label.length > 140 ? `${label.slice(0, 139)}…` : label,
              value: item.value,
              participantId: item.participantId ?? null,
            },
          ],
        },
      };
    }
    return null;
  };
  const libraryHeroSlide = (id: string): DeckSlide | null => {
    const hero = takeLibraryHero();
    if (!hero) return null;
    return { id, kind: "record", title: hero.title, data: hero.data };
  };
  // Riddle slots without a riddle stay honest: show a real record instead of
  // re-releasing the six-item pool the chapter records already rotate through.
  const riddleFallbackSlide = (id: string): DeckSlide => {
    const hero = takeLibraryHero();
    if (hero) return makeRecordSlide(id, hero.title, hero.data.records);
    return recordFallback(id);
  };

  const tracks: DeckTrack[] = (options.tracks ?? [])
    .slice(0, 10)
    .map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
    }));
  const seedKey = `${summary.chat.id ?? ""}|${year}`;
  const canShowRiddles =
    analysis !== null &&
    !privacy.hideNames &&
    (summary.chat.kind === "group" || summary.chat.kind === "dm");
  const placement = canShowRiddles
    ? splitSeededRiddles(
        selectSeededRiddles(analysis.riddles, seedKey, 3),
        seedKey,
      )
    : { s03: [], s06: [] };
  const recordFallback = (id: string) =>
    makeRecordSlide(id, texts.slides.recordsKicker, takeRecordBatch());
  // Chapters carry streak/gap records only: the word of the year stays hidden
  // until the scratch reveal on the words slide.
  const chapterRecordPool = [3, 4, 5].map(
    (idx) => recordPool[idx % recordPool.length],
  );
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
            record:
              real.record ??
              (chapterRecordPool[chapterIndex]
                ? { ...chapterRecordPool[chapterIndex], participantId: null }
                : null),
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
            record: chapterRecordPool[chapterIndex]
              ? { ...chapterRecordPool[chapterIndex], participantId: null }
              : null,
            spikeMemory: null,
          };
      return {
        id,
        kind: "chapter",
        title: chapterName,
        data,
      };
    }
    if (slot === "riddle") {
      const chosen = index === 2 ? placement.s03[0] : placement.s06[0];
      const real =
        chosen !== undefined ? (analysis?.riddles[chosen] ?? null) : null;
      if (real && chosen) return makeRiddleSlide(id, chosen, real);
      return riddleFallbackSlide(id);
    }
    if (slot === "spikeDay") {
      const realSpike = analysis?.spikeDay ?? null;
      const rawDay =
        realSpike?.day ?? summary.lastMessageDay ?? `${year}-12-31`;
      const data: SpikeDayData = {
        day: privacy.hideDates ? rawDay.slice(0, 7) : rawDay,
        msgCount:
          realSpike?.msgCount ?? Math.max(0, Math.round(yearMsgCount * 0.1)),
        participantIds: realSpike
          ? realSpike.participantIds
          : participants.slice(0, 3).map((p) => p.id),
        unusualWords: realSpike?.unusualWords ?? [],
        isFallback: realSpike?.isFallback ?? true,
      };
      return {
        id,
        kind: "spikeDay",
        title: realSpike?.isFallback
          ? texts.slides.spikeFallbackKicker
          : texts.slides.spikeKicker,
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
        pairWords:
          summary.chat.kind === "dm" ? (analysis?.pairWords ?? null) : null,
        ...(yoy ? { yoy } : {}),
        ...(analysis?.monthlyTop && analysis.monthlyTop.length > 0
          ? { monthlyTop: analysis.monthlyTop }
          : {}),
      };
      return {
        id,
        kind: "words",
        title: texts.slides.wordsKicker,
        data,
      };
    }
    if (slot === "mirror") {
      return makeMirrorSlide(id, participants, privacy, analysis, mappedMeId);
    }
    if (slot === "finale") {
      const data: FinaleData = {
        summary: [
          { label: texts.slides.messages, value: yearMsgCount },
          { label: texts.slides.activeDays, value: yearActiveDays },
          { label: texts.slides.participants, value: yearParticipantCount },
        ],
        hasTracks: tracks.length > 0,
      };
      return { id, kind: "finale", title: texts.slides.finaleKicker, data };
    }
    return recordFallback(id);
  });

  const rawSegments: DeckSegment[] = slides.map((slide, index) => ({
    id: `s${String(index + 1).padStart(2, "0")}`,
    index,
    durationSec: 30,
    slides: [slide],
  }));

  const dmAgg: DmSceneAggregates | null =
    summary.chat.kind === "dm" && yearAgg !== null
      ? {
          byDay: yearAgg.byDay,
          hourHist: yearAgg.hourHist,
          initiators: Object.fromEntries(
            Object.entries(yearAgg.initiators).flatMap(([rawId, count]) => {
              const mapped = idMap.get(rawId);
              return mapped ? [[mapped, count]] : [];
            }),
          ),
          replyLatency: yearAgg.replyLatency,
          maxStreakDays: yearAgg.maxStreakDays,
        }
      : null;

  const baseDeck: Deck = {
    version: 1,
    mode: summary.chat.kind,
    year,
    chatTitle: privacy.hideNames ? null : summary.chat.name,
    period,
    privacy,
    participants,
    chapters,
    segments: rawSegments,
    tracks,
  };

  const withExtras = withDmSceneSlides(baseDeck, dmAgg);
  const extraBySegment = new Map<number, DeckSlide[]>();
  const addExtra = (segmentIndex: number, slide: DeckSlide | null) => {
    if (!slide) return;
    const list = extraBySegment.get(segmentIndex) ?? [];
    list.push(slide);
    extraBySegment.set(segmentIndex, list);
  };
  addExtra(0, makeTopAuthorRecordSlide(participants, privacy.hideNames));
  const typo = analysis?.typoOfYear ?? null;
  if (typo && !options.hideTypoOfYear) {
    addExtra(
      7,
      makeRecordSlide("s21", texts.typoOfYearTitle, [
        {
          code: "typoOfYear",
          label: typo.typo,
          value: typo.correct,
          participantId: null,
        },
        {
          code: "typoOfYearCount",
          label: texts.typoOfYearRepeatsLabel,
          value: `${typo.repeatCount} / ${typo.correctCount}`,
          participantId: null,
        },
      ]),
    );
  }
  const s03ExtraKind = placement.s03[1];
  const s03Extra =
    s03ExtraKind !== undefined
      ? (analysis?.riddles[s03ExtraKind] ?? null)
      : null;
  if (s03Extra && s03ExtraKind) {
    addExtra(
      2,
      makeRiddleSlide(SEEDED_RIDDLE_EXTRA_IDS.s03, s03ExtraKind, s03Extra),
    );
  }
  const s06ExtraKind = placement.s06[1];
  const s06Extra =
    s06ExtraKind !== undefined
      ? (analysis?.riddles[s06ExtraKind] ?? null)
      : null;
  if (s06Extra && s06ExtraKind) {
    addExtra(
      5,
      makeRiddleSlide(SEEDED_RIDDLE_EXTRA_IDS.s06, s06ExtraKind, s06Extra),
    );
  }
  // Record-hero slides: two more rubrics from the 46-record library, inside
  // the riddle segments so every chapter of the story carries a payoff.
  addExtra(2, libraryHeroSlide("s22"));
  addExtra(5, libraryHeroSlide("s23"));

  const mergedSegments: DeckSegment[] = withExtras.segments.map(
    (segment, segmentIndex) => {
      const extras = extraBySegment.get(segmentIndex) ?? [];
      if (extras.length === 0) return segment;
      const ids = new Set(segment.slides.map((item) => item.id));
      const slides = [...segment.slides];
      for (const extra of extras) {
        if (slides.length >= 5) break;
        if (ids.has(extra.id)) continue;
        ids.add(extra.id);
        slides.push(extra);
      }
      return { ...segment, slides };
    },
  );
  const segments: DeckSegment[] = privacy.hideNames
    ? mergedSegments.map((segment) => ({
        ...segment,
        slides: scrubDeckSlidesForHideNames(segment.slides, hiddenNames),
      }))
    : mergedSegments;
  const finalSlides: DeckSlide[] = segments
    .map((segment) => segment.slides[0])
    .filter((slide): slide is DeckSlide => slide !== undefined);

  const deck: Deck = {
    ...withExtras,
    segments,
    ...(recordsLibrary !== undefined ? { recordsLibrary } : {}),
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
