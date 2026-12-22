import type {
  Deck,
  DeckParticipant,
  DeckSlide,
  PrivacyToggles,
  PrologueData,
} from "@tgwrapped/contracts";
import type { TelegramChatSummary } from "../parser/parseTelegram.ts";
import { texts } from "../ui/texts.ts";

export interface ProbeDeck {
  deck: Deck;
  slide: DeckSlide;
}

const DEFAULT_PRIVACY: PrivacyToggles = {
  hideNames: false,
  hideQuotes: true,
  hideDates: false,
};

/** Minimal single-slide deck for the L1 vertical slice. */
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
