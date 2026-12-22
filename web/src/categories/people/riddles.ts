import type {
  ChatKind,
  DeckParticipant,
  RiddleData,
  RiddleOption,
} from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import type { MessageRecord } from "../../shared/pipeline.ts";
import {
  addWordSurface,
  createWordSurfaceAccumulator,
  type WordSurfaceAccumulator,
} from "../../text/surface.ts";
import { distinctAuthors } from "../story/scan.ts";
import {
  compareStrings,
  createHourClock,
  daysBetween,
  extractEmoji,
  forEachTopWordToken,
  hasPunctuation,
  isNightHour,
  median,
  peakHourOf,
  round4,
  shareOf,
  sortedMessages,
  truncate,
} from "./helpers.ts";
import { peopleTexts } from "./labels.ts";
import type { PeopleAnalysisInput } from "./types.ts";

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    const a = copy[i];
    const b = copy[j];
    if (a !== undefined && b !== undefined) {
      copy[i] = b;
      copy[j] = a;
    }
  }
  return copy;
}

function participantLabel(
  participants: readonly DeckParticipant[],
  id: string,
): string {
  const participant = participants.find((item) => item.id === id);
  return truncate(participant?.name ?? participant?.id ?? id, 120);
}

export function buildRiddleOptions(
  winnerId: string,
  participants: readonly DeckParticipant[],
  chatKind: ChatKind,
  rng: () => number = Math.random,
): RiddleOption[] | null {
  if (chatKind === "solo" || chatKind === "channel") return null;
  const winner = participants.find((item) => item.id === winnerId);
  if (!winner) return null;
  const others = participants.filter((item) => item.id !== winnerId);
  if (others.length === 0) return null;

  const minOptions = thresholds.riddles.minOptions;
  const maxOptions = thresholds.riddles.maxOptions;
  const activeCount = participants.filter(
    (item) => item.msgCount >= thresholds.common.minParticipantMessages,
  ).length;

  let target: number;
  if (chatKind === "dm") target = thresholds.riddles.optionsDm;
  else target = Math.min(maxOptions, Math.max(minOptions, activeCount));
  target = Math.min(target, participants.length);
  if (target < minOptions) return null;

  const activeOthers = shuffle(
    others.filter(
      (item) => item.msgCount >= thresholds.common.minParticipantMessages,
    ),
    rng,
  );
  const restOthers = shuffle(
    others.filter(
      (item) => item.msgCount < thresholds.common.minParticipantMessages,
    ),
    rng,
  );
  const pool = [...activeOthers, ...restOthers];
  const distractors = pool.slice(0, target - 1);
  if (distractors.length + 1 < minOptions) return null;

  const options: RiddleOption[] = [
    { id: winner.id, label: truncate(winner.name ?? winner.id, 200) },
    ...distractors.map((item) => ({
      id: item.id,
      label: truncate(item.name ?? item.id, 200),
    })),
  ];
  return shuffle(options, rng);
}

interface CrownWordEntry extends WordSurfaceAccumulator {
  authors: Set<string>;
  firstTs: number;
  firstDay: string;
  firstAuthorId: string;
}

export function buildCrownWordRiddle(
  input: PeopleAnalysisInput,
): RiddleData | null {
  const { messages, participants, meta, period } = input;
  if (meta.chatKind === "solo" || meta.chatKind === "channel") return null;
  const participantIds = new Set(participants.map((item) => item.id));
  if (participantIds.size < 2) return null;

  const cfg = thresholds.riddles.crownWord;
  const minAuthors = meta.chatKind === "dm" ? cfg.minAuthorsDm : cfg.minAuthors;
  interface CrownCandidate {
    norm: string;
    count: number;
    firstTs: number;
    firstAuthorId: string;
    firstDay: string;
    surface: string;
  }
  let best: CrownCandidate | null = null;
  const consider = (candidate: CrownCandidate): void => {
    if (
      best === null ||
      candidate.count > best.count ||
      (candidate.count === best.count && candidate.firstTs < best.firstTs) ||
      (candidate.count === best.count &&
        candidate.firstTs === best.firstTs &&
        compareStrings(candidate.norm, best.norm) < 0)
    ) {
      best = candidate;
    }
  };

  const shared = input.wordStats;
  if (shared !== undefined) {
    for (let id = 0; id < shared.norms.length; id += 1) {
      const norm = shared.norms[id];
      if (norm === undefined) continue;
      const count = shared.counts[id] ?? 0;
      if (count < cfg.minCount) continue;
      if (distinctAuthors(shared.authorMasks[id] ?? 0) < minAuthors) continue;
      const firstAuthorId = shared.firstAuthorId[id] ?? "";
      if (!participantIds.has(firstAuthorId)) continue;
      const firstDay = shared.firstDay[id] ?? "";
      const age = daysBetween(period.from, firstDay);
      if (!Number.isFinite(age) || age < cfg.minDaysFromStart) continue;
      consider({
        norm,
        count,
        firstTs: shared.firstTs[id] ?? 0,
        firstAuthorId,
        firstDay,
        surface: shared.surfaces[id] ?? norm,
      });
    }
  } else {
    const entries = new Map<string, CrownWordEntry>();
    for (const message of sortedMessages(messages)) {
      forEachTopWordToken(message.text, input.cache, (norm, raw) => {
        let entry = entries.get(norm);
        if (!entry) {
          entry = {
            ...createWordSurfaceAccumulator(),
            authors: new Set<string>(),
            firstTs: message.timestampSec,
            firstDay: message.day,
            firstAuthorId: message.authorId,
          };
          entries.set(norm, entry);
        }
        addWordSurface(entry, truncate(raw, 64));
        entry.authors.add(message.authorId);
      });
    }
    for (const [norm, entry] of entries) {
      if (entry.count < cfg.minCount) continue;
      if (entry.authors.size < minAuthors) continue;
      if (!participantIds.has(entry.firstAuthorId)) continue;
      const age = daysBetween(period.from, entry.firstDay);
      if (!Number.isFinite(age) || age < cfg.minDaysFromStart) continue;
      consider({
        norm,
        count: entry.count,
        firstTs: entry.firstTs,
        firstAuthorId: entry.firstAuthorId,
        firstDay: entry.firstDay,
        surface: entry.surface,
      });
    }
  }
  if (best === null) return null;
  const chosen: CrownCandidate = best;

  const options = buildRiddleOptions(
    chosen.firstAuthorId,
    participants,
    meta.chatKind,
    input.rng,
  );
  if (!options) return null;

  const word = truncate(chosen.surface, 64);
  const name = participantLabel(participants, chosen.firstAuthorId);
  const repeats = chosen.count - 1;
  return {
    riddle: "crownWord",
    question: truncate(peopleTexts.crownQuestion(word), 500),
    options,
    correctOptionId: chosen.firstAuthorId,
    reveal: truncate(
      peopleTexts.crownReveal(name, word, chosen.firstDay, repeats),
      500,
    ),
    detail: {
      word,
      firstAuthorId: chosen.firstAuthorId,
      firstDay: chosen.firstDay,
      totalCount: chosen.count,
      repeatCount: repeats,
      caption: peopleTexts.crownCaption,
    },
    revealAfterSec: thresholds.riddles.revealSeconds,
  };
}

export function buildNightOwlRiddle(
  input: PeopleAnalysisInput,
): RiddleData | null {
  const { messages, participants, meta } = input;
  if (meta.chatKind === "solo" || meta.chatKind === "channel") return null;
  const participantIds = new Set(participants.map((item) => item.id));
  if (participantIds.size < 2) return null;

  const cfg = thresholds.riddles.night;
  const hourOf = createHourClock(meta.tz);
  const stats = new Map<string, { nights: Set<string>; messages: number }>();
  let totalNightMessages = 0;

  for (const message of messages) {
    const hour = hourOf(message.timestampSec);
    if (!isNightHour(hour, cfg.startHour, cfg.endHour)) continue;
    totalNightMessages += 1;
    if (!participantIds.has(message.authorId)) continue;
    let entry = stats.get(message.authorId);
    if (!entry) {
      entry = { nights: new Set<string>(), messages: 0 };
      stats.set(message.authorId, entry);
    }
    entry.nights.add(message.day);
    entry.messages += 1;
  }
  if (totalNightMessages < cfg.minMessages) return null;

  let winnerId: string | null = null;
  let winnerNights = -1;
  let winnerMessages = -1;
  for (const [id, entry] of stats) {
    const nights = entry.nights.size;
    if (
      winnerId === null ||
      nights > winnerNights ||
      (nights === winnerNights && entry.messages > winnerMessages) ||
      (nights === winnerNights &&
        entry.messages === winnerMessages &&
        compareStrings(id, winnerId) < 0)
    ) {
      winnerId = id;
      winnerNights = nights;
      winnerMessages = entry.messages;
    }
  }
  if (winnerId === null) return null;

  const options = buildRiddleOptions(
    winnerId,
    participants,
    meta.chatKind,
    input.rng,
  );
  if (!options) return null;
  const name = participantLabel(participants, winnerId);
  return {
    riddle: "nightOwl",
    question: peopleTexts.nightQuestion,
    options,
    correctOptionId: winnerId,
    reveal: truncate(
      peopleTexts.nightReveal(name, winnerNights, winnerMessages),
      500,
    ),
    detail: {
      winnerId,
      nights: winnerNights,
      nightMessages: winnerMessages,
      totalNightMessages,
    },
    revealAfterSec: thresholds.riddles.revealSeconds,
  };
}

export function buildReviverRiddle(
  input: PeopleAnalysisInput,
): RiddleData | null {
  const { messages, participants, meta } = input;
  if (meta.chatKind === "solo" || meta.chatKind === "channel") return null;
  const participantIds = new Set(participants.map((item) => item.id));
  if (participantIds.size < 2) return null;

  const cfg = thresholds.riddles.reviver;
  const sorted = sortedMessages(messages);
  const repliesByTarget = new Map<number, MessageRecord[]>();
  for (const message of sorted) {
    if (message.replyToId === null) continue;
    const list = repliesByTarget.get(message.replyToId) ?? [];
    list.push(message);
    repliesByTarget.set(message.replyToId, list);
  }

  const counts = new Map<string, number>();
  const minGapSec = cfg.minSilenceHours * 3600;
  const maxReplySec = cfg.replyWithinHours * 3600;
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const previous = sorted[i - 1];
    if (!current || !previous) continue;
    if (current.timestampSec - previous.timestampSec < minGapSec) continue;
    if (!participantIds.has(current.authorId)) continue;
    const replies = repliesByTarget.get(current.id) ?? [];
    const revived = replies.some(
      (reply) =>
        reply.id !== current.id &&
        reply.timestampSec >= current.timestampSec &&
        reply.timestampSec - current.timestampSec <= maxReplySec,
    );
    if (!revived) continue;
    counts.set(current.authorId, (counts.get(current.authorId) ?? 0) + 1);
  }

  let winnerId: string | null = null;
  let winnerCount = -1;
  for (const [id, count] of counts) {
    if (
      winnerId === null ||
      count > winnerCount ||
      (count === winnerCount && compareStrings(id, winnerId) < 0)
    ) {
      winnerId = id;
      winnerCount = count;
    }
  }
  if (winnerId === null || winnerCount < cfg.minCount) return null;

  const options = buildRiddleOptions(
    winnerId,
    participants,
    meta.chatKind,
    input.rng,
  );
  if (!options) return null;
  const name = participantLabel(participants, winnerId);
  return {
    riddle: "reviver",
    question: peopleTexts.reviverQuestion,
    options,
    correctOptionId: winnerId,
    reveal: truncate(peopleTexts.reviverReveal(name, winnerCount), 500),
    detail: { winnerId, count: winnerCount },
    revealAfterSec: thresholds.riddles.revealSeconds,
  };
}

export function buildReplyFromPastRiddle(
  input: PeopleAnalysisInput,
): RiddleData | null {
  const { messages, participants, meta } = input;
  if (meta.chatKind === "solo" || meta.chatKind === "channel") return null;
  const participantIds = new Set(participants.map((item) => item.id));
  if (participantIds.size < 2) return null;

  const cfg = thresholds.riddles.replyFromPast;
  const sorted = sortedMessages(messages);
  const replyTargets = new Set<number>();
  for (const message of sorted) {
    if (message.replyToId !== null) replyTargets.add(message.replyToId);
  }
  const byId = new Map<number, MessageRecord>();
  if (replyTargets.size > 0) {
    for (const message of sorted) {
      if (replyTargets.has(message.id)) byId.set(message.id, message);
    }
  }

  let best: {
    reply: MessageRecord;
    target: MessageRecord;
    gapSec: number;
  } | null = null;
  for (const message of sorted) {
    if (message.replyToId === null) continue;
    const target = byId.get(message.replyToId);
    if (!target) continue;
    const gapSec = message.timestampSec - target.timestampSec;
    if (gapSec < cfg.minDays * 86_400) continue;
    if (!participantIds.has(message.authorId)) continue;
    if (best === null || gapSec > best.gapSec) {
      best = { reply: message, target, gapSec };
    }
  }
  if (!best) return null;

  const options = buildRiddleOptions(
    best.reply.authorId,
    participants,
    meta.chatKind,
    input.rng,
  );
  if (!options) return null;

  const gapDays = Math.floor(best.gapSec / 86_400);
  const replyName = participantLabel(participants, best.reply.authorId);
  const originalAuthorId = participantIds.has(best.target.authorId)
    ? best.target.authorId
    : null;
  const originalName =
    originalAuthorId === null
      ? peopleTexts.replyFromPastUnknownAuthor
      : participantLabel(participants, originalAuthorId);
  return {
    riddle: "replyFromPast",
    question: truncate(peopleTexts.replyFromPastQuestion(gapDays), 500),
    options,
    correctOptionId: best.reply.authorId,
    reveal: truncate(
      peopleTexts.replyFromPastReveal(replyName, originalName, gapDays),
      500,
    ),
    detail: {
      replyAuthorId: best.reply.authorId,
      originalAuthorId,
      gapDays,
    },
    revealAfterSec: thresholds.riddles.revealSeconds,
  };
}

interface FingerprintFeatureSet {
  participant: DeckParticipant;
  msgCount: number;
  emojiPer100: number;
  medianLength: number;
  punctuationShare: number;
  peakHour: number;
  topEmoji: Array<{ e: string; c: number }>;
}

type FeatureKey =
  "emojiPer100" | "medianLength" | "punctuationShare" | "peakHour";

const FINGERPRINT_FEATURES: readonly FeatureKey[] = [
  "emojiPer100",
  "medianLength",
  "punctuationShare",
  "peakHour",
];

export function buildFingerprintRiddle(
  input: PeopleAnalysisInput,
): RiddleData | null {
  const { messages, participants, meta } = input;
  if (meta.chatKind === "solo" || meta.chatKind === "channel") return null;
  if (participants.length < 2) return null;

  const cfg = thresholds.riddles.fingerprint;
  const hourOf = createHourClock(meta.tz);
  const byAuthor = new Map<string, MessageRecord[]>();
  for (const message of messages) {
    const list = byAuthor.get(message.authorId) ?? [];
    list.push(message);
    byAuthor.set(message.authorId, list);
  }

  const features: FingerprintFeatureSet[] = [];
  for (const participant of participants) {
    const list = byAuthor.get(participant.id) ?? [];
    if (list.length < thresholds.mirror.minMessagesForCard) continue;
    let emojiTotal = 0;
    const emojiCounts = new Map<string, number>();
    const lengths: number[] = [];
    const hours: number[] = [];
    for (const message of list) {
      lengths.push(message.text.length);
      hours.push(hourOf(message.timestampSec));
      for (const emoji of extractEmoji(message.text)) {
        emojiTotal += 1;
        emojiCounts.set(emoji, (emojiCounts.get(emoji) ?? 0) + 1);
      }
    }
    const topEmoji = [...emojiCounts.entries()]
      .map(([e, c]) => ({ e, c }))
      .sort((a, b) => b.c - a.c || compareStrings(a.e, b.e))
      .slice(0, cfg.emojiCount);
    features.push({
      participant,
      msgCount: list.length,
      emojiPer100: (emojiTotal / list.length) * 100,
      medianLength: median(lengths) ?? 0,
      punctuationShare: shareOf(list, (message) =>
        hasPunctuation(message.text),
      ),
      peakHour: peakHourOf(hours) ?? 0,
      topEmoji,
    });
  }
  if (features.length < 2) return null;

  let winner: {
    feature: FingerprintFeatureSet;
    distinctive: number;
    score: number;
  } | null = null;
  for (const feature of features) {
    const others = features.filter((item) => item !== feature);
    let distinctive = 0;
    let score = 0;
    for (const key of FINGERPRINT_FEATURES) {
      const own = feature[key];
      const values = others.map((item) => item[key]);
      const mean =
        values.reduce((sum, value) => sum + value, 0) / values.length;
      const variance =
        values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
        values.length;
      const std = Math.sqrt(variance);
      const diff = own - mean;
      if (std > 1e-9) {
        const z = Math.abs(diff / std);
        if (z >= cfg.minSigma) {
          distinctive += 1;
          score += z;
        }
      } else if (Math.abs(diff) > 1e-9) {
        distinctive += 1;
        score += (Math.abs(diff) / Math.max(Math.abs(mean), 1)) * 10;
      }
    }
    if (distinctive < cfg.minFeatures) continue;
    if (
      winner === null ||
      distinctive > winner.distinctive ||
      (distinctive === winner.distinctive && score > winner.score) ||
      (distinctive === winner.distinctive &&
        score === winner.score &&
        (feature.msgCount > winner.feature.msgCount ||
          (feature.msgCount === winner.feature.msgCount &&
            compareStrings(
              feature.participant.id,
              winner.feature.participant.id,
            ) < 0)))
    ) {
      winner = { feature, distinctive, score };
    }
  }
  if (!winner) return null;

  const winnerId = winner.feature.participant.id;
  const options = buildRiddleOptions(
    winnerId,
    participants,
    meta.chatKind,
    input.rng,
  );
  if (!options) return null;

  const emojiText =
    winner.feature.topEmoji.map((item) => item.e).join(" ") ||
    peopleTexts.noEmoji;
  const length = Math.round(winner.feature.medianLength * 10) / 10;
  const punctuationPct = Math.round(winner.feature.punctuationShare * 100);
  const peakHour = `${String(winner.feature.peakHour).padStart(2, "0")}:00`;
  const name = participantLabel(participants, winnerId);
  return {
    riddle: "fingerprint",
    question: truncate(
      peopleTexts.fingerprintQuestion(
        emojiText,
        length,
        punctuationPct,
        peakHour,
      ),
      500,
    ),
    options,
    correctOptionId: winnerId,
    reveal: truncate(
      peopleTexts.fingerprintReveal(
        name,
        emojiText,
        length,
        punctuationPct,
        peakHour,
      ),
      500,
    ),
    detail: {
      winnerId,
      emoji: emojiText,
      medianLength: length,
      punctuationShare: round4(winner.feature.punctuationShare),
      peakHour: winner.feature.peakHour,
    },
    revealAfterSec: thresholds.riddles.revealSeconds,
  };
}

export interface PeopleRiddles {
  crownWord: RiddleData | null;
  nightOwl: RiddleData | null;
  reviver: RiddleData | null;
  replyFromPast: RiddleData | null;
  fingerprint: RiddleData | null;
}

export function buildPeopleRiddles(
  input: PeopleAnalysisInput,
  options: { skipUnused?: boolean } = {},
): PeopleRiddles {
  return {
    crownWord: buildCrownWordRiddle(input),
    nightOwl: buildNightOwlRiddle(input),
    reviver: options.skipUnused ? null : buildReviverRiddle(input),
    replyFromPast: options.skipUnused ? null : buildReplyFromPastRiddle(input),
    fingerprint: options.skipUnused ? null : buildFingerprintRiddle(input),
  };
}
