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
import { type DmSceneAggregates, withDmSceneSlides } from "../deck/dmScenes.ts";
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
        "Первое «дедлайн» в этом году — Вера, 2026-01-02. Повторов за год: 87.",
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
        confidenceNote: "примерно, по поведению в чате",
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

function makeDmSlides(): DeckSlide[] {
  const dmParticipants: DeckParticipant[] = [
    { id: "p1", name: "Аня", msgCount: 8420 },
    { id: "p2", name: "Миша", msgCount: 7180 },
  ];
  const dmChapters: DeckChapter[] = [
    {
      index: 0,
      name: "Зима вдвоём",
      period: { from: "2026-01-01", to: "2026-04-30" },
      msgCount: 5100,
      segmentId: "s02",
    },
    {
      index: 1,
      name: "Летние ночи",
      period: { from: "2026-05-01", to: "2026-08-31" },
      msgCount: 5600,
      segmentId: "s04",
    },
    {
      index: 2,
      name: "Осень без тишины",
      period: { from: "2026-09-01", to: "2026-12-31" },
      msgCount: 4900,
      segmentId: "s07",
    },
  ];
  const [winter, summer, autumn] = dmChapters;
  if (!winter || !summer || !autumn) throw new Error("DM chapters incomplete");
  const prologue: DeckSlide = {
    id: "s01",
    kind: "prologue",
    title: texts.slides.prologueTitle,
    subtitle: "2026",
    data: {
      msgCount: 15600,
      activeDays: 329,
      participantCount: 2,
      firstMessage: { day: "2026-01-01", authorId: "p1" },
      balance: [
        { participantId: "p1", msgShare: 0.54, wordShare: 0.52 },
        { participantId: "p2", msgShare: 0.46, wordShare: 0.48 },
      ],
    },
  };
  const chapterOne: DeckSlide = {
    id: "s02",
    kind: "chapter",
    title: winter.name,
    data: makeChapterData(
      winter,
      "p1",
      [
        { w: "потом", c: 148 },
        { w: "давай", c: 121 },
        { w: "смешно", c: 94 },
        { w: "знаешь", c: 77 },
      ],
      {
        code: "longestStreak",
        label: texts.slides.recordLongestStreak,
        value: 47,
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
      question: "Кто первым написал «ты спишь?» в этом году?",
      options: [
        { id: "p1", label: "Аня" },
        { id: "p2", label: "Миша" },
      ],
      correctOptionId: "p1",
      reveal:
        "Аня спросила это 2 января. Потом фраза звучала ещё 46 раз — и почти всегда после полуночи.",
      detail: { day: "2026-01-02", repeats: 46, authorId: "p1" },
      revealAfterSec: 15,
    },
  };
  const chapterTwo: DeckSlide = {
    id: "s04",
    kind: "chapter",
    title: summer.name,
    data: makeChapterData(
      summer,
      "p2",
      [
        { w: "потом", c: 163 },
        { w: "давай", c: 139 },
        { w: "завтра", c: 112 },
        { w: "домой", c: 58 },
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
      participantIds: ["p1", "p2"],
      unusualWords: [
        { w: "потом", c: 14 },
        { w: "давай", c: 11 },
        { w: "завтра", c: 9 },
      ],
      isFallback: false,
    },
  };
  const nightRiddle: DeckSlide = {
    id: "s06",
    kind: "riddle",
    title: texts.slides.riddleKinds.nightOwl,
    data: {
      riddle: "nightOwl",
      question: "Кто чаще был в сети в 3 ночи?",
      options: [
        { id: "p1", label: "Аня" },
        { id: "p2", label: "Миша" },
      ],
      correctOptionId: "p2",
      reveal: "Миша — 34 ночи. В чате в это время было 412 сообщений.",
      detail: { nights: 34, messages: 412, authorId: "p2" },
      revealAfterSec: 15,
    },
  };
  const chapterThree: DeckSlide = {
    id: "s07",
    kind: "chapter",
    title: autumn.name,
    data: makeChapterData(
      autumn,
      "p1",
      [
        { w: "смешно", c: 151 },
        { w: "домой", c: 104 },
        { w: "давай", c: 92 },
        { w: "потом", c: 86 },
      ],
      {
        code: "topEmoji",
        label: texts.slides.recordTopEmoji,
        value: "🥰",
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
        { w: "потом", c: 418 },
        { w: "давай", c: 356 },
        { w: "смешно", c: 287 },
        { w: "знаешь", c: 241 },
        { w: "домой", c: 198 },
      ],
      born: [
        { w: "началось", c: 64 },
        { w: "вдвоём", c: 52 },
        { w: "суббота", c: 38 },
      ],
      died: [
        { w: "ага", c: 22 },
        { w: "ладно", c: 17 },
      ],
      thenNow: {
        before: {
          peakHour: 21,
          medianLength: 34,
          topEmoji: [
            { e: "😂", c: 420 },
            { e: "🥲", c: 180 },
          ],
          topWords: [
            { w: "привет", c: 120 },
            { w: "как", c: 96 },
          ],
          activePeople: 2,
        },
        after: {
          peakHour: 23,
          medianLength: 41,
          topEmoji: [
            { e: "🥰", c: 310 },
            { e: "😂", c: 140 },
          ],
          topWords: [
            { w: "потом", c: 88 },
            { w: "давай", c: 74 },
          ],
          activePeople: 2,
        },
      },
      tilt: {
        code: "smalltalk",
        label: "Тёплый",
        share: 0.62,
        signs: ["потом", "давай", "смешно"],
        confidenceNote: "По словам и времени ответа",
      },
      pairWords: {
        shared: [
          { w: "потом", c: 212 },
          { w: "давай", c: 178 },
          { w: "домой", c: 96 },
          { w: "кофе", c: 54 },
        ],
        personal: [
          {
            participantId: "p1",
            words: [
              { w: "смешно", c: 141 },
              { w: "знаешь", c: 118 },
            ],
          },
          {
            participantId: "p2",
            words: [
              { w: "завтра", c: 133 },
              { w: "ладно", c: 91 },
            ],
          },
        ],
      },
    },
  };
  const mirror: DeckSlide = {
    id: "s09",
    kind: "mirror",
    title: texts.slides.mirrorKicker,
    data: {
      selectable: true,
      participants: dmParticipants.map((participant) => ({ ...participant })),
      cards: [
        {
          participantId: "p1",
          superpower: {
            code: "initiator",
            label: "Заводит разговор",
            evidence: 0.63,
          },
          fastestReplyToId: "p2",
          became: {
            before: {
              medianLength: 26,
              peakHour: 21,
              topEmoji: [{ e: "😂", c: 90 }],
              newWord: "привет",
            },
            after: {
              medianLength: 41,
              peakHour: 23,
              topEmoji: [{ e: "🥰", c: 140 }],
              newWord: "началось",
            },
          },
          favoriteWords: [
            { w: "смешно", c: 141 },
            { w: "знаешь", c: 118 },
            { w: "потом", c: 96 },
          ],
          fingerprint: makeFingerprint({
            emojiPer100: 4.8,
            medianLength: 41,
            medianReplySec: 74,
            initiatedShare: 0.63,
          }),
          axes: [
            { code: "initiative", value: 0.63 },
            { code: "replySpeed", value: 0.71 },
            { code: "volume", value: 0.54 },
            { code: "night", value: 0.32 },
            { code: "regularity", value: 0.66 },
            { code: "expressiveness", value: 0.7 },
            { code: "focus", value: 0.58 },
          ],
          type: {
            code: "instigator",
            label: "Заводила",
            evidence: [{ code: "initiative", value: 0.63 }],
          },
          twinId: null,
        },
        {
          participantId: "p2",
          superpower: {
            code: "night",
            label: "Ночной собеседник",
            evidence: 0.58,
          },
          fastestReplyToId: "p1",
          became: null,
          favoriteWords: [
            { w: "завтра", c: 133 },
            { w: "ладно", c: 91 },
            { w: "домой", c: 77 },
          ],
          fingerprint: makeFingerprint({
            emojiPer100: 2.6,
            topEmoji: [
              { e: "🥰", c: 130 },
              { e: "😂", c: 90 },
            ],
            medianLength: 37,
            nightShare: 0.41,
            medianReplySec: 188,
            initiatedShare: 0.37,
          }),
          axes: [
            { code: "initiative", value: 0.37 },
            { code: "replySpeed", value: 0.48 },
            { code: "volume", value: 0.46 },
            { code: "night", value: 0.82 },
            { code: "regularity", value: 0.61 },
            { code: "expressiveness", value: 0.32 },
            { code: "focus", value: 0.69 },
          ],
          type: {
            code: "owl",
            label: "Сова",
            evidence: [{ code: "night", value: 0.82 }],
          },
          twinId: null,
        },
      ],
      pairRoles: [
        {
          participantId: "p1",
          role: "Заводит разговор",
          evidence: "Начинает 63% диалогов",
        },
        {
          participantId: "p2",
          role: "Держит ночной ритм",
          evidence: "41% сообщений после полуночи",
        },
      ],
    },
  };
  const finale: DeckSlide = {
    id: "s10",
    kind: "finale",
    title: texts.slides.finaleKicker,
    data: {
      summary: [
        { label: texts.slides.messages, value: 15600 },
        { label: texts.slides.activeDays, value: 329 },
        { label: texts.slides.participants, value: 2 },
        { label: texts.slides.topWord, value: "потом" },
      ],
      hasTracks: false,
    },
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

/** Детерминированная синтетика DM-агрегатов, согласованная с главами демо (15 600 сообщений). */
function buildDemoDmSceneAggregates(): DmSceneAggregates {
  // Realistic seasonal profile: warm holidays, quiet early spring, summer rise, peak late autumn.
  const monthCurve = [
    1.25, 0.85, 0.72, 0.9, 1.05, 1.38, 1.48, 1.15, 0.78, 1.08, 1.35, 1.62,
  ];
  const weights = Array.from({ length: 365 }, (_, day) => {
    const date = new Date(Date.UTC(2026, 0, 1 + day));
    const m = monthCurve[date.getUTCMonth()] ?? 1;
    // Create realistic quiet weekends/gaps so longest streak feels authentic (~47 days).
    const gap =
      (day >= 45 && day <= 46) ||
      (day >= 92 && day <= 94) ||
      (day >= 145 && day <= 146) ||
      (day >= 200 && day <= 201) ||
      (day >= 248 && day <= 249) ||
      (day >= 302 && day <= 303);
    if (gap) return { day, w: 0 };
    const wave =
      0.85 + 0.35 * Math.sin(day * 0.71) + 0.22 * Math.cos(day * 0.23);
    return { day, w: Math.max(0.18, m * wave) };
  });
  const byDay: Record<string, number> = {};
  // Главы демо: янв–апр (120 дн.), май–авг (123 дн.), сен–дек (122 дн.).
  const ranges: Array<[number, number, number]> = [
    [0, 120, 5100],
    [120, 243, 5600],
    [243, 365, 4900],
  ];
  for (const [from, to, target] of ranges) {
    const slice = weights.slice(from, to);
    const sumW = slice.reduce((sum, item) => sum + item.w, 0);
    const exact = slice.map((item) => (item.w / sumW) * target);
    const floors = exact.map(Math.floor);
    let remainder = target - floors.reduce((sum, v) => sum + v, 0);
    const order = exact
      .map((value, idx) => ({ idx, frac: value - Math.floor(value) }))
      .filter((entry) => (slice[entry.idx]?.w ?? 0) > 0)
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < order.length && remainder > 0; i += 1, remainder -= 1) {
      const idx = order[i]?.idx ?? 0;
      floors[idx] = (floors[idx] ?? 0) + 1;
    }
    slice.forEach((item, i) => {
      const date = new Date(Date.UTC(2026, 0, 1 + item.day));
      const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(date.getUTCDate()).padStart(2, "0");
      byDay[`${mm}-${dd}`] = floors[i] ?? 0;
    });
  }
  let maxStreakDays = 0;
  let run = 0;
  for (const value of Object.values(byDay)) {
    run = value > 0 ? run + 1 : 0;
    if (run > maxStreakDays) maxStreakDays = run;
  }
  // 24 часа, сумма = 15 600 (вечерний подъём к 22:00, тихое утро 05:00–08:00).
  const rawHours = [
    520, 610, 540, 360, 210, 160, 140, 180, 310, 460, 520, 610, 680, 640, 590,
    570, 620, 710, 860, 980, 1150, 1240, 1160, 880,
  ];
  const rawSum = rawHours.reduce((a, b) => a + b, 0);
  const hourHist = rawHours.map((v) => Math.round((v / rawSum) * 15600));
  return {
    byDay,
    hourHist,
    maxStreakDays,
  };
}

/** Deterministic synthetic demo deck for a personal chat (DM). */
export function buildDemoDmDeck(): Deck {
  const slides = makeDmSlides();
  const segments: DeckSegment[] = slides.map((slide, index) => ({
    id: `s${String(index + 1).padStart(2, "0")}`,
    index,
    durationSec: 30,
    slides: [slide],
  }));
  const participants: DeckParticipant[] = [
    { id: "p1", name: "Аня", msgCount: 8420 },
    { id: "p2", name: "Миша", msgCount: 7180 },
  ];
  const base: Deck = {
    version: 1,
    mode: "dm",
    year: 2026,
    chatTitle: "Аня и Миша",
    period: { from: "2026-01-01", to: "2026-12-31" },
    privacy: { hideNames: false, hideQuotes: true, hideDates: false },
    participants,
    chapters: [
      {
        index: 0,
        name: "Зима вдвоём",
        period: { from: "2026-01-01", to: "2026-04-30" },
        msgCount: 5100,
        segmentId: "s02",
      },
      {
        index: 1,
        name: "Летние ночи",
        period: { from: "2026-05-01", to: "2026-08-31" },
        msgCount: 5600,
        segmentId: "s04",
      },
      {
        index: 2,
        name: "Осень без тишины",
        period: { from: "2026-09-01", to: "2026-12-31" },
        msgCount: 4900,
        segmentId: "s07",
      },
    ],
    segments,
    tracks: [],
  };
  return withDmSceneSlides(base, buildDemoDmSceneAggregates());
}
