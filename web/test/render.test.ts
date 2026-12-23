import type {
  DeckSlide,
  EmotionsData,
  Fingerprint,
  MirrorCard,
  RecordFact,
  WordCount,
} from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import * as exportPng from "../src/render/exportPng.ts";
import { ensureFontsLoaded } from "../src/render/fonts.ts";
import {
  CANONICAL_HEIGHT,
  CANONICAL_WIDTH,
  type RenderAssets,
  renderSlide,
  slideToText,
  T_END,
} from "../src/render/renderSlide.ts";

interface RecordedCall {
  method: string;
  args: unknown[];
  font?: string;
  fillStyle?: string;
  textAlign?: string;
}

class FakeContext {
  fillStyle: unknown = "#000";
  strokeStyle: unknown = "#000";
  font = '16px "Onest"';
  textAlign: CanvasTextAlign = "start";
  textBaseline: CanvasTextBaseline = "alphabetic";
  globalAlpha = 1;
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  lineJoin: CanvasLineJoin = "miter";
  calls: RecordedCall[] = [];
  texts: string[] = [];
  fonts = new Set<string>();

  save(): void {
    this.calls.push({ method: "save", args: [] });
  }

  restore(): void {
    this.calls.push({ method: "restore", args: [] });
  }

  beginPath(): void {
    this.calls.push({ method: "beginPath", args: [] });
  }

  closePath(): void {
    this.calls.push({ method: "closePath", args: [] });
  }

  moveTo(x: number, y: number): void {
    this.calls.push({ method: "moveTo", args: [x, y] });
  }

  lineTo(x: number, y: number): void {
    this.calls.push({ method: "lineTo", args: [x, y] });
  }

  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.calls.push({ method: "arcTo", args: [x1, y1, x2, y2, radius] });
  }

  arc(x: number, y: number, radius: number, start: number, end: number): void {
    this.calls.push({ method: "arc", args: [x, y, radius, start, end] });
  }

  fill(): void {
    this.calls.push({
      method: "fill",
      args: [],
      fillStyle: String(this.fillStyle),
    });
  }

  stroke(): void {
    this.calls.push({
      method: "stroke",
      args: [],
      fillStyle: String(this.strokeStyle),
    });
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    this.calls.push({
      method: "fillRect",
      args: [x, y, width, height],
      fillStyle: String(this.fillStyle),
    });
  }

  fillText(text: string, x: number, y: number): void {
    this.texts.push(text);
    this.fonts.add(this.font);
    this.calls.push({
      method: "fillText",
      args: [text, x, y],
      font: this.font,
      fillStyle: String(this.fillStyle),
      textAlign: this.textAlign,
    });
  }

  measureText(text: string): TextMetrics {
    const match = /(\d+(?:\.\d+)?)px/.exec(this.font);
    const size = match?.[1] === undefined ? 16 : Number(match[1]);
    const width = Math.max(1, [...text].length * size * 0.52);
    return { width } as TextMetrics;
  }

  createLinearGradient(): CanvasGradient {
    return {
      addColorStop: () => undefined,
    } as unknown as CanvasGradient;
  }

  drawn(): string {
    return this.texts.join(" ");
  }
}

const ASSETS: RenderAssets = { width: 1080, height: 1920 };

function render(
  slide: DeckSlide,
  t = 0,
  assets: RenderAssets = ASSETS,
): FakeContext {
  const fake = new FakeContext();
  renderSlide(fake as unknown as CanvasRenderingContext2D, slide, assets, t);
  return fake;
}

function words(...pairs: Array<[string, number]>): WordCount[] {
  return pairs.map(([w, c]) => ({ w, c }));
}

function fingerprint(overrides: Partial<Fingerprint> = {}): Fingerprint {
  return {
    emojiPer100: 14.2,
    topEmoji: [{ e: "😂", c: 50 }],
    medianLength: 36,
    parenthesesShare: 0.22,
    capsShare: 0.05,
    questionShare: 0.18,
    voiceShare: 0.07,
    stickerShare: 0.12,
    nightShare: 0.31,
    medianReplySec: 95,
    initiatedShare: 0.58,
    ...overrides,
  };
}

/* ---------- fixtures ---------- */

const prologueFull: Extract<DeckSlide, { kind: "prologue" }> = {
  id: "s01",
  kind: "prologue",
  title: "С чего начался год",
  subtitle: "2026",
  data: {
    msgCount: 12345,
    activeDays: 210,
    participantCount: 4,
    firstMessage: { day: "2026-01-02", authorId: "p1" },
    balance: [
      { participantId: "p1", msgShare: 0.55, wordShare: 0.6 },
      { participantId: "p2", msgShare: 0.45, wordShare: 0.4 },
    ],
  },
};

const prologueMinimal: Extract<DeckSlide, { kind: "prologue" }> = {
  id: "s01",
  kind: "prologue",
  title: "С чего начался год",
  data: {
    msgCount: 0,
    activeDays: 0,
    participantCount: 0,
    firstMessage: null,
    balance: null,
  },
};

const chapterFull: Extract<DeckSlide, { kind: "chapter" }> = {
  id: "s02",
  kind: "chapter",
  title: "Переезд и новые планы",
  data: {
    chapterIndex: 1,
    name: "Переезд и новые планы",
    period: { from: "2026-04-01", to: "2026-07-15" },
    msgCount: 4210,
    topParticipantId: "p2",
    topWords: words(
      ["переезд", 42],
      ["билеты", 30],
      ["коробки", 24],
      ["аренда", 19],
      ["кухня", 15],
      ["ключи", 12],
    ),
    record: {
      code: "longestStreak",
      label: "Самая длинная серия дней",
      value: "38 дней",
      participantId: "p2",
    },
    spikeMemory: { day: "2026-05-09", msgCount: 312 },
  },
};

const chapterMinimal: Extract<DeckSlide, { kind: "chapter" }> = {
  id: "s02",
  kind: "chapter",
  title: "Тихая глава",
  data: {
    chapterIndex: 0,
    name: "Тихая глава",
    period: { from: "2026-01", to: "2026-03" },
    msgCount: 0,
    topParticipantId: null,
    topWords: [],
    record: null,
    spikeMemory: null,
  },
};

const riddleFull: Extract<DeckSlide, { kind: "riddle" }> = {
  id: "s03",
  kind: "riddle",
  title: "Нулевой пациент",
  data: {
    riddle: "crownWord",
    question: "Кто сказал слово вайб первым?",
    options: [
      { id: "o1", label: "Аня" },
      { id: "o2", label: "Борис" },
      { id: "o3", label: "Вика" },
    ],
    correctOptionId: "o2",
    reveal: "Борис сказал его 12 марта, потом слово повторили 47 раз.",
    detail: {
      author: "Борис",
      firstDay: "2026-03-12",
      repeats: 47,
      ignored: null,
    },
    revealAfterSec: 15,
  },
};

const riddleDm: Extract<DeckSlide, { kind: "riddle" }> = {
  id: "s03",
  kind: "riddle",
  title: "Кто был здесь в 3 ночи",
  data: {
    riddle: "nightOwl",
    question: "Кто писал в три ночи?",
    options: [
      { id: "a", label: "Ты" },
      { id: "b", label: "Собеседник" },
    ],
    correctOptionId: "a",
    reveal: "Ты написал 84 ночных сообщения.",
    detail: { nights: 19 },
    revealAfterSec: 20,
  },
};

const spikeFull: Extract<DeckSlide, { kind: "spikeDay" }> = {
  id: "s05",
  kind: "spikeDay",
  title: "День, когда всё взорвалось",
  data: {
    day: "2026-09-14",
    msgCount: 1840,
    participantIds: ["p1", "p2", "p3", "p4"],
    unusualWords: words(["зачет", 48], ["дедлайн", 37], ["кофе", 21]),
    isFallback: false,
  },
};

const spikeMinimal: Extract<DeckSlide, { kind: "spikeDay" }> = {
  id: "s05",
  kind: "spikeDay",
  title: "Самый шумный день",
  data: {
    day: "2026-03",
    msgCount: 55,
    participantIds: [],
    unusualWords: [],
    isFallback: true,
  },
};

const emotionsCard: EmotionsData = {
  sampleSize: 800,
  note: "по обезличенной выборке",
  labels: [
    { label: "радость", value: 0.5 },
    { label: "нейтрально", value: 0.3 },
  ],
};

const emotionsSlide: EmotionsData = {
  sampleSize: 900,
  note: "по обезличенной выборке",
  labels: [
    { label: "тепло", value: 0.6 },
    { label: "спокойствие", value: 0.25 },
  ],
};

const wordsFull: Extract<DeckSlide, { kind: "words" }> = {
  id: "s08",
  kind: "words",
  title: "Слова года",
  subtitle: "2026",
  data: {
    topWords: words(
      ["вайб", 90],
      ["катка", 72],
      ["дедлайн", 65],
      ["кофе", 51],
      ["мем", 44],
      ["лаба", 39],
    ),
    born: words(["вайб", 90], ["краш", 18], ["зумер", 17]),
    died: words(["хайп", 22], ["челлендж", 16]),
    thenNow: {
      before: {
        peakHour: 23,
        medianLength: 34,
        topEmoji: [{ e: "😂", c: 120 }],
        topWords: words(["привет", 40]),
        activePeople: 12,
      },
      after: {
        peakHour: 10,
        medianLength: 52,
        topEmoji: [{ e: "🔥", c: 80 }],
        topWords: words(["созвон", 30]),
        activePeople: 18,
      },
    },
    tilt: {
      code: "work",
      label: "Рабочий",
      share: 0.42,
      signs: ["созвон", "дедлайн"],
      confidenceNote: "на глаз алгоритма",
    },
    yoy: {
      windowLabel: "по состоянию на 21 декабря",
      footnote: "зависит от сохранившейся истории",
      anomalyNote: "в прошлом году история могла быть сохранена не полностью",
      cards: [
        {
          code: "volume",
          title: "Объём",
          rows: [
            {
              label: "Сообщений",
              current: "12 345",
              previous: "9 000",
              delta: "+37%",
            },
          ],
        },
        {
          code: "chronotype",
          title: "Когда пишете",
          rows: [
            {
              label: "Час пика",
              current: "23:00",
              previous: "21:00",
              delta: "+2 ч",
            },
          ],
        },
        {
          code: "words",
          title: "Слова",
          rows: [{ label: "Новых", current: "12", previous: "8", delta: "+4" }],
        },
      ],
    },
    pairWords: {
      shared: words(["привет", 50], ["кофе", 30], ["катка", 25]),
      personal: [
        {
          participantId: "p1",
          words: words(["дедлайн", 20], ["созвон", 18]),
        },
        { participantId: "p2", words: words(["мем", 15]) },
      ],
    },
  },
};

const wordsMinimal: Extract<DeckSlide, { kind: "words" }> = {
  id: "s08",
  kind: "words",
  title: "Слова года",
  data: {
    topWords: [],
    born: [],
    died: [],
    thenNow: null,
    tilt: null,
    pairWords: null,
  },
};

const wordsEmptyYoy: Extract<DeckSlide, { kind: "words" }> = {
  id: "s08",
  kind: "words",
  title: "Слова года",
  data: {
    topWords: words(["вайб", 10]),
    born: [],
    died: [],
    thenNow: null,
    tilt: null,
    yoy: {
      windowLabel: "2025",
      footnote: "зависит от сохранившейся истории",
      cards: [],
    },
    pairWords: null,
  },
};

const mirrorCardFull: MirrorCard = {
  participantId: "p1",
  superpower: { code: "initiator", label: "Зажигалка", evidence: 0.68 },
  fastestReplyToId: "p2",
  became: {
    before: {
      medianLength: 28,
      peakHour: 22,
      topEmoji: [{ e: "😅", c: 9 }],
      newWord: "лаба",
    },
    after: {
      medianLength: 44,
      peakHour: 9,
      topEmoji: [{ e: "🚀", c: 12 }],
      newWord: "релиз",
    },
  },
  favoriteWords: words(
    ["вайб", 40],
    ["катка", 32],
    ["кофе", 21],
    ["мем", 18],
    ["лаба", 12],
  ),
  fingerprint: fingerprint(),
  axes: [
    { code: "initiative", value: 0.8 },
    { code: "speed", value: 0.6 },
    { code: "volume", value: 0.45 },
    { code: "night", value: 0.3 },
    { code: "regularity", value: 0.7 },
    { code: "expressiveness", value: 0.5 },
    { code: "focus", value: 0.4 },
  ],
  type: {
    code: "instigator",
    label: "Заводила",
    evidence: [
      { code: "initiative", value: 0.8 },
      { code: "speed", value: 0.6 },
    ],
  },
  twinId: "p3",
  emotions: emotionsCard,
};

const mirrorFull: Extract<DeckSlide, { kind: "mirror" }> = {
  id: "s09",
  kind: "mirror",
  title: "Зеркало",
  data: {
    selectable: true,
    participants: [
      { id: "p1", name: "Аня", msgCount: 500 },
      { id: "p2", name: null, msgCount: 300 },
      { id: "p3", name: "Вика", msgCount: 120 },
    ],
    cards: [mirrorCardFull],
    pairRoles: [
      {
        participantId: "p1",
        role: "Инициатор",
        evidence: "начинает 58% разговоров",
      },
      {
        participantId: "p2",
        role: "Отвечающий",
        evidence: "медиана ответа 3 мин",
      },
    ],
    emotions: emotionsSlide,
  },
};

const mirrorCardMinimal: MirrorCard = {
  participantId: "p1",
  superpower: null,
  fastestReplyToId: null,
  became: null,
  favoriteWords: null,
  fingerprint: fingerprint({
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
  }),
  axes: [],
  type: { code: "companion", label: "Собеседник", evidence: [] },
  twinId: null,
};

const mirrorHidden: Extract<DeckSlide, { kind: "mirror" }> = {
  id: "s09",
  kind: "mirror",
  title: "Зеркало",
  data: {
    selectable: false,
    participants: [{ id: "p1", name: null, msgCount: 100 }],
    cards: [mirrorCardMinimal],
    pairRoles: null,
  },
};

const mirrorEmpty: Extract<DeckSlide, { kind: "mirror" }> = {
  id: "s09",
  kind: "mirror",
  title: "Зеркало",
  data: {
    selectable: true,
    participants: [],
    cards: [],
    pairRoles: null,
  },
};

const finaleFull: Extract<DeckSlide, { kind: "finale" }> = {
  id: "s10",
  kind: "finale",
  title: "Год в одном экране",
  data: {
    summary: [
      { label: "Сообщений", value: 12345 },
      { label: "Активных дней", value: 210 },
      { label: "Слов", value: "1,2 млн" },
      { label: "Любимый час", value: "23:00" },
    ],
    hasTracks: true,
  },
};

const finaleMinimal: Extract<DeckSlide, { kind: "finale" }> = {
  id: "s10",
  kind: "finale",
  title: "Финал",
  data: { summary: [], hasTracks: false },
};

const recordFact: RecordFact = {
  code: "longestStreak",
  label: "Самая длинная серия",
  value: "38 дней",
  participantId: "p2",
};

const recordFull: Extract<DeckSlide, { kind: "record" }> = {
  id: "s06",
  kind: "record",
  title: "Рекорды года",
  data: {
    records: [
      recordFact,
      {
        code: "loudestDay",
        label: "Самый шумный день",
        value: 1840,
        participantId: null,
      },
    ],
  },
};

const recordMinimal: Extract<DeckSlide, { kind: "record" }> = {
  id: "s06",
  kind: "record",
  title: "Рекорды года",
  data: { records: [] },
};

const allSlides: DeckSlide[] = [
  prologueFull,
  chapterFull,
  riddleFull,
  riddleDm,
  spikeFull,
  wordsFull,
  mirrorFull,
  finaleFull,
  recordFull,
];

const minimalSlides: DeckSlide[] = [
  prologueMinimal,
  chapterMinimal,
  spikeMinimal,
  wordsMinimal,
  wordsEmptyYoy,
  mirrorHidden,
  mirrorEmpty,
  finaleMinimal,
  recordMinimal,
];

/* ---------- tests ---------- */

describe("renderSlide", () => {
  it("exposes canonical size constants and export helpers", () => {
    expect(CANONICAL_WIDTH).toBe(1080);
    expect(CANONICAL_HEIGHT).toBe(1920);
    expect(T_END).toBe(1);
    expect(typeof exportPng.slideToPng).toBe("function");
    expect(typeof exportPng.downloadBlob).toBe("function");
    expect(typeof ensureFontsLoaded).toBe("function");
  });

  it("renders every slide kind without throwing, draws background, text and shapes with Onest", () => {
    for (const slide of allSlides) {
      for (const t of [0, 0.5, T_END]) {
        const ctx = render(slide, t);
        const background = ctx.calls.find(
          (call) =>
            call.method === "fillRect" &&
            call.args[0] === 0 &&
            call.args[1] === 0 &&
            call.args[2] === 1080 &&
            call.args[3] === 1920,
        );
        expect(background, `${slide.kind} background`).toBeDefined();
        expect(ctx.texts.length, `${slide.kind} text`).toBeGreaterThan(0);
        const textCalls = ctx.calls.filter(
          (call) => call.method === "fillText",
        );
        expect(textCalls.length).toBeGreaterThan(0);
        for (const call of textCalls) {
          expect(call.font ?? "").toMatch(/"Onest"|"Unbounded"/);
        }
        expect(ctx.calls.some((call) => call.method === "fill")).toBe(true);
      }
    }
  });

  it("uses provided assets dimensions for the background", () => {
    const ctx = render(prologueFull, 0, { width: 540, height: 960 });
    expect(
      ctx.calls.some(
        (call) =>
          call.method === "fillRect" &&
          call.args[0] === 0 &&
          call.args[1] === 0 &&
          call.args[2] === 540 &&
          call.args[3] === 960,
      ),
    ).toBe(true);
  });

  it("renders prologue facts and DM balance", () => {
    const ctx = render(prologueFull);
    const drawn = ctx.drawn();
    expect(drawn).toContain("12345");
    expect(drawn).toContain("210");
    expect(drawn).toContain("2026-01-02");
    expect(drawn).toContain("Баланс пары");
    expect(drawn).toContain("Человек 1");
    expect(drawn).toContain("55%");
    expect(drawn).toContain("60%");
    expect(drawn.toUpperCase()).toContain("ПРОЛОГ");
  });

  it("renders chapter number, period, words, record and spike memory", () => {
    const ctx = render(chapterFull);
    const drawn = ctx.drawn();
    expect(drawn.toUpperCase()).toContain("ГЛАВА II");
    expect(drawn).toContain("Переезд и новые планы");
    expect(drawn).toContain("2026-04-01 — 2026-07-15");
    expect(drawn).toContain("4210");
    expect(drawn).toContain("переезд");
    expect(drawn).toContain("Самая длинная серия дней");
    expect(drawn).toContain("38 дней");
    expect(drawn).toContain("2026-05-09");
    expect(drawn).toContain("312");
  });

  it("switches riddle from question/options to revealed state by t and revealAfterSec", () => {
    const hidden = render(riddleFull, 0);
    const hiddenAtPoint4 = render(riddleFull, 0.4);
    const revealedAtThreshold = render(riddleFull, 0.5);
    const revealedAtEnd = render(riddleFull, T_END);
    const revealedOnNaN = render(riddleFull, Number.NaN);

    for (const ctx of [hidden, hiddenAtPoint4]) {
      const drawn = ctx.drawn();
      expect(drawn).toContain("Кто сказал слово вайб первым?");
      expect(drawn).toContain("Аня");
      expect(drawn).toContain("Борис");
      expect(drawn).toContain("Вика");
      expect(drawn).toContain("Ответ откроется через");
      expect(drawn).not.toContain("потом слово повторили");
      expect(
        ctx.calls.some(
          (call) =>
            call.method === "fill" &&
            call.fillStyle === "rgba(143,227,200,0.18)",
        ),
      ).toBe(false);
    }

    for (const ctx of [revealedAtThreshold, revealedAtEnd, revealedOnNaN]) {
      const drawn = ctx.drawn();
      expect(drawn).toContain("потом слово повторили");
      expect(drawn.toUpperCase()).toContain("ВЕРНО");
      expect(drawn).toContain("Борис");
      expect(drawn).not.toContain("Ответ откроется через");
      expect(
        ctx.calls.some(
          (call) =>
            call.method === "fill" &&
            call.fillStyle === "rgba(143,227,200,0.18)",
        ),
      ).toBe(true);
    }
  });

  it("renders DM riddle with exactly two options", () => {
    const ctx = render(riddleDm, T_END);
    const drawn = ctx.drawn();
    expect(drawn).toContain("Кто писал в три ночи?");
    expect(drawn).toContain("Ты");
    expect(drawn).toContain("Собеседник");
    expect(drawn).toContain("Ты написал 84 ночных сообщения");
  });

  it("renders spike day facts and fallback variant", () => {
    const ctx = render(spikeFull);
    const drawn = ctx.drawn();
    expect(drawn).toContain("2026-09-14");
    expect(drawn).toContain("1840");
    expect(drawn).toContain("Человек 1");
    expect(drawn).toContain("зачет");

    const fallback = render(spikeMinimal);
    expect(fallback.drawn().toUpperCase()).toContain("САМЫЙ ШУМНЫЙ ДЕНЬ");
    expect(fallback.drawn()).toContain("Ровный год");
    expect(fallback.drawn()).toContain("Пока мало данных");
  });

  it("renders words slide with top words, born/died, then/now, tilt, pair words and yoy", () => {
    const ctx = render(wordsFull, T_END);
    const drawn = ctx.drawn();
    for (const expected of [
      "вайб",
      "Родились в этом году",
      "Ушли из чата",
      "Мы тогда / мы сейчас",
      "23:00",
      "10:00",
      "Рабочий",
      "42%",
      "Слова пары",
      "Год к году",
      "по состоянию на 21 декабря",
      "Объём",
      "12 345",
      "зависит от сохранившейся истории",
      "в прошлом году история могла быть сохранена не полностью",
    ]) {
      expect(drawn, expected).toContain(expected);
    }

    const minimal = render(wordsMinimal, T_END);
    expect(minimal.drawn()).toContain("Пока пусто");
    expect(minimal.drawn()).not.toContain("Год к году");

    const emptyYoy = render(wordsEmptyYoy, T_END);
    expect(emptyYoy.drawn()).toContain("Год к году");
    expect(emptyYoy.drawn()).toContain("Пока мало данных");
  });

  it("renders mirror selection, card, fingerprint, axes, twin and emotions", () => {
    const ctx = render(mirrorFull, T_END);
    const drawn = ctx.drawn();
    for (const expected of [
      "Выбери себя",
      "Аня",
      "Человек 2",
      "Вика",
      "Заводила",
      "Зажигалка",
      "Скобочки",
      "22%",
      "Инициатива",
      "Двойник по стилю: Вика",
      "Любимые слова",
      "вайб",
      "Эмоции по выборке из 800",
      "Эмоции по выборке из 900",
      "Роли в паре",
      "Инициатор",
    ]) {
      expect(drawn, expected).toContain(expected);
    }
  });

  it("renders mirror with hidden names and nullable card fields using fallbacks", () => {
    const ctx = render(mirrorHidden, T_END);
    const drawn = ctx.drawn();
    expect(drawn).toContain("Человек 1");
    expect(drawn).toContain("Без яркого перевеса");
    expect(drawn).toContain("Собеседник");
    expect(drawn).toContain("Выбор участника недоступен");
    expect(drawn).not.toContain("Аня");

    const empty = render(mirrorEmpty, T_END);
    expect(empty.drawn()).toContain("Пока мало данных");
  });

  it("renders finale summary and tracks state", () => {
    const ctx = render(finaleFull);
    const drawn = ctx.drawn();
    expect(drawn).toContain("12345");
    expect(drawn).toContain("210");
    expect(drawn).toContain("1,2 млн");
    expect(drawn).toContain("Любимые треки 2026");
    expect(drawn).toContain("Треки звучат фоном всей колоды");

    const noTracks = render(finaleMinimal);
    expect(noTracks.drawn()).toContain("Пока мало данных");
    expect(noTracks.drawn()).toContain(
      "Без выбранных треков играет фоновая музыка",
    );
  });

  it("renders record slide with records list", () => {
    const ctx = render(recordFull);
    const drawn = ctx.drawn();
    expect(drawn).toContain("Самая длинная серия");
    expect(drawn).toContain("38 дней");
    expect(drawn).toContain("Самый шумный день");
    expect(drawn).toContain("1840");
    expect(drawn).toContain("Человек 2");
  });

  it("renders every minimal slide without throwing", () => {
    for (const slide of minimalSlides) {
      for (const t of [0, T_END]) {
        const ctx = render(slide, t);
        expect(ctx.texts.length, slide.kind).toBeGreaterThan(0);
        expect(ctx.drawn()).not.toContain("undefined");
        expect(ctx.drawn()).not.toContain("NaN");
        expect(ctx.drawn()).not.toContain("[object");
      }
    }
  });
});

const forbiddenQuoteChars = ["«", "»", '"', "'", "“", "”", "„"];

function expectNoQuotes(text: string): void {
  for (const char of forbiddenQuoteChars) {
    expect(text).not.toContain(char);
  }
}

describe("slideToText", () => {
  it("produces readable text without raw quotes for every full slide", () => {
    for (const slide of allSlides) {
      const text = slideToText(slide);
      expect(text.length).toBeGreaterThan(slide.title.length);
      expect(text).toContain(slide.title);
      expectNoQuotes(text);
      expect(text).not.toContain("undefined");
      expect(text).not.toContain("NaN");
      expect(text).not.toContain("[object");
    }
  });

  it("describes prologue facts and balance", () => {
    const text = slideToText(prologueFull);
    expect(text).toContain("12345 сообщений");
    expect(text).toContain("210 активных дней");
    expect(text).toContain("4 участников");
    expect(text).toContain("Первое сообщение: 2026-01-02, Человек 1");
    expect(text).toContain("Баланс пары");
    expect(text).toContain("Человек 1: 55% сообщений, 60% слов");
    expect(text).toContain("Человек 2: 45% сообщений, 40% слов");
    const minimal = slideToText(prologueMinimal);
    expect(minimal).not.toContain("Первое сообщение");
    expect(minimal).not.toContain("Баланс пары");
  });

  it("describes chapter, top words, record and spike memory", () => {
    const text = slideToText(chapterFull);
    expect(text).toContain("Глава II, 2026-04-01 — 2026-07-15");
    expect(text).toContain("4210 сообщений");
    expect(text).toContain("Главный голос главы: Человек 2");
    expect(text).toContain("переезд — 42");
    expect(text).toContain(
      "Рекорд: Самая длинная серия дней — 38 дней (Человек 2)",
    );
    expect(text).toContain("А это вы помните? 2026-05-09: 312 сообщений");
    const minimal = slideToText(chapterMinimal);
    expect(minimal).toContain("Глава I");
    expect(minimal).toContain("Пока пусто");
    expect(minimal).not.toContain("Рекорд:");
    expect(minimal).not.toContain("А это вы помните");
  });

  it("describes riddle question, options, correct answer, reveal and detail", () => {
    const text = slideToText(riddleFull);
    expect(text).toContain("Кто сказал слово вайб первым?");
    expect(text).toContain("Аня; Борис; Вика");
    expect(text).toContain("Верно: Борис");
    expect(text).toContain("Ответ: Борис сказал его 12 марта");
    expect(text).toContain("firstDay: 2026-03-12");
    expect(text).toContain("repeats: 47");
    expect(text).not.toContain("ignored");
    expect(text).toContain("Ответ откроется через 15 с");
    const dm = slideToText(riddleDm);
    expect(dm).toContain("Ты; Собеседник");
    expect(dm).toContain("Верно: Ты");
  });

  it("describes spike day and fallback", () => {
    const text = slideToText(spikeFull);
    expect(text).toContain("2026-09-14, 1840 сообщений");
    expect(text).toContain(
      "Участники (4): Человек 1, Человек 2, Человек 3, Человек 4",
    );
    expect(text).toContain("зачет — 48");
    const fallback = slideToText(spikeMinimal);
    expect(fallback).toContain("Самый шумный день");
    expect(fallback).toContain("Ровный год: это просто самый шумный день");
    expect(fallback).toContain("Пока пусто");
  });

  it("describes words slide including optional then/now, tilt, pair words and yoy", () => {
    const text = slideToText(wordsFull);
    expect(text).toContain("вайб — 90");
    expect(text).toContain("Родились в этом году: вайб — 90");
    expect(text).toContain("Ушли из чата: хайп — 22");
    expect(text).toContain("Мы тогда / мы сейчас");
    expect(text).toContain("Час пика: 23:00");
    expect(text).toContain("Час пика: 10:00");
    expect(text).toContain("Топ-слово: привет — 40");
    expect(text).toContain("Топ-слово: созвон — 30");
    expect(text).toContain("Уклон чата: Рабочий, 42%");
    expect(text).toContain("созвон, дедлайн");
    expect(text).toContain("на глаз алгоритма");
    expect(text).toContain("Слова пары. Общие: привет — 50");
    expect(text).toContain("Фирменные Человек 1: дедлайн — 20");
    expect(text).toContain("Фирменные Человек 2: мем — 15");
    expect(text).toContain("Год к году (по состоянию на 21 декабря)");
    expect(text).toContain("Сообщений: 12 345, Было 9 000, +37%");
    expect(text).toContain("зависит от сохранившейся истории");
    expect(text).toContain(
      "в прошлом году история могла быть сохранена не полностью",
    );
    const minimal = slideToText(wordsMinimal);
    expect(minimal).toContain("Слова года: Пока пусто");
    expect(minimal).not.toContain("Год к году");
    expect(minimal).not.toContain("Уклон чата");
  });

  it("describes mirror selection, full card, emotions and pair roles", () => {
    const text = slideToText(mirrorFull);
    expect(text).toContain("Выбери себя");
    expect(text).toContain("Аня (500 сообщений)");
    expect(text).toContain("Человек 2 (300 сообщений)");
    expect(text).toContain("Аня.");
    expect(text).toContain("Суперсила: Зажигалка (0.68)");
    expect(text).toContain("Условный тип: Заводила");
    expect(text).toContain("Инициатива 0.8");
    expect(text).toContain("Быстрее всех отвечает: Человек 2");
    expect(text).toContain("Тогда и сейчас");
    expect(text).toContain("Новое слово лаба");
    expect(text).toContain("Новое слово релиз");
    expect(text).toContain("Любимые слова: вайб — 40");
    expect(text).toContain("Скобочки 22%");
    expect(text).toContain("Медиана ответа 1.6 мин");
    expect(text).toContain("Двойник по стилю: Вика");
    expect(text).toContain("Эмоции по выборке из 800");
    expect(text).toContain("радость 50%");
    expect(text).toContain("Эмоции по выборке из 900");
    expect(text).toContain("тепло 60%");
    expect(text).toContain("Роли в паре — Аня: Инициатор");
    expect(text).toContain("Человек 2: Отвечающий, медиана ответа 3 мин");
  });

  it("describes hidden-names mirror without leaking names or nullable values", () => {
    const text = slideToText(mirrorHidden);
    expect(text).toContain("Выбор участника недоступен");
    expect(text).toContain("Человек 1");
    expect(text).toContain("Без яркого перевеса");
    expect(text).toContain("Условный тип: Собеседник");
    expect(text).toContain("Пока пусто");
    expect(text).not.toContain("Аня");
    const empty = slideToText(mirrorEmpty);
    expect(empty).toContain("Пока мало данных");
  });

  it("describes finale summary and track state", () => {
    const text = slideToText(finaleFull);
    expect(text).toContain("Сообщений: 12345");
    expect(text).toContain("Любимый час: 23:00");
    expect(text).toContain("Любимые треки 2026");
    expect(text).toContain("Треки звучат фоном всей колоды");
    const noTracks = slideToText(finaleMinimal);
    expect(noTracks).toContain("Пока мало данных");
    expect(noTracks).toContain("Без выбранных треков играет фоновая музыка");
  });

  it("describes record slide", () => {
    const text = slideToText(recordFull);
    expect(text).toContain("Самая длинная серия — 38 дней (Человек 2)");
    expect(text).toContain("Самый шумный день — 1840");
    expect(slideToText(recordMinimal)).toContain("Пока мало данных");
  });
});
