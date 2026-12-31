import type { DeckSlide } from "@tgwrapped/contracts";
import type { ComponentChildren, VNode } from "preact";
import { describe, expect, it } from "vitest";
import dmFixture from "../../fixtures/synthetic/dm/result.json" with {
  type: "json",
};
import topicsFixture from "../../fixtures/synthetic/topics/result.json" with {
  type: "json",
};
import { buildDeckAnalysis } from "../src/deck/analyzeDeck.ts";
import { buildDeck } from "../src/deck/buildDeck.ts";
import { TelegramStreamParser } from "../src/parser/parseTelegram.ts";
import type { MessageRecord } from "../src/shared/pipeline.ts";
import {
  ScratchReveal,
  ScratchRevealView,
} from "../src/ui/deck/ScratchReveal.tsx";
import {
  SlideDom,
  slideActCount,
  slideBeatDurationsMs,
} from "../src/ui/deck/SlideDom.tsx";
import { texts } from "../src/ui/texts.ts";

function renderText(vnode: ComponentChildren): string {
  const collect = (n: ComponentChildren): string => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return n.map(collect).join("");
    if (typeof n !== "object") return String(n);
    const v = n as VNode;
    if (v.type === ScratchReveal) {
      const p = v.props as Record<string, unknown>;
      return collect(
        ScratchRevealView({
          revealKey: String(p.revealKey ?? ""),
          ...(p.label !== undefined ? { label: String(p.label) } : {}),
          revealed: p.revealed === true,
          onReveal: () => {},
          children: (p.children as ComponentChildren) ?? null,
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
      (v.props as { children?: ComponentChildren }).children ?? "",
    );
  };
  return collect(vnode);
}

function analyze(fixture: unknown) {
  const messages: MessageRecord[] = [];
  const parser = new TelegramStreamParser({
    tz: "UTC",
    onMessageRecord: (record) => {
      messages.push(record);
    },
  });
  const raw = JSON.stringify(fixture);
  for (let offset = 0; offset < raw.length; offset += 64 * 1024) {
    parser.write(raw.slice(offset, offset + 64 * 1024));
  }
  const summary = parser.end();
  return {
    summary,
    analysis: buildDeckAnalysis(summary, messages),
  };
}

function allSlides(deck: ReturnType<typeof buildDeck>["deck"]) {
  return deck.segments.flatMap((segment) => segment.slides);
}

describe("flattened acts -> sub-slides", () => {
  for (const [name, fixture] of [
    ["group/topics", topicsFixture],
    ["dm", dmFixture],
  ] as const) {
    it(`${name}: slideActCount clamps cleanly and renders real content per beat`, () => {
      const { summary, analysis } = analyze(fixture);
      const { deck } = buildDeck(summary, undefined, analysis);
      for (const slide of allSlides(deck)) {
        const count = slideActCount(slide, deck.mode);
        expect(count).toBeGreaterThanOrEqual(1);
        const last = SlideDom({ slide, deck, actIndex: count - 1 });
        const over = SlideDom({ slide, deck, actIndex: count + 5 });
        // Beyond the last beat we clamp instead of rendering an empty screen.
        expect(renderText(over)).toBe(renderText(last));
        if (count > 1) {
          const beats = Array.from({ length: count }, (_, actIndex) =>
            renderText(SlideDom({ slide, deck, actIndex })),
          );
          // One idea per screen: beats must be distinct from each other.
          expect(new Set(beats).size).toBe(count);
        }
      }
    });
  }

  it("s16 (born/died) is one beat without the duplicated scratch pack", () => {
    const { summary, analysis } = analyze(dmFixture);
    const { deck } = buildDeck(summary, undefined, analysis);
    const s16 = allSlides(deck).find((s) => s.id === "s16");
    expect(s16?.kind).toBe("words");
    if (s16?.kind !== "words") return;
    expect(slideActCount(s16, deck.mode)).toBe(1);
    const tree = SlideDom({ slide: s16, deck, actIndex: 0 });
    const rendered = renderText(tree);
    expect(rendered).toContain(texts.slides.born);
    expect(rendered).toContain(texts.slides.died);
    expect(rendered).not.toContain(texts.scenes.wordsHeroLabel);
  });

  it("me leads participants so the finale belongs to the viewer", () => {
    const { summary, analysis } = analyze(dmFixture);
    const rawId = summary.participants[1]?.id;
    expect(rawId).toBeDefined();
    const { deck } = buildDeck(summary, undefined, analysis, {
      meId: rawId ?? null,
    });
    expect(deck.participants[0]?.name).toBe(
      summary.participants[1]?.name ?? null,
    );
    // Id mapping preserved, nothing dropped.
    expect(deck.participants).toHaveLength(
      deck.mode === "dm" ? 2 : deck.participants.length,
    );
  });

  it("record-hero slides s22/s23 come from the library without repeats", () => {
    const { summary, analysis } = analyze(dmFixture);
    const { deck } = buildDeck(summary, undefined, analysis);
    const heroSlides = allSlides(deck).filter(
      (s) => s.id === "s22" || s.id === "s23",
    );
    const libraryCodes: string[] = [];
    for (const slide of allSlides(deck) as DeckSlide[]) {
      if (slide.kind !== "record") continue;
      for (const record of slide.data.records) {
        if (record.code.startsWith("library:")) libraryCodes.push(record.code);
      }
    }
    expect(new Set(libraryCodes).size).toBe(libraryCodes.length);
    expect(heroSlides.length).toBeGreaterThanOrEqual(1);
  });

  it("finale has 3 beats ending on New Year wishes and keeps durations aligned", () => {
    const { summary, analysis } = analyze(dmFixture);
    const { deck } = buildDeck(summary, undefined, analysis);
    const finale = allSlides(deck).find((s) => s.kind === "finale");
    expect(finale).toBeDefined();
    if (!finale) return;
    expect(slideActCount(finale, deck.mode)).toBe(3);
    for (const slide of allSlides(deck)) {
      expect(slideBeatDurationsMs(slide, deck.mode)).toHaveLength(
        slideActCount(slide, deck.mode),
      );
    }
    const cardText = renderText(SlideDom({ slide: finale, deck, actIndex: 0 }));
    expect(cardText).toContain(texts.slides.finaleCard.achievementsTitle);
    const wishesText = renderText(
      SlideDom({ slide: finale, deck, actIndex: 2 }),
    );
    expect(wishesText).toContain(texts.slides.wishes.kicker);
    expect(wishesText).toContain(texts.slides.wishes.sign);
  });
});
