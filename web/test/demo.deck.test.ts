import type { DeckSlide } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import {
  buildDemoDeck,
  buildDemoDmDeck,
  buildPhoneSharePayload,
  buildPhoneShareText,
  EXPORT_STEPS,
  PHONE_HELPER_TEXTS,
  SAVED_MESSAGES_HINT,
} from "../src/demo/index.ts";

const EXPECTED_KINDS = [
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
];

const ALLOWED_KINDS = new Set([
  "prologue",
  "chapter",
  "riddle",
  "spikeDay",
  "words",
  "mirror",
  "finale",
  "record",
]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function slidesOf(): DeckSlide[] {
  return buildDemoDeck().segments.flatMap((segment) => segment.slides);
}

describe("demo deck", () => {
  it("has 10 segments of 30 seconds with one slide each", () => {
    const deck = buildDemoDeck();
    expect(deck.segments).toHaveLength(10);
    expect(deck.segments.map((segment) => segment.id)).toEqual([
      "s01",
      "s02",
      "s03",
      "s04",
      "s05",
      "s06",
      "s07",
      "s08",
      "s09",
      "s10",
    ]);
    for (const [index, segment] of deck.segments.entries()) {
      expect(segment.index).toBe(index);
      expect(segment.durationSec).toBe(30);
      expect(segment.slides).toHaveLength(1);
      expect(segment.slides[0]?.id).toBe(segment.id);
    }
    expect(
      deck.segments.reduce((sum, segment) => sum + segment.durationSec, 0),
    ).toBe(300);
  });

  it("covers the required slide kinds in deck order", () => {
    const slides = slidesOf();
    expect(slides.map((slide) => slide.kind)).toEqual(EXPECTED_KINDS);
    for (const slide of slides) {
      expect(ALLOWED_KINDS.has(slide.kind)).toBe(true);
      expect(slide.title.trim()).not.toBe("");
      expect(slide.title.length).toBeLessThanOrEqual(500);
    }
    const kinds = new Set(slides.map((slide) => slide.kind));
    for (const required of [
      "prologue",
      "chapter",
      "riddle",
      "spikeDay",
      "words",
      "mirror",
      "finale",
    ]) {
      expect(kinds.has(required as DeckSlide["kind"])).toBe(true);
    }
  });

  it("is deterministic and returns a fresh copy each time", () => {
    const first = buildDemoDeck();
    const second = buildDemoDeck();
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));

    if (first.segments[0]?.slides[0]) {
      first.segments[0].slides[0].title = "changed";
    }
    expect(buildDemoDeck().segments[0]?.slides[0]?.title).not.toBe("changed");
  });

  it("contains no stub markers and uses synthetic demo data", () => {
    const serialized = JSON.stringify(buildDemoDeck()).toLowerCase();
    expect(serialized).not.toContain("заглушка");
    const deck = buildDemoDeck();
    expect(deck.chatTitle).toContain("Демо");
    expect(deck.mode).toBe("group");
    expect(deck.year).toBe(2026);
    expect(deck.version).toBe(1);
    expect(deck.tracks).toEqual([]);
    expect(deck.privacy).toEqual({
      hideNames: false,
      hideQuotes: true,
      hideDates: false,
    });
    expect(Object.keys(deck).sort()).toEqual([
      "chapters",
      "chatTitle",
      "mode",
      "participants",
      "period",
      "privacy",
      "segments",
      "tracks",
      "version",
      "year",
    ]);
  });

  it("keeps participant and chapter references consistent", () => {
    const deck = buildDemoDeck();
    const participantIds = new Set(
      deck.participants.map((participant) => participant.id),
    );
    expect(deck.participants).toHaveLength(4);
    expect(deck.participants.map((p) => p.id)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
    expect(deck.participants.reduce((sum, p) => sum + p.msgCount, 0)).toBe(
      14100,
    );

    const prologue = deck.segments[0]?.slides[0];
    expect(prologue?.kind).toBe("prologue");
    if (prologue?.kind === "prologue") {
      expect(prologue.data.msgCount).toBe(14100);
      expect(prologue.data.participantCount).toBe(4);
      expect(prologue.data.firstMessage).toEqual({
        day: "2026-01-01",
        authorId: "p1",
      });
      expect(prologue.data.balance).toBeNull();
    }

    expect(deck.chapters).toHaveLength(3);
    expect(deck.chapters.map((chapter) => chapter.segmentId)).toEqual([
      "s02",
      "s04",
      "s07",
    ]);
    expect(
      deck.chapters.reduce((sum, chapter) => sum + chapter.msgCount, 0),
    ).toBe(14100);

    const chapterSlides = slidesOf().filter(
      (slide) => slide.kind === "chapter",
    );
    expect(chapterSlides).toHaveLength(3);
    for (const [index, slide] of chapterSlides.entries()) {
      const chapter = deck.chapters[index];
      if (slide.kind !== "chapter" || chapter === undefined) continue;
      expect(slide.id).toBe(chapter.segmentId);
      expect(slide.data.chapterIndex).toBe(chapter.index);
      expect(slide.data.name).toBe(chapter.name);
      expect(slide.data.period).toEqual(chapter.period);
      expect(slide.data.msgCount).toBe(chapter.msgCount);
    }

    for (const slide of slidesOf()) {
      const refs = JSON.stringify(slide.data).match(/"p\d+"/g) ?? [];
      for (const ref of refs) {
        expect(participantIds.has(ref.slice(1, -1))).toBe(true);
      }
      expect(Object.keys(slide).sort()).toEqual(
        slide.subtitle === undefined
          ? ["data", "id", "kind", "title"]
          : ["data", "id", "kind", "subtitle", "title"],
      );
    }
  });

  it("has valid riddle, spike, words, mirror and finale data", () => {
    const deck = buildDemoDeck();
    const slides = slidesOf();

    const riddles = slides.filter((slide) => slide.kind === "riddle");
    expect(riddles).toHaveLength(2);
    for (const slide of riddles) {
      if (slide.kind !== "riddle") continue;
      const { data } = slide;
      expect(data.options.length).toBeGreaterThanOrEqual(2);
      expect(data.options.length).toBeLessThanOrEqual(4);
      expect(new Set(data.options.map((option) => option.id)).size).toBe(
        data.options.length,
      );
      expect(
        data.options.some((option) => option.id === data.correctOptionId),
      ).toBe(true);
      expect(data.revealAfterSec).toBe(15);
      expect(data.question.length).toBeGreaterThan(0);
      expect(data.reveal.length).toBeGreaterThan(0);
    }
    expect(
      riddles.map((slide) => slide.kind === "riddle" && slide.data.riddle),
    ).toEqual(["crownWord", "nightOwl"]);

    const spike = slides.find((slide) => slide.kind === "spikeDay");
    expect(spike?.kind).toBe("spikeDay");
    if (spike?.kind === "spikeDay") {
      expect(spike.data.day).toMatch(DATE_RE);
      expect(spike.data.msgCount).toBeGreaterThan(0);
      expect(spike.data.isFallback).toBe(false);
      expect(spike.data.unusualWords.length).toBeGreaterThan(0);
    }

    const words = slides.find((slide) => slide.kind === "words");
    expect(words?.kind).toBe("words");
    if (words?.kind === "words") {
      expect(words.data.topWords.length).toBeGreaterThan(0);
      expect(words.data.born.length).toBeGreaterThan(0);
      expect(words.data.died.length).toBeGreaterThan(0);
      expect(words.data.thenNow).not.toBeNull();
      expect(words.data.tilt).not.toBeNull();
      expect(words.data.pairWords).toBeNull();
      for (const item of [
        ...words.data.topWords,
        ...words.data.born,
        ...words.data.died,
      ]) {
        expect(item.w.length).toBeGreaterThanOrEqual(3);
        expect(item.c).toBeGreaterThan(0);
      }
      if (words.data.thenNow !== null) {
        for (const snap of [
          words.data.thenNow.before,
          words.data.thenNow.after,
        ]) {
          expect(snap.peakHour).toBeGreaterThanOrEqual(0);
          expect(snap.peakHour).toBeLessThanOrEqual(23);
          expect(snap.activePeople).toBeGreaterThan(0);
        }
      }
    }

    const mirror = slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind).toBe("mirror");
    if (mirror?.kind === "mirror") {
      expect(mirror.data.selectable).toBe(true);
      expect(mirror.data.participants).toHaveLength(4);
      expect(mirror.data.cards).toHaveLength(4);
      expect(mirror.data.pairRoles).toBeNull();
      for (const card of mirror.data.cards) {
        expect(card.favoriteWords?.length ?? 0).toBeLessThanOrEqual(5);
        expect(card.axes.length).toBeLessThanOrEqual(10);
        expect(card.type.evidence.length).toBeGreaterThan(0);
        expect(card.fingerprint.emojiPer100).toBeGreaterThan(0);
        for (const share of [
          card.fingerprint.parenthesesShare,
          card.fingerprint.capsShare,
          card.fingerprint.questionShare,
          card.fingerprint.voiceShare,
          card.fingerprint.stickerShare,
          card.fingerprint.nightShare,
          card.fingerprint.initiatedShare,
        ]) {
          expect(share).toBeGreaterThanOrEqual(0);
          expect(share).toBeLessThanOrEqual(1);
        }
      }
    }

    const finale = slides.find((slide) => slide.kind === "finale");
    expect(finale?.kind).toBe("finale");
    if (finale?.kind === "finale") {
      expect(finale.data.summary.length).toBeGreaterThan(0);
      expect(finale.data.hasTracks).toBe(false);
    }

    expect(deck.period.from).toMatch(DATE_RE);
    expect(deck.period.to).toMatch(DATE_RE);
    for (const chapter of deck.chapters) {
      expect(chapter.period.from).toMatch(DATE_RE);
      expect(chapter.period.to).toMatch(DATE_RE);
    }
  });
});

describe("personal chat demo deck", () => {
  it("has 10 segments of 30 seconds in DM mode", () => {
    const deck = buildDemoDmDeck();
    expect(deck.mode).toBe("dm");
    expect(deck.year).toBe(2026);
    expect(deck.chatTitle).toBe("Аня и Миша");
    expect(deck.segments).toHaveLength(10);
    expect(deck.chapters).toHaveLength(3);
    expect(deck.participants).toHaveLength(2);
    for (const [index, segment] of deck.segments.entries()) {
      expect(segment.id).toBe(`s${String(index + 1).padStart(2, "0")}`);
      expect(segment.index).toBe(index);
      expect(segment.durationSec).toBe(30);
      expect(segment.slides.length).toBeGreaterThanOrEqual(1);
      expect(segment.slides.length).toBeLessThanOrEqual(2);
      expect(segment.slides[0]?.id).toBe(segment.id);
    }
    expect(deck.segments.reduce((sum, s) => sum + s.durationSec, 0)).toBe(300);
    const primary = deck.segments.map((segment) => segment.slides[0]);
    expect(primary.map((slide) => slide?.kind)).toEqual(EXPECTED_KINDS);
    const slides = deck.segments.flatMap((segment) => segment.slides);
    const ids = slides.map((slide) => slide.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^s[0-9]{2}$/);
    const extras = slides.filter((slide) => !/^s0[1-9]$|^s10$/.test(slide.id));
    expect(extras.map((slide) => slide.id)).toEqual([
      "s11",
      "s12",
      "s13",
      "s14",
      "s15",
      "s16",
      "s17",
    ]);
    expect(slides.filter((slide) => slide.kind === "riddle")).toHaveLength(2);
    expect(JSON.stringify(deck).toLowerCase()).not.toContain("заглушка");
  });

  it("contains pair balance, two-option riddles, pair words and roles", () => {
    const deck = buildDemoDmDeck();
    const slides = deck.segments.flatMap((segment) => segment.slides);
    const [prologue] = slides;
    expect(prologue?.kind).toBe("prologue");
    if (prologue?.kind === "prologue") {
      expect(prologue.data.msgCount).toBe(15600);
      expect(prologue.data.participantCount).toBe(2);
      expect(prologue.data.balance).toHaveLength(2);
      const balance = prologue.data.balance ?? [];
      expect(balance.reduce((sum, item) => sum + item.msgShare, 0)).toBeCloseTo(
        1,
        5,
      );
      expect(
        balance.reduce((sum, item) => sum + item.wordShare, 0),
      ).toBeCloseTo(1, 5);
    }

    const riddles = slides.filter((slide) => slide.kind === "riddle");
    expect(riddles).toHaveLength(2);
    for (const slide of riddles) {
      if (slide.kind !== "riddle") continue;
      expect(slide.data.options).toHaveLength(2);
      expect(
        slide.data.options.some(
          (option) => option.id === slide.data.correctOptionId,
        ),
      ).toBe(true);
    }

    const words = slides.find((slide) => slide.kind === "words");
    expect(words?.kind).toBe("words");
    if (words?.kind === "words") {
      expect(words.data.pairWords).not.toBeNull();
      expect(words.data.pairWords?.shared.length ?? 0).toBeGreaterThan(0);
      expect(words.data.pairWords?.personal).toHaveLength(2);
      expect(words.data.born.length).toBeGreaterThan(0);
      expect(words.data.died.length).toBeGreaterThan(0);
    }

    const mirror = slides.find((slide) => slide.kind === "mirror");
    expect(mirror?.kind).toBe("mirror");
    if (mirror?.kind === "mirror") {
      expect(mirror.data.selectable).toBe(true);
      expect(mirror.data.cards).toHaveLength(2);
      expect(mirror.data.pairRoles).toHaveLength(2);
      const ids = new Set(deck.participants.map((p) => p.id));
      for (const role of mirror.data.pairRoles ?? []) {
        expect(ids.has(role.participantId)).toBe(true);
      }
    }

    const finale = slides[slides.length - 1];
    expect(finale?.kind).toBe("finale");
    if (finale?.kind === "finale") {
      const summary = finale.data.summary;
      expect(
        summary.some(
          (item) => item.label === "сообщений" && item.value === 15600,
        ),
      ).toBe(true);
    }
  });

  it("is deterministic and returns a fresh copy each time", () => {
    const first = buildDemoDmDeck();
    const second = buildDemoDmDeck();
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    if (first.segments[0]?.slides[0]) {
      first.segments[0].slides[0].title = "changed";
    }
    expect(buildDemoDmDeck().segments[0]?.slides[0]?.title).not.toBe("changed");
  });
});

describe("export instructions", () => {
  it("has exactly 3 ordered steps", () => {
    expect(EXPORT_STEPS).toHaveLength(3);
    expect(new Set(EXPORT_STEPS.map((step) => step.id)).size).toBe(3);
    for (const step of EXPORT_STEPS) {
      expect(step.title.trim()).not.toBe("");
      expect(step.body.trim()).not.toBe("");
    }
    const all = EXPORT_STEPS.map((step) => `${step.title} ${step.body}`).join(
      " ",
    );
    expect(all).toContain("Telegram Desktop");
    expect(all).toContain("JSON");
    expect(all).toContain("result.json");
    expect(all).toContain("Сделать свой");
    expect(all.toLowerCase()).not.toContain("заглушка");
  });

  it("hints about Saved Messages and phone upload", () => {
    expect(SAVED_MESSAGES_HINT).toContain("result.json");
    expect(SAVED_MESSAGES_HINT).toContain("Избранное");
    expect(SAVED_MESSAGES_HINT).toContain("с телефона");
  });
});

describe("phone helper", () => {
  it("builds share text and payload for the current link", () => {
    const url = "https://wrapped.example/w/abc#key";
    expect(buildPhoneShareText(url)).toBe(
      `Открой Telegram Wrapped 2026 на компьютере: ${url}`,
    );
    expect(buildPhoneShareText(`  ${url}  `)).toBe(
      `Открой Telegram Wrapped 2026 на компьютере: ${url}`,
    );
    expect(buildPhoneSharePayload(url)).toEqual({
      title: "Telegram Wrapped 2026",
      text: `Открой Telegram Wrapped 2026 на компьютере: ${url}`,
      url,
    });
  });

  it("handles an empty url without a dangling separator", () => {
    expect(buildPhoneShareText("")).toBe(
      "Открой Telegram Wrapped 2026 на компьютере",
    );
    expect(buildPhoneSharePayload("  ")).toEqual({
      title: "Telegram Wrapped 2026",
      text: "Открой Telegram Wrapped 2026 на компьютере",
      url: "",
    });
  });

  it("mentions Saved Messages and phone upload in helper texts", () => {
    expect(PHONE_HELPER_TEXTS.shareTitle).toBe("Telegram Wrapped 2026");
    expect(PHONE_HELPER_TEXTS.savedMessagesHint).toContain("result.json");
    expect(PHONE_HELPER_TEXTS.savedMessagesHint).toContain("Избранное");
    expect(PHONE_HELPER_TEXTS.savedMessagesHint).toContain("с телефона");
  });
});
