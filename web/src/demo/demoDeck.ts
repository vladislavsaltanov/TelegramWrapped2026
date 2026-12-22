import type {
  ChapterData,
  Deck,
  DeckChapter,
  DeckParticipant,
  DeckSegment,
  DeckSlide,
  FinaleData,
  Fingerprint,
  MirrorCard,
  MirrorData,
  PrologueData,
  RecordFact,
  RiddleData,
  SpikeDayData,
  WordCount,
  WordsData,
} from "@tgwrapped/contracts";
import { texts } from "../ui/texts.ts";

const DEMO_PARTICIPANTS: readonly DeckParticipant[] = [
  { id: "p1", name: "Аня", msgCount: 4820 },
  { id: "p2", name: "Борис", msgCount: 3915 },
  { id: "p3", name: "Вера", msgCount: 3104 },
  { id: "p4", name: "Гоша", msgCount: 2261 },
];

const DEMO_CHAPTERS: readonly DeckChapter[] = [
  {
    index: 0,
    name: "Зимний штаб",
    period: { from: "2026-01-01", to: "2026-04-30" },
    msgCount: 4100,
    segmentId: "s02",
  },
  {
    index: 1,
    name: "Дачный сезон",
    period: { from: "2026-05-01", to: "2026-08-31" },
    msgCount: 5200,
    segmentId: "s04",
  },
  {
    index: 2,
    name: "Осенний марафон",
    period: { from: "2026-09-01", to: "2026-12-31" },
    msgCount: 4800,
    segmentId: "s07",
  },
];

function makeFingerprint(overrides: Partial<Fingerprint>): Fingerprint {
  return {
    emojiPer100: 4.2,
    topEmoji: [
      { e: "😂", c: 420 },
      { e: "🔥", c: 180 },
      { e: "🙌", c: 96 },
    ],
    medianLength: 38,
    parenthesesShare: 0.18,
    capsShare: 0.04,
    questionShare: 0.11,
    voiceShare: 0.06,
    stickerShare: 0.09,
    nightShare: 0.14,
    medianReplySec: 95,
    initiatedShare: 0.31,
    ...overrides,
  };
}

function makeChapterData(
  chapter: DeckChapter,
  topParticipantId: string,
  topWords: WordCount[],
  record: RecordFact | null,
  spikeMemory: ChapterData["spikeMemory"],
): ChapterData {
  return {
    chapterIndex: chapter.index,
    name: chapter.name,
    period: { ...chapter.period },
    msgCount: chapter.msgCount,
    topParticipantId,
    topWords,
    record,
    spikeMemory,
  };
}

function makeMirrorCards(): MirrorCard[] {
  return [
    {
      participantId: "p1",
      superpower: { code: "initiator", label: "Зажигалка", evidence: 0.62 },
      fastestReplyToId: "p2",
      became: {
        before: {
          medianLength: 28,
          peakHour: 20,
          topEmoji: [
            { e: "😂", c: 140 },
            { e: "👍", c: 60 },
          ],
          newWord: "созвон",
        },
        after: {
          medianLength: 44,
          peakHour: 22,
          topEmoji: [
            { e: "🔥", c: 190 },
            { e: "🙌", c: 84 },
          ],
          newWord: "релиз",
        },
      },
      favoriteWords: [
        { w: "норм", c: 418 },
        { w: "кофе", c: 356 },
        { w: "созвон", c: 241 },
        { w: "выходные", c: 198 },
      ],
      fingerprint: makeFingerprint({
        emojiPer100: 5.1,
        medianLength: 41,
        medianReplySec: 74,
        initiatedShare: 0.42,
        nightShare: 0.12,
      }),
      axes: [
        { code: "initiative", value: 0.72 },
        { code: "speed", value: 0.58 },
        { code: "volume", value: 0.81 },
        { code: "night", value: 0.35 },
        { code: "regularity", value: 0.66 },
        { code: "expressiveness", value: 0.61 },
        { code: "focus", value: 0.54 },
      ],
      type: {
        code: "instigator",
        label: "Заводила",
        evidence: [
          { code: "initiative", value: 0.72 },
          { code: "volume", value: 0.81 },
        ],
      },
      twinId: "p3",
    },
    {
      participantId: "p2",
      superpower: { code: "night", label: "Ночной дозор", evidence: 0.41 },
      fastestReplyToId: "p1",
      became: null,
      favoriteWords: [
        { w: "дедлайн", c: 287 },
        { w: "кофе", c: 201 },
        { w: "завтра", c: 164 },
      ],
      fingerprint: makeFingerprint({
        emojiPer100: 2.3,
        topEmoji: [
          { e: "🤔", c: 130 },
          { e: "🔥", c: 90 },
          { e: "😅", c: 55 },
        ],
        medianLength: 52,
        parenthesesShare: 0.09,
        capsShare: 0.02,
        questionShare: 0.16,
        voiceShare: 0.11,
        stickerShare: 0.04,
        nightShare: 0.38,
        medianReplySec: 188,
        initiatedShare: 0.22,
      }),
      axes: [
        { code: "initiative", value: 0.38 },
        { code: "speed", value: 0.31 },
        { code: "volume", value: 0.63 },
        { code: "night", value: 0.88 },
        { code: "regularity", value: 0.57 },
        { code: "expressiveness", value: 0.29 },
        { code: "focus", value: 0.71 },
      ],
      type: {
        code: "owl",
        label: "Сова",
        evidence: [
          { code: "night", value: 0.88 },
          { code: "regularity", value: 0.57 },
        ],
      },
      twinId: null,
    },
    {
      participantId: "p3",
      superpower: {
        code: "longMessages",
        label: "Летописец",
        evidence: 0.33,
      },
      fastestReplyToId: "p4",
      became: null,
      favoriteWords: [
        { w: "выходные", c: 198 },
        { w: "кофе", c: 142 },
        { w: "созвон", c: 118 },
      ],
      fingerprint: makeFingerprint({
        emojiPer100: 3.4,
        topEmoji: [
          { e: "🙌", c: 120 },
          { e: "😂", c: 95 },
          { e: "📌", c: 40 },
        ],
        medianLength: 68,
        parenthesesShare: 0.24,
        capsShare: 0.03,
        questionShare: 0.14,
        voiceShare: 0.08,
        stickerShare: 0.06,
        nightShare: 0.09,
        medianReplySec: 142,
        initiatedShare: 0.27,
      }),
      axes: [
        { code: "initiative", value: 0.44 },
        { code: "speed", value: 0.49 },
        { code: "volume", value: 0.74 },
        { code: "night", value: 0.22 },
        { code: "regularity", value: 0.78 },
        { code: "expressiveness", value: 0.42 },
        { code: "focus", value: 0.68 },
      ],
      type: {
        code: "archivist",
        label: "Архивариус",
        evidence: [
          { code: "regularity", value: 0.78 },
          { code: "volume", value: 0.74 },
        ],
      },
      twinId: "p1",
    },
    {
      participantId: "p4",
      superpower: {
        code: "emoji",
        label: "Эмодзи-художник",
        evidence: 0.57,
      },
      fastestReplyToId: "p3",
      became: null,
      favoriteWords: [
        { w: "смешно", c: 176 },
        { w: "норм", c: 154 },
        { w: "кофе", c: 88 },
      ],
      fingerprint: makeFingerprint({
        emojiPer100: 8.6,
        topEmoji: [
          { e: "😂", c: 420 },
          { e: "🤣", c: 210 },
          { e: "🔥", c: 150 },
        ],
        medianLength: 24,
        parenthesesShare: 0.31,
        capsShare: 0.07,
        questionShare: 0.08,
        voiceShare: 0.03,
        stickerShare: 0.17,
        nightShare: 0.11,
        medianReplySec: 61,
        initiatedShare: 0.18,
      }),
      axes: [
        { code: "initiative", value: 0.34 },
        { code: "speed", value: 0.69 },
        { code: "volume", value: 0.42 },
        { code: "night", value: 0.28 },
        { code: "regularity", value: 0.45 },
        { code: "expressiveness", value: 0.92 },
        { code: "focus", value: 0.39 },
      ],
      type: {
        code: "memeologist",
        label: "Мемолог",
        evidence: [
          { code: "expressiveness", value: 0.92 },
          { code: "speed", value: 0.69 },
        ],
      },
      twinId: null,
    },
  ];
}

function makeSlides(): DeckSlide[] {
  const [winter, summer, autumn] = DEMO_CHAPTERS;
  if (!winter || !summer || !autumn) {
    throw new Error("demo chapters are incomplete");
  }

  const prologue: DeckSlide = {
    id: "s01",
    kind: "prologue",
    title: texts.slides.prologueTitle,
    subtitle: "2026",
    data: {
      msgCount: 14100,
      activeDays: 312,
      participantCount: 4,
      firstMessage: { day: "2026-01-01", authorId: "p1" },
      balance: null,
    } satisfies PrologueData,
  };

  const chapterOne: DeckSlide = {
    id: "s02",
    kind: "chapter",
    title: winter.name,
    data: makeChapterData(
      winter,
      "p1",
      [
        { w: "норм", c: 148 },
        { w: "кофе", c: 121 },
        { w: "созвон", c: 94 },
        { w: "дедлайн", c: 77 },
      ],
      {
        code: "longestStreak",
        label: texts.slides.recordLongestStreak,
        value: 21,
        participantId: null,
      },
      { day: "2026-02-14", msgCount: 118 },
    ),
  };

  const crownRiddle: DeckSlide = {
    id: "s03",
    kind: "riddle",
    title: texts.slides.riddleKinds.crownWord,
    data: {
      riddle: "crownWord",
      question: "Кто первым в этом году сказал «дедлайн»?",
      options: [
        { id: "p1", label: "Аня" },
        { id: "p2", label: "Борис" },
        { id: "p3", label: "Вера" },
        { id: "p4", label: "Гоша" },
      ],
      correctOptionId: "p3",
      reveal:
        "«дедлайн» первым(ой) сказала Вера 2026-01-02. Потом это слово повторили 87 раз(а). В этой истории чата.",
      detail: {
        word: "дедлайн",
        day: "2026-01-02",
        repeats: 87,
        authorId: "p3",
      },
      revealAfterSec: 15,
    } satisfies RiddleData,
  };

  const chapterTwo: DeckSlide = {
    id: "s04",
    kind: "chapter",
    title: summer.name,
    data: makeChapterData(
      summer,
      "p2",
      [
        { w: "кофе", c: 163 },
        { w: "выходные", c: 139 },
        { w: "норм", c: 112 },
        { w: "гроза", c: 58 },
      ],
      {
        code: "longestGap",
        label: texts.slides.recordLongestGap,
        value: 4,
        participantId: null,
      },
      null,
    ),
  };

  const spikeDay: DeckSlide = {
    id: "s05",
    kind: "spikeDay",
    title: texts.slides.spikeKicker,
    data: {
      day: "2026-07-18",
      msgCount: 236,
      participantIds: ["p1", "p2", "p3", "p4"],
      unusualWords: [
        { w: "гроза", c: 14 },
        { w: "шашлык", c: 11 },
        { w: "салют", c: 9 },
      ],
      isFallback: false,
    } satisfies SpikeDayData,
  };

  const nightRiddle: DeckSlide = {
    id: "s06",
    kind: "riddle",
    title: texts.slides.riddleKinds.nightOwl,
    data: {
      riddle: "nightOwl",
      question: "Кто был здесь в 3 ночи?",
      options: [
        { id: "p1", label: "Аня" },
        { id: "p2", label: "Борис" },
        { id: "p3", label: "Вера" },
        { id: "p4", label: "Гоша" },
      ],
      correctOptionId: "p2",
      reveal: "Борис — 34 ночей и 412 сообщений с полуночи до пяти утра.",
      detail: { nights: 34, messages: 412, authorId: "p2" },
      revealAfterSec: 15,
    } satisfies RiddleData,
  };

  const chapterThree: DeckSlide = {
    id: "s07",
    kind: "chapter",
    title: autumn.name,
    data: makeChapterData(
      autumn,
      "p3",
      [
        { w: "дедлайн", c: 151 },
        { w: "релиз", c: 104 },
        { w: "кофе", c: 92 },
        { w: "созвон", c: 86 },
      ],
      {
        code: "topEmoji",
        label: texts.slides.recordTopEmoji,
        value: "🔥",
        participantId: null,
      },
      { day: "2026-10-03", msgCount: 142 },
    ),
  };

  const words: DeckSlide = {
    id: "s08",
    kind: "words",
    title: texts.slides.wordsKicker,
    data: {
      topWords: [
        { w: "норм", c: 418 },
        { w: "кофе", c: 356 },
        { w: "дедлайн", c: 287 },
        { w: "созвон", c: 241 },
        { w: "выходные", c: 198 },
      ],
      born: [
        { w: "нейронка", c: 64 },
        { w: "вайб", c: 52 },
        { w: "релиз", c: 38 },
      ],
      died: [
        { w: "зум", c: 22 },
        { w: "коворкинг", c: 17 },
      ],
      thenNow: {
        before: {
          peakHour: 21,
          medianLength: 34,
          topEmoji: [
            { e: "😂", c: 420 },
            { e: "🔥", c: 180 },
          ],
          topWords: [
            { w: "норм", c: 120 },
            { w: "кофе", c: 96 },
          ],
          activePeople: 4,
        },
        after: {
          peakHour: 23,
          medianLength: 41,
          topEmoji: [
            { e: "🔥", c: 310 },
            { e: "🙌", c: 140 },
          ],
          topWords: [
            { w: "дедлайн", c: 88 },
            { w: "релиз", c: 74 },
          ],
          activePeople: 4,
        },
      },
      tilt: {
        code: "friendly",
        label: "Дружеский",
        share: 0.46,
        signs: ["кофе", "выходные", "созвон"],
        confidenceNote: "на глаз алгоритма",
      },
      pairWords: null,
    } satisfies WordsData,
  };

  const mirror: DeckSlide = {
    id: "s09",
    kind: "mirror",
    title: texts.slides.mirrorKicker,
    data: {
      selectable: true,
      participants: DEMO_PARTICIPANTS.map((participant) => ({
        ...participant,
      })),
      cards: makeMirrorCards(),
      pairRoles: null,
    } satisfies MirrorData,
  };

  const finale: DeckSlide = {
    id: "s10",
    kind: "finale",
    title: texts.slides.finaleKicker,
    data: {
      summary: [
        { label: texts.slides.messages, value: 14100 },
        { label: texts.slides.activeDays, value: 312 },
        { label: texts.slides.participants, value: 4 },
        { label: texts.slides.topWord, value: "кофе" },
      ],
      hasTracks: false,
    } satisfies FinaleData,
  };

  return [
    prologue,
    chapterOne,
    crownRiddle,
    chapterTwo,
    spikeDay,
    nightRiddle,
    chapterThree,
    words,
    mirror,
    finale,
  ];
}

/** Deterministic synthetic demo deck: 10 segments × 30 s, group mode. */
export function buildDemoDeck(): Deck {
  const slides = makeSlides();
  const segments: DeckSegment[] = slides.map((slide, index) => ({
    id: `s${String(index + 1).padStart(2, "0")}`,
    index,
    durationSec: 30,
    slides: [slide],
  }));

  return {
    version: 1,
    mode: "group",
    year: 2026,
    chatTitle: "Демо-чат «Пятница»",
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants: DEMO_PARTICIPANTS.map((participant) => ({ ...participant })),
    chapters: DEMO_CHAPTERS.map((chapter) => ({
      ...chapter,
      period: { ...chapter.period },
    })),
    segments,
    tracks: [],
  };
}
