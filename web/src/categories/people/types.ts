import type { DeckParticipant } from "@tgwrapped/contracts";
import type { ChatMeta, MessageRecord } from "../../shared/pipeline.ts";

export interface PeoplePeriod {
  from: string;
  to: string;
}

export interface PeopleAnalysisInput {
  messages: readonly MessageRecord[];
  participants: readonly DeckParticipant[];
  meta: Pick<ChatMeta, "chatKind" | "tz">;
  period: PeoplePeriod;
  rng?: () => number;
}

export interface TiltChapterInput {
  index: number;
  period: PeoplePeriod;
}

export interface TiltInput extends PeopleAnalysisInput {
  chapters?: readonly TiltChapterInput[];
}
