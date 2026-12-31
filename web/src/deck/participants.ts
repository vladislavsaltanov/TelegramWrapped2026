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

interface YearParticipantSource {
  participants: readonly RawParticipant[];
  aggregates?: {
    years: Record<
      string,
      { participants: Record<string, { msgCount: number }> }
    >;
  };
}

/**
 * Participants of the wrapped year only, ranked by that year's message count.
 *
 * `summary.participants` counts the whole export, so a multi-year result.json
 * would otherwise rank people by all-time volume and report all-time totals.
 * Names still come from the export-wide list (a participant may have been
 * renamed between years); authors without messages in the year are dropped.
 */
export function yearParticipants(
  summary: YearParticipantSource,
  year: number,
): RawParticipant[] {
  const yearAgg = summary.aggregates?.years[String(year)];
  if (!yearAgg) return [...summary.participants];

  const names = new Map<string, string | null>();
  for (const participant of summary.participants) {
    names.set(participant.id, participant.name);
  }

  const scoped: RawParticipant[] = [];
  for (const [id, info] of Object.entries(yearAgg.participants)) {
    const msgCount = info.msgCount;
    if (!Number.isFinite(msgCount) || msgCount <= 0) continue;
    scoped.push({ id, name: names.get(id) ?? null, msgCount });
  }
  scoped.sort((a, b) => b.msgCount - a.msgCount || a.id.localeCompare(b.id));
  return scoped;
}
