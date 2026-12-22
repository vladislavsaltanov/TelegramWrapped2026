import type { ChatKind } from "@tgwrapped/contracts";
import { describe, expect, it } from "vitest";
import { buildDeck } from "../src/deck/buildDeck.ts";
import type { TelegramChatSummary } from "../src/parser/parseTelegram.ts";

function summary(kind: ChatKind, people: number): TelegramChatSummary {
  const participants = Array.from({ length: people }, (_, index) => ({
    id: `user${index + 1}`,
    name: `Участник ${index + 1}`,
    msgCount: 100 - index,
  }));
  return {
    chat: { id: "1", name: "Синтетика", type: "private_supergroup", kind },
    tz: "UTC",
    msgCount: 300,
    activeDays: 20,
    participantCount: people,
    firstMessage: { day: "2026-01-01", authorId: participants[0]?.id ?? null },
    firstMessageDay: "2026-01-01",
    lastMessageDay: "2026-12-31",
    participants,
    meId: null,
  };
}

describe("release gate: no stub slides", () => {
  it("fails if any slide is still marked as заглушка", () => {
    const cases: Array<[ChatKind, number]> = [
      ["group", 4],
      ["dm", 2],
      ["solo", 1],
      ["channel", 1],
    ];
    const stubSlides: string[] = [];
    for (const [kind, people] of cases) {
      const { deck } = buildDeck(summary(kind, people));
      for (const segment of deck.segments) {
        for (const slide of segment.slides) {
          const text = `${slide.title} ${slide.subtitle ?? ""} ${JSON.stringify(slide.data)}`;
          if (text.toLowerCase().includes("заглушка")) {
            stubSlides.push(`${kind}/${slide.id}/${slide.kind}`);
          }
        }
      }
    }
    expect(stubSlides).toEqual([]);
  });
});
