import type {
  DeckParticipant,
  EmojiCount,
  Fingerprint,
  MirrorAxis,
  MirrorCard,
  MirrorData,
  MirrorWindow,
  PairRole,
  PsychotypeCode,
  SuperpowerCode,
  WordCount,
} from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import { buildLocalMirrorHighlights } from "../../deck/mirrorHighlights.ts";
import type { MessageRecord } from "../../shared/pipeline.ts";
import { WordCache } from "../../text/cache.ts";
import {
  addWordSurface,
  createWordSurfaceAccumulator,
  type WordSurfaceAccumulator,
} from "../../text/surface.ts";
import {
  becameWindows,
  clamp01,
  compareStrings,
  createHourClock,
  extractEmoji,
  forEachTopWordToken,
  isCapsMessage,
  isNightHour,
  median,
  peakHourOf,
  round4,
  sortedMessages,
  truncate,
} from "./helpers.ts";
import {
  CONDITIONAL_TYPE_SUFFIX,
  peopleTexts,
  psychotypeLabels,
  superpowerLabels,
} from "./labels.ts";
import { scoreConversation, splitConversations } from "./tilt.ts";
import type { PeopleAnalysisInput } from "./types.ts";

const defaultPeopleCache = new WordCache();

interface BaseCard {
  participant: DeckParticipant;
  msgCount: number;
  messages: MessageRecord[];
  fingerprint: Fingerprint;
  favoriteWords: WordCount[] | null;
  became: { before: MirrorWindow; after: MirrorWindow } | null;
  axes: MirrorAxis[];
}

function axisValue(axes: readonly MirrorAxis[], code: string): number {
  return axes.find((axis) => axis.code === code)?.value ?? 0;
}

function buildWindow(
  messages: readonly MessageRecord[],
  hourOf: (ts: number) => number,
  newWord: string | null,
): MirrorWindow {
  const lengths = messages.map((message) => message.text.length);
  const hours = messages.map((message) => hourOf(message.timestampSec));
  const emojiCounts = new Map<string, number>();
  for (const message of messages) {
    for (const emoji of extractEmoji(message.text)) {
      emojiCounts.set(emoji, (emojiCounts.get(emoji) ?? 0) + 1);
    }
  }
  const topEmoji: EmojiCount[] = [...emojiCounts.entries()]
    .map(([e, c]) => ({ e, c }))
    .sort((a, b) => b.c - a.c || compareStrings(a.e, b.e))
    .slice(0, 10);
  return {
    medianLength: median(lengths),
    peakHour: peakHourOf(hours),
    topEmoji,
    newWord,
  };
}

function computeNewWord(
  before: readonly MessageRecord[],
  after: readonly MessageRecord[],
  cache?: WordCache,
  beforeFlags?: readonly number[],
  wordIds?: ReadonlyMap<string, number>,
): string | null {
  const beforeWords = new Set<string>();
  if (beforeFlags === undefined || wordIds === undefined) {
    for (const message of before) {
      forEachTopWordToken(message.text, cache ?? defaultPeopleCache, (norm) => {
        beforeWords.add(norm);
      });
    }
  }
  const counts = new Map<string, WordSurfaceAccumulator>();
  for (const message of after) {
    forEachTopWordToken(
      message.text,
      cache ?? defaultPeopleCache,
      (norm, raw) => {
        if (beforeFlags !== undefined && wordIds !== undefined) {
          const id = wordIds.get(norm);
          if (id !== undefined && beforeFlags[id] === 1) return;
        } else if (beforeWords.has(norm)) {
          return;
        }
        let entry = counts.get(norm);
        if (!entry) {
          entry = createWordSurfaceAccumulator();
          counts.set(norm, entry);
        }
        addWordSurface(entry, truncate(raw, 64));
      },
    );
  }
  let best: { surface: string; count: number } | null = null;
  for (const entry of counts.values()) {
    if (
      best === null ||
      entry.count > best.count ||
      (entry.count === best.count &&
        compareStrings(entry.surface, best.surface) < 0)
    ) {
      best = { surface: entry.surface, count: entry.count };
    }
  }
  return best?.surface ?? null;
}

function favoriteWordsOf(
  messages: readonly MessageRecord[],
  cache?: WordCache,
): WordCount[] | null {
  const counts = new Map<string, WordSurfaceAccumulator>();
  for (const message of messages) {
    forEachTopWordToken(
      message.text,
      cache ?? defaultPeopleCache,
      (norm, raw) => {
        let entry = counts.get(norm);
        if (!entry) {
          entry = createWordSurfaceAccumulator();
          counts.set(norm, entry);
        }
        addWordSurface(entry, truncate(raw, 64));
      },
    );
  }
  const words: WordCount[] = [];
  for (const entry of counts.values()) {
    words.push({ w: entry.surface, c: entry.count });
  }
  words.sort((a, b) => b.c - a.c || compareStrings(a.w, b.w));
  const top = words.slice(0, 5);
  return top.length > 0 ? top : null;
}

function buildAxes(
  fingerprint: Fingerprint,
  authorActiveDays: number,
  totalActiveDays: number,
  focus: number,
): MirrorAxis[] {
  const capSec = thresholds.common.latencyCapHours * 3600;
  const replySpeed =
    fingerprint.medianReplySec === null
      ? 0
      : clamp01(1 - Math.min(fingerprint.medianReplySec, capSec) / capSec);
  const volume = clamp01(fingerprint.medianLength / 200);
  const regularity =
    totalActiveDays > 0 ? clamp01(authorActiveDays / totalActiveDays) : 0;
  const expressiveness = clamp01(
    0.5 * Math.min(fingerprint.emojiPer100 / 100, 1) +
      0.25 * fingerprint.parenthesesShare +
      0.25 * fingerprint.capsShare,
  );
  return [
    { code: "initiative", value: round4(fingerprint.initiatedShare) },
    { code: "replySpeed", value: round4(replySpeed) },
    { code: "volume", value: round4(volume) },
    { code: "night", value: round4(fingerprint.nightShare) },
    { code: "regularity", value: round4(regularity) },
    { code: "expressiveness", value: round4(expressiveness) },
    { code: "focus", value: round4(focus) },
  ];
}

function buildType(axes: readonly MirrorAxis[]): MirrorCard["type"] {
  const night = axisValue(axes, "night");
  const expressiveness = axisValue(axes, "expressiveness");
  const initiative = axisValue(axes, "initiative");
  const volume = axisValue(axes, "volume");
  const regularity = axisValue(axes, "regularity");
  const replySpeed = axisValue(axes, "replySpeed");

  let code: PsychotypeCode;
  let evidenceCodes: string[];
  if (night >= 0.4) {
    code = "owl";
    evidenceCodes = ["night", "regularity"];
  } else if (expressiveness >= 0.5) {
    code = "memeologist";
    evidenceCodes = ["expressiveness", "volume"];
  } else if (initiative >= 0.45) {
    code = "instigator";
    evidenceCodes = ["initiative", "volume"];
  } else if (volume >= 0.5) {
    code = "archivist";
    evidenceCodes = ["volume", "regularity"];
  } else if (volume < 0.25 && initiative < 0.3) {
    code = "silenceKeeper";
    evidenceCodes = ["volume", "initiative"];
  } else if (replySpeed >= 0.7 && regularity >= 0.5) {
    code = "companion";
    evidenceCodes = ["replySpeed", "regularity"];
  } else {
    code = "companion";
    evidenceCodes = ["replySpeed", "regularity"];
  }
  const evidence: MirrorAxis[] = evidenceCodes.map((axisCode) => ({
    code: axisCode,
    value: round4(axisValue(axes, axisCode)),
  }));
  return {
    code,
    label: `${psychotypeLabels[code]}${CONDITIONAL_TYPE_SUFFIX}`,
    evidence,
  };
}

const SUPERPOWER_FEATURES: ReadonlyArray<{
  code: Exclude<SuperpowerCode, "universal">;
  value: (fingerprint: Fingerprint) => number | null;
}> = [
  { code: "initiator", value: (fp) => fp.initiatedShare },
  {
    code: "fastReply",
    value: (fp) => (fp.medianReplySec === null ? null : -fp.medianReplySec),
  },
  { code: "longMessages", value: (fp) => fp.medianLength },
  {
    code: "emoji",
    value: (fp) => fp.emojiPer100 + fp.stickerShare * 100,
  },
  { code: "night", value: (fp) => fp.nightShare },
  { code: "voice", value: (fp) => fp.voiceShare },
  { code: "questions", value: (fp) => fp.questionShare },
];

function buildSuperpower(
  own: Fingerprint,
  others: readonly Fingerprint[],
): MirrorCard["superpower"] {
  if (others.length === 0) return null;
  let best: {
    code: Exclude<SuperpowerCode, "universal">;
    score: number;
    evidence: number;
  } | null = null;
  for (const feature of SUPERPOWER_FEATURES) {
    const ownValue = feature.value(own);
    if (ownValue === null) continue;
    const otherValues: number[] = [];
    for (const other of others) {
      const value = feature.value(other);
      if (value !== null) otherValues.push(value);
    }
    if (otherValues.length === 0) continue;
    const mean =
      otherValues.reduce((sum, value) => sum + value, 0) / otherValues.length;
    const variance =
      otherValues.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      otherValues.length;
    const std = Math.sqrt(variance);
    const diff = ownValue - mean;
    if (diff <= 0) continue;
    let score: number;
    if (std > 1e-9) {
      const z = diff / std;
      if (z < 1) continue;
      score = z;
    } else {
      const rel = diff / Math.max(Math.abs(mean), 0.05);
      if (rel < 0.05) continue;
      score = 1 + rel;
    }
    if (best === null || score > best.score) {
      best = { code: feature.code, score, evidence: ownValue };
    }
  }
  if (best === null) {
    return {
      code: "universal",
      label: superpowerLabels.universal,
      evidence: 0,
    };
  }
  return {
    code: best.code,
    label: superpowerLabels[best.code],
    evidence: round4(best.evidence),
  };
}

const TWIN_FEATURES: ReadonlyArray<(fp: Fingerprint) => number> = [
  (fp) => fp.emojiPer100,
  (fp) => fp.medianLength,
  (fp) => fp.parenthesesShare,
  (fp) => fp.capsShare,
  (fp) => fp.questionShare,
  (fp) => fp.voiceShare,
  (fp) => fp.stickerShare,
  (fp) => fp.nightShare,
  (fp) => fp.medianReplySec ?? 0,
  (fp) => fp.initiatedShare,
];

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 && normB === 0) return 1;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function buildTwinVectors(fingerprints: readonly Fingerprint[]): number[][] {
  if (fingerprints.length === 0) return [];
  const raw = fingerprints.map((fp) => TWIN_FEATURES.map((get) => get(fp)));
  const dims = TWIN_FEATURES.length;
  const mins = new Array<number>(dims).fill(Number.POSITIVE_INFINITY);
  const maxs = new Array<number>(dims).fill(Number.NEGATIVE_INFINITY);
  for (const vector of raw) {
    for (let d = 0; d < dims; d += 1) {
      const value = vector[d] ?? 0;
      if (value < (mins[d] ?? 0)) mins[d] = value;
      if (value > (maxs[d] ?? 0)) maxs[d] = value;
    }
  }
  return raw.map((vector) =>
    vector.map((value, d) => {
      const min = mins[d] ?? 0;
      const max = maxs[d] ?? 0;
      return max - min > 1e-9 ? (value - min) / (max - min) : 0;
    }),
  );
}

interface MirrorComputation {
  data: MirrorData;
  cards: MirrorCard[];
}

function computeMirror(input: PeopleAnalysisInput): MirrorComputation {
  const { messages, participants, meta, period } = input;
  const hourOf = createHourClock(meta.tz);
  const sorted = sortedMessages(messages);
  const byId = new Map<number, MessageRecord>();
  const replyTargets = new Set<number>();
  for (const message of sorted) {
    if (message.replyToId !== null) replyTargets.add(message.replyToId);
  }
  if (replyTargets.size > 0) {
    for (const message of sorted) {
      if (replyTargets.has(message.id)) byId.set(message.id, message);
    }
  }

  const byAuthor = new Map<string, MessageRecord[]>();
  for (const message of sorted) {
    const list = byAuthor.get(message.authorId) ?? [];
    list.push(message);
    byAuthor.set(message.authorId, list);
  }
  const participantById = new Map<string, DeckParticipant>();
  for (const participant of participants) {
    participantById.set(participant.id, participant);
  }
  const participantIds = new Set(participantById.keys());

  const sortedParticipants = [...participants].sort(
    (a, b) => b.msgCount - a.msgCount || compareStrings(a.id, b.id),
  );
  const mirrorParticipants = sortedParticipants.slice(
    0,
    thresholds.mirror.maxParticipantsInPayload,
  );

  const sessions = splitConversations(sorted);
  const initiatedBy = new Map<string, number>();
  for (const session of sessions) {
    const first = session[0];
    if (!first) continue;
    initiatedBy.set(first.authorId, (initiatedBy.get(first.authorId) ?? 0) + 1);
  }
  const totalSessions = sessions.length;

  const allActiveDays = new Set<string>();
  for (const message of sorted) allActiveDays.add(message.day);

  // Conversation tilt per message author (for focus axis).
  const authorTiltCounts = new Map<string, Map<string, number>>();
  if (sorted.length > 0 && sessions.length > 0) {
    const avg = sorted.length / sessions.length;
    const sharedTilts = input.conversationTilts;
    for (let index = 0; index < sessions.length; index += 1) {
      const session = sessions[index];
      if (!session) continue;
      const tilt =
        sharedTilts?.[index] ??
        scoreConversation(session, meta.tz, avg, input.cache, hourOf).code;
      for (const message of session) {
        let counts = authorTiltCounts.get(message.authorId);
        if (!counts) {
          counts = new Map<string, number>();
          authorTiltCounts.set(message.authorId, counts);
        }
        counts.set(tilt, (counts.get(tilt) ?? 0) + 1);
      }
    }
  }

  const windows = becameWindows(period);
  const capSec = thresholds.common.latencyCapHours * 3600;

  const bases: BaseCard[] = [];
  if (meta.chatKind !== "channel") {
    for (const participant of mirrorParticipants) {
      if (!participantIds.has(participant.id)) continue;
      const list = byAuthor.get(participant.id) ?? [];
      if (list.length < thresholds.mirror.minMessagesForCard) continue;

      let emojiTotal = 0;
      const emojiCounts = new Map<string, number>();
      const lengths: number[] = [];
      const hours: number[] = [];
      const replyLatencies: number[] = [];
      const authorDays = new Set<string>();
      let parenthesesCount = 0;
      let capsCount = 0;
      let questionCount = 0;
      let voiceCount = 0;
      let stickerCount = 0;
      let nightCount = 0;
      for (const message of list) {
        const text = message.text;
        const hour = hourOf(message.timestampSec);
        lengths.push(text.length);
        hours.push(hour);
        authorDays.add(message.day);
        if (isNightHour(hour)) nightCount += 1;
        if (text.includes("(") || text.includes(")")) parenthesesCount += 1;
        if (text.includes("?")) questionCount += 1;
        if (message.mediaType === "voice_message") voiceCount += 1;
        if (message.mediaType === "sticker") stickerCount += 1;
        if (isCapsMessage(text)) capsCount += 1;
        for (const emoji of extractEmoji(text)) {
          emojiTotal += 1;
          emojiCounts.set(emoji, (emojiCounts.get(emoji) ?? 0) + 1);
        }
        if (message.replyToId !== null) {
          const target = byId.get(message.replyToId);
          if (target && target.timestampSec <= message.timestampSec) {
            const latency = Math.min(
              message.timestampSec - target.timestampSec,
              capSec,
            );
            replyLatencies.push(latency);
          }
        }
      }
      const listLength = list.length;
      const topEmoji: EmojiCount[] = [...emojiCounts.entries()]
        .map(([e, c]) => ({ e, c }))
        .sort((a, b) => b.c - a.c || compareStrings(a.e, b.e))
        .slice(0, 20);
      const fingerprint: Fingerprint = {
        emojiPer100: round4((emojiTotal / listLength) * 100),
        topEmoji,
        medianLength: round4(median(lengths) ?? 0),
        parenthesesShare: round4(parenthesesCount / listLength),
        capsShare: round4(capsCount / listLength),
        questionShare: round4(questionCount / listLength),
        voiceShare: round4(voiceCount / listLength),
        stickerShare: round4(stickerCount / listLength),
        nightShare: round4(nightCount / listLength),
        medianReplySec:
          replyLatencies.length > 0
            ? round4(median(replyLatencies) ?? 0)
            : null,
        initiatedShare:
          totalSessions > 0
            ? round4((initiatedBy.get(participant.id) ?? 0) / totalSessions)
            : 0,
      };

      const firstMsgs: MessageRecord[] = [];
      const lastMsgs: MessageRecord[] = [];
      for (const message of list) {
        if (
          message.day >= windows.firstStart &&
          message.day < windows.firstEndExclusive
        ) {
          firstMsgs.push(message);
        }
        if (
          message.day >= windows.lastStart &&
          message.day <= windows.lastEnd
        ) {
          lastMsgs.push(message);
        }
      }
      const became =
        firstMsgs.length >= thresholds.mirror.becameMinMessagesPerWindow &&
        lastMsgs.length >= thresholds.mirror.becameMinMessagesPerWindow
          ? {
              before: buildWindow(firstMsgs, hourOf, null),
              after: buildWindow(
                lastMsgs,
                hourOf,
                computeNewWord(
                  firstMsgs,
                  lastMsgs,
                  input.cache,
                  input.becameBefore?.get(participant.id),
                  input.wordStats?.ids,
                ),
              ),
            }
          : null;

      const tiltCounts = authorTiltCounts.get(participant.id);
      let focus = 0;
      if (tiltCounts) {
        let max = 0;
        for (const count of tiltCounts.values()) {
          if (count > max) max = count;
        }
        focus = list.length > 0 ? max / list.length : 0;
      }
      const axes = buildAxes(
        fingerprint,
        authorDays.size,
        allActiveDays.size,
        focus,
      );

      bases.push({
        participant,
        msgCount: list.length,
        messages: list,
        fingerprint,
        favoriteWords:
          input.favoriteWords?.get(participant.id) ??
          favoriteWordsOf(list, input.cache),
        became,
        axes,
      });
    }
  }

  const twinVectors = buildTwinVectors(bases.map((base) => base.fingerprint));
  const cards: MirrorCard[] = bases.map((base, index) => {
    const others = bases
      .filter((_, otherIndex) => otherIndex !== index)
      .map((other) => other.fingerprint);
    const superpower = buildSuperpower(base.fingerprint, others);

    let twinId: string | null = null;
    const vector = twinVectors[index] ?? [];
    let bestCosine = -Infinity;
    for (let otherIndex = 0; otherIndex < bases.length; otherIndex += 1) {
      if (otherIndex === index) continue;
      const otherBase = bases[otherIndex];
      const otherVector = twinVectors[otherIndex];
      if (!otherBase || !otherVector) continue;
      const similarity = cosine(vector, otherVector);
      if (
        similarity >= thresholds.mirror.twinMinCosine &&
        (similarity > bestCosine ||
          (similarity === bestCosine &&
            (twinId === null ||
              compareStrings(otherBase.participant.id, twinId) < 0)))
      ) {
        bestCosine = similarity;
        twinId = otherBase.participant.id;
      }
    }

    const replyLatenciesByTarget = new Map<string, number[]>();
    for (const message of base.messages) {
      if (message.replyToId === null) continue;
      const target = byId.get(message.replyToId);
      if (!target) continue;
      if (target.authorId === base.participant.id) continue;
      if (!participantIds.has(target.authorId)) continue;
      if (target.timestampSec > message.timestampSec) continue;
      const latency = Math.min(
        message.timestampSec - target.timestampSec,
        capSec,
      );
      const list = replyLatenciesByTarget.get(target.authorId) ?? [];
      list.push(latency);
      replyLatenciesByTarget.set(target.authorId, list);
    }
    let fastestReplyToId: string | null = null;
    let fastestMedian = Infinity;
    let fastestCount = -1;
    for (const [targetId, latencies] of replyLatenciesByTarget) {
      if (latencies.length < thresholds.mirror.minRepliesForFastest) continue;
      const value = median(latencies);
      if (value === null) continue;
      if (
        value < fastestMedian ||
        (value === fastestMedian && latencies.length > fastestCount) ||
        (value === fastestMedian &&
          latencies.length === fastestCount &&
          (fastestReplyToId === null ||
            compareStrings(targetId, fastestReplyToId) < 0))
      ) {
        fastestMedian = value;
        fastestCount = latencies.length;
        fastestReplyToId = targetId;
      }
    }

    const assembled: MirrorCard = {
      participantId: base.participant.id,
      superpower,
      fastestReplyToId,
      became: base.became,
      favoriteWords: base.favoriteWords,
      fingerprint: base.fingerprint,
      axes: base.axes,
      type: buildType(base.axes),
      twinId,
    };
    const highlights = buildLocalMirrorHighlights(
      assembled,
      input.seedKey ?? `${meta.chatKind}|mirror`,
      {
        resolveName: (pid) => {
          if (!pid) return null;
          const found = input.participants.find((p) => p.id === pid);
          return found?.name ?? null;
        },
      },
    );
    return {
      ...assembled,
      ...(highlights.length > 0 ? { highlights } : {}),
    };
  });

  let pairRoles: PairRole[] | null = null;
  if (meta.chatKind === "dm" && cards.length === 2) {
    const first = cards[0];
    const second = cards[1];
    if (first && second) {
      let roleFirst = first.superpower?.label ?? peopleTexts.universalRole;
      let roleSecond = second.superpower?.label ?? peopleTexts.universalRole;
      if (roleFirst === roleSecond) {
        // Distinct roles from the most contrasting behavioral axis, never an arbitrary overwrite.
        const contrasts: Array<{ axis: string; high: string; low: string }> = [
          {
            axis: "initiative",
            high: "Двигатель разговора",
            low: "Подхватывает нить",
          },
          {
            axis: "replySpeed",
            high: "Мгновенный отклик",
            low: "Отвечает обдуманно",
          },
          { axis: "volume", high: "Много пишет", low: "Пишет точечно" },
          {
            axis: "expressiveness",
            high: "Эмоциональный тон",
            low: "Спокойный тон",
          },
          { axis: "night", high: "Ночной ритм", low: "Дневной ритм" },
        ];
        let best: { high: string; low: string; diff: number } | null = null;
        for (const c of contrasts) {
          const a = axisValue(first.axes, c.axis);
          const b = axisValue(second.axes, c.axis);
          const diff = Math.abs(a - b);
          if (!best || diff > best.diff) {
            best = {
              high: a >= b ? c.high : c.low,
              low: a >= b ? c.low : c.high,
              diff,
            };
          }
        }
        roleFirst =
          best?.high ?? first.superpower?.label ?? peopleTexts.companionRole;
        roleSecond =
          best?.low ?? second.superpower?.label ?? peopleTexts.companionRole;
        if (roleFirst === roleSecond) roleSecond = peopleTexts.companionRole;
      }
      const evidenceOf = (card: MirrorCard): string => {
        const initiative = axisValue(card.axes, "initiative");
        const base = bases.find(
          (item) => item.participant.id === card.participantId,
        );
        const count = base?.msgCount ?? 0;
        return truncate(
          `Начатых разговоров: ${Math.round(initiative * 100)}%. Сообщений: ${count}.`,
          200,
        );
      };
      pairRoles = [
        {
          participantId: first.participantId,
          role: truncate(roleFirst, 100),
          evidence: evidenceOf(first),
        },
        {
          participantId: second.participantId,
          role: truncate(roleSecond, 100),
          evidence: evidenceOf(second),
        },
      ];
    }
  }

  const selectable = meta.chatKind === "group" || meta.chatKind === "dm";
  const data: MirrorData = {
    selectable,
    participants: mirrorParticipants.map((participant) => ({
      id: participant.id,
      name: participant.name,
      msgCount: participant.msgCount,
    })),
    cards: meta.chatKind === "channel" ? [] : cards,
    pairRoles: meta.chatKind === "dm" ? pairRoles : null,
  };
  return { data, cards: data.cards };
}

export function buildMirror(input: PeopleAnalysisInput): MirrorData {
  return computeMirror(input).data;
}

export function buildMirrorCards(input: PeopleAnalysisInput): MirrorCard[] {
  return computeMirror(input).cards;
}
