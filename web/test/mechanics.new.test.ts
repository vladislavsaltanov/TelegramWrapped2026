import type {
  Deck,
  DeckSlide,
  RiddleData,
  RiddleKind,
} from "@tgwrapped/contracts";
import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it } from "vitest";
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import groupFixture from "../../fixtures/synthetic/group/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { buildMonthlyTopWords } from "../src/deck/monthlyTop.ts";
import {
  selectSeededRiddles,
  splitSeededRiddles,
} from "../src/deck/seededRiddles.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import type { DeckAnalysis } from "../src/shared/analysis.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import { canonWord } from "../src/text/canon.ts";
import { smartMergeCanons } from "../src/text/smartMerge.ts";
import { axisLabel } from "../src/ui/deck/format.ts";
import {
  ScratchReveal,
  ScratchRevealView,
} from "../src/ui/deck/ScratchReveal.tsx";
import { SlideDom, slideActCount } from "../src/ui/deck/SlideDom.tsx";
import {
  createNavState,
  isFrozen,
  navReducer,
} from "../src/ui/navigation/machine.ts";
import { texts } from "../src/ui/texts.ts";

function msg(
  id: number,
  authorId: string,
  day: string,
  hour: number,
  text: string,
  replyToId: number | null = null,
): MessageRecord {
  return {
    id,
    timestampSec:
      Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000) + hour * 3600,
    day,
    authorId,
    authorName: authorId,
    text,
    replyToId,
    mediaType: null,
  };
}

function parseFixture(fixture: unknown) {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (record) => messages.push(record),
  });
  parser.write(JSON.stringify(fixture));
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  return { summary, analysis, messages };
}

// ---------------------------------------------------------------------------
// Pure VNode inspection helper for hook-free component trees (like demo.ui.test).
// ScratchReveal delegates to its exact pure view ScratchRevealView.
// ---------------------------------------------------------------------------

function expand(
  node: ComponentChildren,
  visit: (vnode: VNode) => void,
): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (Array.isArray(node))
    return node.map((child) => expand(child, visit)).join("");
  if (typeof node !== "object") return String(node);
  const vnode = node as VNode;
  visit(vnode);
  if (vnode.type === ScratchReveal) {
    const props = vnode.props as {
      revealKey: string;
      label?: string;
      revealed: boolean;
      onReveal: (key: string) => void;
      children?: ComponentChildren;
    };
    return expand(
      ScratchRevealView({
        revealKey: props.revealKey,
        ...(props.label !== undefined ? { label: props.label } : {}),
        revealed: props.revealed,
        onReveal: props.onReveal,
        children: props.children ?? null,
      }),
      visit,
    );
  }
  if (typeof vnode.type === "function") {
    const fn = vnode.type as (
      props: Record<string, unknown>,
    ) => ComponentChildren;
    return expand(fn(vnode.props as Record<string, unknown>), visit);
  }
  return expand(
    (vnode.props as { children?: ComponentChildren })?.children ?? null,
    visit,
  );
}

function renderText(vnode: ComponentChildren): string {
  const collect = (n: ComponentChildren): string => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return n.map(collect).join("");
    if (typeof n !== "object") return String(n);
    const v = n as VNode;
    if (v.type === ScratchReveal) {
      const p = v.props as ScratchRevealPropsLike;
      return collect(
        ScratchRevealView({
          revealKey: p.revealKey,
          ...(p.label !== undefined ? { label: p.label } : {}),
          revealed: p.revealed,
          onReveal: p.onReveal,
          children: p.children ?? null,
        }),
      );
    }
    if (typeof v.type === "function") {
      const fn = v.type as (
        props: Record<string, unknown>,
      ) => ComponentChildren;
      return collect(fn(v.props as Record<string, unknown>));
    }
    return collect(
      (v.props as { children?: ComponentChildren })?.children ?? null,
    );
  };
  return collect(vnode).replace(/\s+/g, " ").trim();
}

interface ScratchRevealPropsLike {
  revealKey: string;
  label?: string;
  revealed: boolean;
  onReveal: (key: string) => void;
  children?: ComponentChildren;
}

function collectElements(
  vnode: ComponentChildren,
  predicate: (vnode: VNode) => boolean,
): VNode[] {
  const out: VNode[] = [];
  const walk = (n: ComponentChildren) => {
    if (n === null || n === undefined || typeof n === "boolean") return;
    if (Array.isArray(n)) {
      for (const child of n) walk(child);
      return;
    }
    if (typeof n !== "object") return;
    const v = n as VNode;
    if (predicate(v)) out.push(v);
    if (v.type === ScratchReveal) {
      const p = v.props as ScratchRevealPropsLike;
      walk(
        ScratchRevealView({
          revealKey: p.revealKey,
          ...(p.label !== undefined ? { label: p.label } : {}),
          revealed: p.revealed,
          onReveal: p.onReveal,
          children: p.children ?? null,
        }),
      );
      return;
    }
    if (typeof v.type === "function") {
      const fn = v.type as (
        props: Record<string, unknown>,
      ) => ComponentChildren;
      walk(fn(v.props as Record<string, unknown>));
      return;
    }
    walk((v.props as { children?: ComponentChildren })?.children ?? null);
  };
  walk(vnode);
  return out;
}

function clickVNode(vnode: VNode | undefined): void {
  const props = vnode?.props as { onClick?: () => void } | undefined;
  props?.onClick?.();
}

function allDeckSlides(deck: Deck): DeckSlide[] {
  return deck.segments.flatMap((segment) => segment.slides);
}

// ---------------------------------------------------------------------------
// ChatMap canon & smartMerge
// ---------------------------------------------------------------------------

describe("ChatMap canonWord", () => {
  it("strips Russian inflections with min remainder 4 and дом exception", () => {
    expect(canonWord("работа")).toBe("работ");
    expect(canonWord("работы")).toBe("работ");
    expect(canonWord("дома")).toBe("дом");
    expect(canonWord("коты")).toBe("коты"); // remainder "кот" < 4 -> not stripped
  });

  it("25x dominance veto keeps remainder that is a far more common standalone word", () => {
    const counts = new Map([
      ["меня", 3000],
      ["менять", 20],
      ["работ", 50],
    ]);
    expect(canonWord("менять", counts)).toBe("менять"); // "меня" dominates 150x
    expect(canonWord("работа", counts)).toBe("работ"); // remainder 50 < 25*20
    expect(
      canonWord(
        "работа",
        new Map([
          ["работ", 500],
          ["работа", 20],
        ]),
      ),
    ).toBe("работа"); // 500 = 25x -> veto
  });

  it("Latin endings and tech/digits classes are respected", () => {
    expect(canonWord("running")).toBe("runn");
    expect(canonWord("glass")).toBe("glass"); // ss guard
    expect(canonWord("api")).toBe("api");
    expect(canonWord("rtx4090")).toBe("rtx4090");
    expect(canonWord("12345")).toBe("12345");
  });
});

describe("ChatMap smartMergeCanons", () => {
  it("merges trigram-similar long variants into the most frequent root only", () => {
    const freq = new Map([
      ["разработка", 100],
      ["разработки", 80],
      ["разработкою", 5],
      ["кот", 500], // < 6 chars: never trigram-merged
      ["котенок", 10],
    ]);
    const result = smartMergeCanons(freq);
    expect(result.rootByWord.get("разработки")).toBe("разработка");
    expect(result.rootByWord.get("разработкою")).toBe("разработка");
    expect(result.rootByWord.get("разработка")).toBe("разработка");
    expect(result.rootByWord.get("кот")).toBe("кот");
    expect(result.mergedCount).toBeGreaterThanOrEqual(2);
  });

  it("respects time budget (aborts early when budget exceeded)", () => {
    const freq = new Map<string, number>();
    for (let i = 0; i < 500; i += 1) freq.set(`абракадабра${i}`, 1000 - i);
    let tick = 0;
    const now = () => {
      tick += 10;
      return tick;
    };
    const res = smartMergeCanons(freq, { timeLimitMs: 50, now });
    expect(res.skippedForTime).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Monthly top words with cross-month dedup
// ---------------------------------------------------------------------------

describe("buildMonthlyTopWords", () => {
  it("deduplicates words across months by highest relative share and hides months with <3 words", () => {
    const messages: MessageRecord[] = [];
    let id = 1;
    const addMany = (day: string, word: string, count: number) => {
      for (let k = 0; k < count; k += 1) {
        messages.push(msg(id++, "p1", day, 12, word));
      }
    };
    // January: total 100 words; "квантор" 60 (60%), plus 3 other unique words.
    addMany("2026-01-05", "квантор", 60);
    addMany("2026-01-06", "ризома", 15);
    addMany("2026-01-07", "тессера", 15);
    addMany("2026-01-08", "монолит", 10);
    // February: "квантор" 30 of 100 total (30% -> loses to January 60%), leaves only 2 unique other words -> Feb hidden.
    addMany("2026-02-05", "квантор", 30);
    addMany("2026-02-06", "октава", 40);
    addMany("2026-02-07", "парусник", 30);

    const top = buildMonthlyTopWords(messages, 2026, { limit: 10 });
    expect(top.map((entry) => entry.month)).toEqual(["2026-01"]);
    const janWords = top[0]?.words.map((w) => w.w) ?? [];
    expect(janWords).toContain("квантор");
    expect(janWords).toContain("ризома");
    expect(janWords.length).toBeGreaterThanOrEqual(3);
    expect(janWords.length).toBeLessThanOrEqual(10);
  });
});

// ---------------------------------------------------------------------------
// Seeded riddles, monthlyTop, pairWords, topAuthor in buildDeck
// ---------------------------------------------------------------------------

function mockRiddle(kind: RiddleKind, seedTag: string): RiddleData {
  return {
    riddle: kind,
    question: `Вопрос ${kind} ${seedTag}`,
    options: [
      { id: "opt1", label: "Первый" },
      { id: "opt2", label: "Второй" },
      { id: "opt3", label: "Третий" },
    ],
    correctOptionId: "opt2",
    reveal: `Ответ ${kind}: Второй`,
    detail: { kind },
    revealAfterSec: 15,
  };
}

describe("selectSeededRiddles and splitSeededRiddles pure", () => {
  const fiveRiddles = {
    crownWord: mockRiddle("crownWord", "p"),
    nightOwl: mockRiddle("nightOwl", "p"),
    reviver: mockRiddle("reviver", "p"),
    replyFromPast: mockRiddle("replyFromPast", "p"),
    fingerprint: mockRiddle("fingerprint", "p"),
  };

  it("picks 3 distinct kinds from 5 and never invents missing ones", () => {
    const picked = selectSeededRiddles(fiveRiddles, "seed-x", 3);
    expect(picked).toHaveLength(3);
    expect(new Set(picked).size).toBe(3);
    expect(selectSeededRiddles(fiveRiddles, "seed-x", 3)).toEqual(picked);

    const oneOnly = {
      ...fiveRiddles,
      crownWord: null,
      nightOwl: null,
      replyFromPast: null,
      fingerprint: null,
    };
    expect(selectSeededRiddles(oneOnly, "seed-x", 3)).toEqual(["reviver"]);
    expect(
      splitSeededRiddles(["reviver"], "seed-x").s03.length +
        splitSeededRiddles(["reviver"], "seed-x").s06.length,
    ).toBe(1);
  });

  it("split 2+1 partitions all selected riddles without loss", () => {
    const picked = selectSeededRiddles(fiveRiddles, "seed-y", 3);
    const placement = splitSeededRiddles(picked, "seed-y");
    expect(placement.s03.length + placement.s06.length).toBe(picked.length);
    expect(placement.s03.length <= 2 && placement.s06.length <= 2).toBe(true);
  });
});

describe("3 seeded riddles and data wiring in buildDeck", () => {
  it("selects exactly 3 distinct riddles from all 5 passing ones, seeded by chat export", () => {
    const base = parseFixture(groupFixture);
    const withFive = (chatId: string): DeckAnalysis => ({
      ...base.analysis,
      riddles: {
        crownWord: mockRiddle("crownWord", chatId),
        nightOwl: mockRiddle("nightOwl", chatId),
        reviver: mockRiddle("reviver", chatId),
        replyFromPast: mockRiddle("replyFromPast", chatId),
        fingerprint: mockRiddle("fingerprint", chatId),
      },
    });

    const runFor = (chatId: string) => {
      const summary = {
        ...base.summary,
        chat: { ...base.summary.chat, id: chatId },
      };
      return buildDeck(summary, undefined, withFive(chatId)).deck;
    };

    const chatA1 = runFor("chat-A");
    const chatA2 = runFor("chat-A");
    const riddlesA1 = allDeckSlides(chatA1).filter(
      (slide) => slide.kind === "riddle",
    );
    expect(riddlesA1).toHaveLength(3);
    expect(
      new Set(riddlesA1.map((s) => (s.kind === "riddle" ? s.data.riddle : "")))
        .size,
    ).toBe(3);
    expect(JSON.stringify(chatA1)).toBe(JSON.stringify(chatA2));

    // Segments stay 10 x 30s and extra riddle ids never collide.
    expect(chatA1.segments).toHaveLength(10);
    expect(chatA1.segments.reduce((sum, s) => sum + s.durationSec, 0)).toBe(
      300,
    );
    for (const segment of chatA1.segments) {
      expect(segment.slides[0]?.id).toBe(segment.id);
      for (const slide of segment.slides)
        expect(slide.id).toMatch(/^s[0-9]{2}$/);
    }

    const triples = new Set<string>();
    for (let i = 0; i < 30; i += 1) {
      const d = runFor(`seed-chat-${i}`);
      const triple = allDeckSlides(d)
        .filter((s) => s.kind === "riddle")
        .map((s) => (s.kind === "riddle" ? s.data.riddle : ""))
        .sort()
        .join(",");
      expect(triple.split(",")).toHaveLength(3);
      triples.add(triple);
    }
    // Different chat seeds produce different triples (not always identical 3).
    expect(triples.size).toBeGreaterThan(1);

    // Every placed riddle is a real analysis entry, never detail.placeholder.
    for (const slide of allDeckSlides(chatA1)) {
      if (slide.kind !== "riddle") continue;
      expect(slide.data.detail.placeholder).toBeUndefined();
    }
  });

  it("uses record fallbacks when hideNames=true or analysis is null (no fake riddles)", () => {
    const base = parseFixture(groupFixture);
    const hidden = buildDeck(
      base.summary,
      { hideNames: true, hideQuotes: true, hideDates: false },
      base.analysis,
    ).deck;
    expect(
      allDeckSlides(hidden).filter((s) => s.kind === "riddle"),
    ).toHaveLength(0);

    const skeleton = buildDeck(base.summary, undefined, null).deck;
    expect(
      allDeckSlides(skeleton).filter((s) => s.kind === "riddle"),
    ).toHaveLength(0);
    expect(JSON.stringify(skeleton).toLowerCase()).not.toContain("заглушка");
  });

  it("adds topAuthor record slide s20 and DM balance/pairWords/monthlyTop with no cross-month repeats", () => {
    const group = parseFixture(groupFixture);
    const gDeck = buildDeck(group.summary, undefined, group.analysis).deck;
    const topAuthor = allDeckSlides(gDeck).find((s) => s.id === "s20");
    expect(topAuthor?.kind).toBe("record");
    if (topAuthor?.kind === "record") {
      const codes = topAuthor.data.records.map((r) => r.code);
      expect(codes).toContain("topAuthor");
      expect(new Set(codes).size).toBe(codes.length);
    }

    const dm = parseFixture(dmFixture);
    const dmBuilt = buildDeck(dm.summary, undefined, dm.analysis).deck;
    const prologue = dmBuilt.segments[0]?.slides[0];
    expect(prologue?.kind).toBe("prologue");
    if (prologue?.kind === "prologue") {
      const balance = prologue.data.balance;
      expect(balance).not.toBeNull();
      if (balance) {
        expect(balance.reduce((s, e) => s + e.msgShare, 0)).toBeCloseTo(1, 5);
        expect(balance.reduce((s, e) => s + e.wordShare, 0)).toBeCloseTo(1, 5);
      }
    }

    const wordsSlide = dmBuilt.segments[7]?.slides[0];
    expect(wordsSlide?.kind).toBe("words");
    if (wordsSlide?.kind === "words") {
      expect(wordsSlide.data.pairWords).not.toBeNull();
      const seen = new Set<string>();
      for (const month of wordsSlide.data.monthlyTop ?? []) {
        expect(month.month).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
        expect(month.words.length).toBeGreaterThanOrEqual(3);
        expect(month.words.length).toBeLessThanOrEqual(20);
        for (const w of month.words) {
          expect(seen.has(w.w)).toBe(false);
          seen.add(w.w);
        }
      }
    }
  });
});

describe("riddle state per (index, subIndex) in navigation machine", () => {
  it("two riddles in one segment re-arm 15s countdown on second riddle only", () => {
    let state = createNavState({
      count: 10,
      index: 2,
      segmentSlideCounts: [1, 1, 2, 1, 1, 1, 1, 1, 1, 1],
      riddleIndices: [2],
      riddleSubIndices: [[], [], [0, 1]],
    });
    expect(state.riddlePhase).toBe("hidden");
    expect(isFrozen(state)).toBe(true);
    state = navReducer(state, { type: "revealRiddle" });
    expect(state.riddlePhase).toBe("revealed");
    state = navReducer(state, { type: "tick", deltaMs: 15_000 });
    expect(state.index).toBe(2);
    expect(state.subIndex).toBe(1);
    expect(state.riddlePhase).toBe("hidden"); // sub 1 is also a riddle
    expect(state.riddleRemainingMs).toBe(15_000);

    state = navReducer(state, { type: "revealRiddle" });
    state = navReducer(state, { type: "tick", deltaMs: 15_000 });
    expect(state.index).toBe(3);
    expect(state.riddlePhase).toBe("none");
    expect(isFrozen(state)).toBe(false);
  });

  it("mixed segment with riddle in sub 0 and plain slide in sub 1 unfreezes on sub 1", () => {
    let state = createNavState({
      count: 10,
      index: 2,
      segmentSlideCounts: [1, 1, 2, 1, 1, 1, 1, 1, 1, 1],
      riddleIndices: [2],
      riddleSubIndices: [[], [], [0]],
    });
    expect(state.riddlePhase).toBe("hidden");
    state = navReducer(state, { type: "revealRiddle" });
    state = navReducer(state, { type: "tick", deltaMs: 15_000 });
    expect(state.subIndex).toBe(1);
    expect(state.riddlePhase).toBe("none");
    expect(isFrozen(state)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Neutral SlideDom & ScratchReveal rendering (all fields, callbacks, safety)
// ---------------------------------------------------------------------------

describe("SlideDom rubric fields and ScratchReveal", () => {
  it("renders all words fields including monthlyTop, mood, shares, yoy and scratch topWord", () => {
    const dm = parseFixture(dmFixture);
    const built = buildDeck(dm.summary, undefined, dm.analysis).deck;
    const slide = built.segments[7]?.slides[0];
    if (slide?.kind !== "words") throw new Error("expected words slide");
    slide.data.mood = {
      sampleSize: 120,
      note: "по выборке из 120",
      labels: [{ label: "Радость", value: 0.42 }],
    };
    slide.data.tilt = {
      code: "friendly",
      label: "Дружеское",
      share: 0.4,
      signs: ["разговоры по вечерам"],
      confidenceNote: "локальная оценка",
      shares: { friendly: 0.4, work: 0.1 },
    };

    const beats = slideActCount(slide, built.mode);
    expect(beats).toBeGreaterThan(1);
    const allBeats = Array.from({ length: beats }, (_, actIndex) =>
      SlideDom({ slide, deck: built, actIndex }),
    );
    const text = allBeats.map(renderText).join("\n");
    expect(text).toContain(texts.slides.tilt);
    expect(text).toContain("Радость");
    expect(text).toContain(texts.scenes.wordsHeroLabel);
    if (slide.data.monthlyTop?.[0]) {
      expect(text).toContain(slide.data.monthlyTop[0].words[0]?.w ?? "");
    }

    // The hero foil pack lives on the first beat and reveals by key.
    const tree = allBeats[0];
    if (!tree) throw new Error("missing words hero beat");

    // Scratch card is covered initially, revealed when key passed in revealedScratches.
    expect(
      collectElements(
        tree,
        (v) =>
          (v.props as { class?: string }).class === "scratch-wrap" ||
          (v.type === "div" &&
            (v.props as Record<string, unknown>)["data-revealed"] === "false"),
      ),
    ).not.toHaveLength(0);
    const treeRevealed = SlideDom({
      slide,
      deck: built,
      revealedScratches: new Set([`${slide.id}:topWord`]),
    });
    const revealedNodes = collectElements(
      treeRevealed,
      (v) =>
        typeof v.type === "string" &&
        (v.props as Record<string, unknown>)["data-scratch-key"] ===
          `${slide.id}:topWord`,
    );
    expect(
      revealedNodes.some(
        (n) => (n.props as Record<string, unknown>)["data-revealed"] === "true",
      ),
    ).toBe(true);
  });

  it("renders topAuthor with ScratchReveal and reports reveal callback", () => {
    const base = parseFixture(groupFixture);
    const built = buildDeck(base.summary, undefined, base.analysis).deck;
    const slide = allDeckSlides(built).find((s) => s.id === "s20");
    if (!slide) throw new Error("missing s20");
    const revealed: string[] = [];
    const tree = SlideDom({
      slide,
      deck: built,
      onRevealScratch: (key) => revealed.push(key),
    });
    const buttons = collectElements(tree, (v) => v.type === "button");
    const openBtn = buttons.find(
      (b) =>
        (b.props as Record<string, unknown>)["aria-label"] ===
        texts.slides.scratchOpenAria,
    );
    expect(openBtn).toBeDefined();
    clickVNode(openBtn);
    expect(revealed).toContain(`${slide.id}:record:topAuthor`);
  });

  it("renders riddle options and verifies chosen option on reveal", () => {
    const base = parseFixture(groupFixture);
    const built = buildDeck(base.summary, undefined, base.analysis).deck;
    const slide: DeckSlide = {
      id: "s03",
      kind: "riddle",
      title: "Загадка",
      data: mockRiddle("reviver", "unit"),
    };
    let chosen: [string, string] | null = null;
    const hiddenTree = SlideDom({
      slide,
      deck: built,
      riddleRevealed: false,
      onSelectRiddleOption: (slideId, optionId) => {
        chosen = [slideId, optionId];
      },
    });
    expect(renderText(hiddenTree)).not.toContain(
      texts.scenes.riddleWrongPrefix,
    );
    const optionButtons = collectElements(
      hiddenTree,
      (v) =>
        v.type === "button" &&
        String((v.props as Record<string, unknown>).class ?? "").includes(
          "riddle-option",
        ),
    );
    expect(optionButtons).toHaveLength(3);
    clickVNode(optionButtons[0]);
    expect(chosen).toEqual(["s03", "opt1"]);

    const wrongTree = SlideDom({
      slide,
      deck: built,
      riddleRevealed: true,
      chosenOptionId: "opt1",
      onSelectRiddleOption: () => {},
    });
    expect(renderText(wrongTree)).toContain(texts.scenes.riddleWrongPrefix);

    const rightTree = SlideDom({
      slide,
      deck: built,
      riddleRevealed: true,
      chosenOptionId: "opt2",
      onSelectRiddleOption: () => {},
    });
    expect(renderText(rightTree)).toContain(texts.slides.riddleCorrect);
  });

  it("renders full mirror card (all axes, fingerprint, highlights) and self-select callbacks", () => {
    const base = parseFixture(groupFixture);
    const built = buildDeck(base.summary, undefined, base.analysis).deck;
    const mirrorSlide = built.segments[8]?.slides[0];
    if (mirrorSlide?.kind !== "mirror") throw new Error("expected mirror");
    const card = mirrorSlide.data.cards[0];
    if (!card) throw new Error("missing mirror card");
    card.highlights = [
      {
        code: "style",
        label: "Стиль по NLP",
        value: "Тёплый собеседник",
        detail: "по выборке",
      },
      { code: "topic", label: "Темы", value: "Поездки" },
    ];
    let selectedId: string | null = null;
    // Every act is its own sub-slide now: render all acts to read the whole
    // mirror rubric (and to verify slideActCount matches the bodies).
    const count = slideActCount(mirrorSlide, built.mode);
    expect(count).toBeGreaterThan(2);
    const trees = Array.from({ length: count }, (_, actIndex) =>
      SlideDom({
        slide: mirrorSlide,
        deck: built,
        actIndex,
        onSelectMirror: (id) => {
          selectedId = id;
        },
      }),
    );
    const text = trees.map((t) => renderText(t)).join("\n");
    expect(text).toContain("Стиль по NLP");
    expect(text).toContain("Тёплый собеседник");
    expect(text).toContain(texts.slides.fpStickers);
    expect(text).toContain(texts.slides.fpInitiated);
    for (const axis of card.axes) {
      expect(text).toContain(axisLabel(axis.code));
    }
    if (card.fastestReplyToId)
      expect(text).toContain(texts.slides.fastestReply);

    const tree = trees[0];

    const fieldsets = collectElements(tree, (v) => v.type === "fieldset");
    expect(fieldsets.length).toBeGreaterThanOrEqual(1);
    const buttons = collectElements(
      tree,
      (v) =>
        v.type === "button" &&
        (v.props as Record<string, unknown>)["aria-pressed"] !== undefined,
    );
    if (mirrorSlide.data.selectable && buttons.length > 0) {
      const targetId = mirrorSlide.data.participants[1]?.id;
      clickVNode(buttons[1]);
      expect(selectedId).toBe(targetId);
    }

    const noSelectTree = SlideDom({
      slide: {
        ...mirrorSlide,
        data: { ...mirrorSlide.data, selectable: false },
      },
      deck: built,
    });
    const noSelectButtons = collectElements(
      noSelectTree,
      (v) =>
        v.type === "button" &&
        (v.props as Record<string, unknown>)["aria-pressed"] !== undefined,
    );
    expect(noSelectButtons).toHaveLength(0);
  });

  it("never passes dangerouslySetInnerHTML anywhere in rendered tree", () => {
    const dm = parseFixture(dmFixture);
    const built = buildDeck(dm.summary, undefined, dm.analysis).deck;
    for (const slide of allDeckSlides(built)) {
      const tree = SlideDom({ slide, deck: built, riddleRevealed: true });
      const bad = collectElements(
        tree,
        (v) =>
          typeof v.type === "string" &&
          (v.props as Record<string, unknown>).dangerouslySetInnerHTML !==
            undefined,
      );
      expect(bad).toHaveLength(0);
    }
  });
});

describe("ScratchRevealView pure states", () => {
  it("renders covered overlay with button and revealed content", () => {
    let called = "";
    const covered = ScratchRevealView({
      revealKey: "k1",
      revealed: false,
      onReveal: (key) => {
        called = key;
      },
      children: "Секретное слово",
    });
    const nodes: VNode[] = [];
    expand(covered, (v) => nodes.push(v));
    const btn = nodes.find((n) => n.type === "button");
    clickVNode(btn);
    expect(called).toBe("k1");
    expect(
      nodes.some(
        (n) =>
          typeof n.type === "string" &&
          (n.props as Record<string, unknown>)["data-revealed"] === "false",
      ),
    ).toBe(true);

    const open = ScratchRevealView({
      revealKey: "k1",
      revealed: true,
      onReveal: () => {},
      children: "Секретное слово",
    });
    const openText = renderText(open);
    expect(openText).toContain("Секретное слово");
  });
});
