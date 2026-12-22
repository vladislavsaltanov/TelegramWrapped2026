import type { DeckParticipant } from "@tgwrapped/contracts";

export interface RawParticipant {
  id: string;
  name: string | null;
  msgCount: number;
}

export interface ParticipantMapping {
  participants: DeckParticipant[];
  idMap: Map<string, string>;
}

export function mapParticipants(
  raw: readonly RawParticipant[],
  hideNames: boolean,
): ParticipantMapping {
  const participants: DeckParticipant[] = [];
  const idMap = new Map<string, string>();
  for (const [index, participant] of raw.slice(0, 50).entries()) {
    const id = `p${index + 1}`;
    idMap.set(participant.id, id);
    participants.push({
      id,
      name: hideNames ? null : participant.name,
      msgCount: participant.msgCount,
    });
  }
  return { participants, idMap };
}
