import type {
  Aggregates,
  EmojiCount,
  MirrorData,
  RiddleData,
  TiltSummary,
  YearAggregates,
} from "@tgwrapped/contracts";
import {
  scrubEmotions,
  scrubMirrorCard,
  scrubRecordFact,
  scrubWindow,
} from "../deck/scrubDeck.ts";
import { sanitizeRecordsLibrary } from "../records/sanitize.ts";
import { createNameScrubber, type NameScrubber } from "../share/scrub.ts";
import type { DeckAnalysis } from "../shared/analysis.ts";
import type { VerifiedSettings } from "../ui/verify/logic.ts";

type Riddles = DeckAnalysis["riddles"];
type RiddleKey = keyof Riddles;
type Tilt = DeckAnalysis["tilt"];

function scrubEmoji(
  scrubber: NameScrubber,
  emoji: readonly EmojiCount[],
): EmojiCount[] {
  return emoji.map((item) =>
    scrubber.matches(item.e) ? { e: "—", c: item.c } : { e: item.e, c: item.c },
  );
}

function scrubAggregates(
  aggregates: Aggregates,
  scrubber: NameScrubber,
): Aggregates {
  const years: Record<string, YearAggregates> = {};
  for (const [year, agg] of Object.entries(aggregates.years)) {
    years[year] = {
      ...agg,
      topWords: scrubber.filterWords(agg.topWords),
      topEmoji: scrubEmoji(scrubber, agg.topEmoji),
    };
  }
  return { meta: { ...aggregates.meta }, years };
}

function scrubRiddle(
  scrubber: NameScrubber,
  riddle: RiddleData | null,
): RiddleData | null {
  if (riddle === null) return null;
  return {
    ...riddle,
    question: scrubber.scrub(riddle.question, "—"),
    options: riddle.options.map((option) => ({
      ...option,
      label: scrubber.scrub(option.label, "Участник"),
    })),
    reveal: scrubber.scrub(riddle.reveal, "—"),
    detail: Object.fromEntries(
      Object.entries(riddle.detail).map(([key, value]) => [
        key,
        typeof value === "string" ? scrubber.scrub(value, "—") : value,
      ]),
    ),
  };
}

function scrubRiddles(scrubber: NameScrubber, riddles: Riddles): Riddles {
  const next = { ...riddles };
  for (const key of Object.keys(next) as RiddleKey[]) {
    next[key] = scrubRiddle(scrubber, next[key]);
  }
  return next;
}

function scrubSigns(
  scrubber: NameScrubber,
  signs: Record<string, readonly string[]>,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [code, list] of Object.entries(signs)) {
    next[code] = list.map((sign) => scrubber.scrub(sign, sign));
  }
  return next;
}

function scrubTilt(scrubber: NameScrubber, tilt: Tilt): Tilt {
  const summary: TiltSummary = {
    ...tilt.summary,
    label: scrubber.scrub(tilt.summary.label, tilt.summary.label),
    signs: tilt.summary.signs.map((sign) => scrubber.scrub(sign, sign)),
    confidenceNote: scrubber.scrub(
      tilt.summary.confidenceNote,
      tilt.summary.confidenceNote,
    ),
  };
  return {
    ...tilt,
    summary,
    shares: { ...tilt.shares },
    conversations: tilt.conversations.map((conversation) => ({
      ...conversation,
      signs: scrubSigns(scrubber, conversation.signs),
    })),
    byChapter: tilt.byChapter.map((chapter) => ({
      ...chapter,
      shares: { ...chapter.shares },
    })),
  };
}

function scrubMirror(scrubber: NameScrubber, mirror: MirrorData): MirrorData {
  return {
    ...mirror,
    selectable: false,
    participants: mirror.participants.map((participant) => ({
      ...participant,
      name: null,
    })),
    cards: mirror.cards.map((card) => scrubMirrorCard(scrubber, card)),
    pairRoles:
      mirror.pairRoles === null
        ? null
        : mirror.pairRoles.map((role) => ({
            ...role,
            role: scrubber.scrub(role.role, role.role),
            evidence: scrubber.scrub(role.evidence, role.evidence),
          })),
    ...(mirror.emotions === undefined
      ? {}
      : { emotions: scrubEmotions(scrubber, mirror.emotions) }),
  };
}

function scrubAnalysis(
  analysis: DeckAnalysis,
  scrubber: NameScrubber,
  names: readonly (string | null | undefined)[],
): DeckAnalysis {
  const typo = analysis.typoOfYear;
  const typoHidden =
    typo !== null &&
    [typo.typo, typo.correct, typo.typoKey, typo.correctKey].some((value) =>
      scrubber.matches(value),
    );
  return {
    ...analysis,
    ...(analysis.recordsLibrary === undefined
      ? {}
      : {
          recordsLibrary: sanitizeRecordsLibrary(analysis.recordsLibrary, {
            hideNames: true,
            hideDates: false,
            names,
          }),
        }),
    chapters: {
      ...analysis.chapters,
      chapters: analysis.chapters.chapters.map((chapter) => ({
        ...chapter,
        name: scrubber.scrub(chapter.name, "Глава"),
        topWords: scrubber.filterWords(chapter.topWords),
        record: chapter.record
          ? scrubRecordFact(scrubber, chapter.record)
          : null,
      })),
    },
    spikeDay: {
      ...analysis.spikeDay,
      unusualWords: scrubber.filterWords(analysis.spikeDay.unusualWords),
      secondSpike:
        analysis.spikeDay.secondSpike === null
          ? null
          : {
              ...analysis.spikeDay.secondSpike,
              unusualWords: scrubber.filterWords(
                analysis.spikeDay.secondSpike.unusualWords,
              ),
            },
    },
    wordLifecycle: {
      born: scrubber.filterWords(analysis.wordLifecycle.born),
      died: scrubber.filterWords(analysis.wordLifecycle.died),
    },
    thenNow:
      analysis.thenNow === null
        ? null
        : {
            before: scrubWindow(scrubber, analysis.thenNow.before),
            after: scrubWindow(scrubber, analysis.thenNow.after),
          },
    typoOfYear: typoHidden || typo === null ? null : { ...typo },
    riddles: scrubRiddles(scrubber, analysis.riddles),
    tilt: scrubTilt(scrubber, analysis.tilt),
    mirror: scrubMirror(scrubber, analysis.mirror),
    ...(analysis.monthlyTop === undefined
      ? {}
      : {
          monthlyTop: analysis.monthlyTop
            .map((entry) => ({
              month: entry.month,
              words: scrubber.filterWords(entry.words),
            }))
            .filter((entry) => entry.words.length >= 3),
        }),
    ...(analysis.pairWords === undefined || analysis.pairWords === null
      ? {}
      : {
          pairWords: {
            shared: scrubber.filterWords(analysis.pairWords.shared),
            personal: analysis.pairWords.personal
              .map((item) => ({
                participantId: item.participantId,
                words: scrubber.filterWords(item.words),
              }))
              .filter((item) => item.words.length > 0),
          },
        }),
  };
}

/** Scrub hidden names from the stats checkpoint when hideNames is on. */
export function scrubStatsCheckpointForHideNames(
  aggregates: Aggregates,
  analysis: DeckAnalysis,
  names: readonly (string | null | undefined)[],
): { aggregates: Aggregates; analysis: DeckAnalysis } {
  const scrubber = createNameScrubber(names);
  if (!scrubber.hasNames) return { aggregates, analysis };
  return {
    aggregates: scrubAggregates(aggregates, scrubber),
    analysis: scrubAnalysis(analysis, scrubber, names),
  };
}

/** Scrub hidden names from the saved verification settings when hideNames is on. */
export function scrubVerifySettingsForHideNames(
  settings: VerifiedSettings,
  names: readonly (string | null | undefined)[],
): VerifiedSettings {
  const scrubber = createNameScrubber(names);
  return {
    ...settings,
    chat: { ...settings.chat, name: null },
    participants: settings.participants.map((participant) => ({
      ...participant,
      name: null,
    })),
    chapters: settings.chapters.map((chapter) => ({
      ...chapter,
      name: scrubber.scrub(chapter.name, `Глава ${chapter.index + 1}`),
    })),
    privacy: { ...settings.privacy },
  };
}
