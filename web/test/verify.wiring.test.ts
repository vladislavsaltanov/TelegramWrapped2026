import { describe, expect, it } from "vitest";
import topicsFixture from "../../fixtures/synthetic/topics/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import { slideToText } from "../src/render/renderSlide.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import {
  scrubStatsCheckpointForHideNames,
  scrubVerifySettingsForHideNames,
} from "../src/state/scrub.ts";
import {
  confirmVerifyState,
  createVerifyState,
  renameChapter,
  setMe,
  setPrivacy,
} from "../src/ui/verify/logic.ts";

function parseFixture() {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (record) => {
      messages.push(record);
    },
  });
  const text = JSON.stringify(topicsFixture);
  for (let offset = 0; offset < text.length; offset += 64 * 1024) {
    parser.write(text.slice(offset, offset + 64 * 1024));
  }
  const summary = parser.end();
  const analysis = buildDeckAnalysis(summary, messages);
  return { summary, analysis, messages };
}

describe("verification settings wiring", () => {
  it("applies verified period, chapter names and meId to the deck", () => {
    const { summary, analysis } = parseFixture();
    const year = analysis.year;
    const period = {
      year,
      from: `${year}-01-01`,
      to: summary.lastMessageDay ?? `${year}-12-31`,
    };
    const me = summary.participants[1];
    if (!me) throw new Error("fixture needs two participants");
    const chapters = [
      { index: 0, name: "Моя глава" },
      { index: 1, name: "Вторая глава" },
      { index: 2, name: "Третья глава" },
    ];

    const defaultDeck = buildDeck(summary, undefined, analysis);
    const defaultMirror = defaultDeck.slides.find(
      (slide) => slide.kind === "mirror",
    );
    if (defaultMirror?.kind !== "mirror") throw new Error("missing mirror");

    const { deck, slides } = buildDeck(summary, undefined, analysis, {
      chapters,
      period,
      meId: me.id,
    });
    expect(deck.period).toEqual({ from: period.from, to: period.to });
    expect(deck.chapters.map((chapter) => chapter.name)).toEqual([
      "Моя глава",
      "Вторая глава",
      "Третья глава",
    ]);
    const chapterSlide = slides.find((slide) => slide.id === "s02");
    if (chapterSlide?.kind !== "chapter") throw new Error("missing chapter");
    expect(chapterSlide.title).toBe("Моя глава");
    expect(chapterSlide.data.name).toBe("Моя глава");

    const mirror = slides.find((slide) => slide.id === "s09");
    if (mirror?.kind !== "mirror") throw new Error("missing mirror");
    expect(mirror.data.cards[0]?.participantId).toBe("p2");
    expect(defaultMirror.data.cards[0]?.participantId).toBe("p1");
    expect(slideToText(mirror)).toContain(me.name ?? "");
  });

  it("hides names in deck and checkpoints but keeps no message text in checkpoints", () => {
    const { summary, analysis, messages } = parseFixture();
    const base = createVerifyState(summary, {
      exportMode: "single",
      chapters: analysis.chapters.chapters.map((chapter) => ({
        name: chapter.name,
      })),
      year: analysis.year,
    });
    const me = summary.participants[0];
    if (!me) throw new Error("fixture needs a participant");
    let state = setMe(base, me.id);
    state = renameChapter(state, 0, "Вера и Борис");
    state = setPrivacy(state, "hideNames", true);
    const confirmed = confirmVerifyState(state);
    if (!confirmed.ok) throw new Error("verification must pass");
    const settings = confirmed.settings;
    const names = [
      ...summary.participants.map((participant) => participant.name),
      summary.chat.name,
    ];

    const rawAnalysis = JSON.stringify(analysis);
    expect(rawAnalysis).toContain("Вера");

    const scrubbed = scrubStatsCheckpointForHideNames(
      summary.aggregates,
      analysis,
      names,
    );
    const savedSettings = scrubVerifySettingsForHideNames(settings, names);
    const { deck, slides } = buildDeck(summary, settings.privacy, analysis, {
      chapters: settings.chapters,
      period: settings.period,
      meId: settings.meId,
    });
    const payload = JSON.stringify({
      deck,
      slides,
      stats: scrubbed,
      settings: savedSettings,
    });
    for (const name of ["Вера", "Борис", "Гоша", "Аня", "Синтетика"]) {
      expect(payload).not.toContain(name);
    }
    expect(savedSettings.chat.name).toBeNull();
    expect(
      savedSettings.participants.every(
        (participant) => participant.name === null,
      ),
    ).toBe(true);
    expect(deck.chatTitle).toBeNull();
    expect(deck.chapters[0]?.name.length).toBeGreaterThan(0);

    const canary = messages.find(
      (message) => message.text.length > 20 && message.text.includes(" "),
    );
    if (!canary) throw new Error("fixture needs a long message");
    const rawCheckpoint = JSON.stringify({
      aggregates: summary.aggregates,
      analysis,
    });
    expect(rawCheckpoint).not.toContain(canary.text);
    expect(payload).not.toContain(canary.text);
  });
});
