import type {
  RecordsGuessOption,
  RecordsLibrary,
  RecordsLibraryItem,
  RecordsRow,
} from "@tgwrapped/contracts";
import { createNameScrubber, type NameScrubber } from "../share/scrub.ts";

const FULL_DATE_RE = /(?<!\d)(\d{4}-(?:0[1-9]|1[0-2]))-\d{2}(?!\d)/gu;

export interface RecordsSanitizeOptions {
  hideNames: boolean;
  hideDates: boolean;
  names: readonly (string | null | undefined)[];
}

/**
 * Applies local privacy toggles to the records library:
 * - hideNames: scrubs participant names in free strings; people labels come from
 *   deck.participants (already name=null under hideNames) via participantId.
 * - hideDates: reduces YYYY-MM-DD dates to YYYY-MM (same rule as LinkPayload).
 */
export function sanitizeRecordsLibrary(
  lib: RecordsLibrary,
  options: RecordsSanitizeOptions,
): RecordsLibrary {
  const scrubber: NameScrubber | null = options.hideNames
    ? createNameScrubber(options.names)
    : null;

  const txPlain = (s: string): string => {
    let out = s;
    if (options.hideDates) out = out.replace(FULL_DATE_RE, "$1");
    return out;
  };

  const txScrub = (s: string, fallback: string): string => {
    let out = txPlain(s);
    if (scrubber) out = scrubber.scrub(out, fallback);
    return out;
  };

  const cleanRow = (row: RecordsRow): RecordsRow | null => {
    const label = txScrub(row.label, "");
    const value =
      typeof row.value === "string" ? txScrub(row.value, "—") : row.value;
    if (label.trim() === "" && !row.participantId && !row.targetParticipantId) {
      // Word/bigram/URL label got removed by name scrubber — omit empty row.
      return null;
    }
    const out: RecordsRow = { label: label.slice(0, 120), value };
    if (row.participantId) out.participantId = row.participantId;
    if (row.targetParticipantId)
      out.targetParticipantId = row.targetParticipantId;
    return out;
  };

  const cleanList = (rows: readonly RecordsRow[] | undefined, max: number) => {
    if (!rows) return undefined;
    const out: RecordsRow[] = [];
    for (const r of rows) {
      const c = cleanRow(r);
      if (c) out.push(c);
      if (out.length >= max) break;
    }
    return out.length > 0 ? out : undefined;
  };

  const items: RecordsLibraryItem[] = lib.items.map((item) => {
    const next: RecordsLibraryItem = {
      num: item.num,
      code: item.code,
      group: item.group,
      title: txScrub(item.title, item.title).slice(0, 120),
      available: item.available,
      value:
        typeof item.value === "string" ? txScrub(item.value, "—") : item.value,
    };
    if (typeof next.value === "string" && next.value.trim() === "") {
      next.value = "—";
    }
    if (item.participantId) next.participantId = item.participantId;
    if (item.targetParticipantId)
      next.targetParticipantId = item.targetParticipantId;
    if (item.context) next.context = txScrub(item.context, "").slice(0, 240);
    if (item.detail) next.detail = txScrub(item.detail, "").slice(0, 240);
    if (item.reason) next.reason = txScrub(item.reason, "").slice(0, 200);
    if (item.grid) next.grid = [...item.grid];

    const facts = cleanList(item.facts, 6);
    if (facts) next.facts = facts;
    const rows = cleanList(item.rows, 20);
    if (rows) next.rows = rows;
    if (item.monthly) {
      next.monthly = item.monthly.slice(0, 12).map((m) => ({
        month: m.month,
        label: txScrub(m.label, "").slice(0, 40),
        value: typeof m.value === "string" ? txScrub(m.value, "—") : m.value,
      }));
    }
    if (item.guess) {
      const options: RecordsGuessOption[] = item.guess.options.map((o) => {
        const out: RecordsGuessOption = {
          id: o.id,
          label: txScrub(o.label, "").slice(0, 120),
        };
        if (o.participantId) out.participantId = o.participantId;
        return out;
      });
      next.guess = {
        question: txScrub(item.guess.question, "").slice(0, 200),
        options,
        correctOptionId: item.guess.correctOptionId,
      };
    }
    return next;
  });

  return {
    totalAvailable: lib.totalAvailable,
    featuredNums: [...lib.featuredNums],
    items,
  };
}
