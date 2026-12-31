import type {
  ChapterData,
  Deck,
  DeckParticipant,
  DeckSlide,
  EmotionsData,
  FinaleData,
  LinkPayload,
  MirrorCard,
  MirrorData,
  PrivacyToggles,
  PrologueData,
  RecordData,
  RecordFact,
  RiddleData,
  SpikeDayData,
  TiltSummary,
  WindowSnapshot,
  WordCount,
  WordsData,
  YoyData,
} from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import { safeRecordLabels } from "../categories/people/labels.ts";
import { MIRROR_HIGHLIGHT_COUNT } from "../deck/mirrorHighlights.ts";
import { deckMusicSeed } from "../shared/seed.ts";
import { createNameScrubber, type NameScrubber } from "./scrub.ts";

export interface BuildPayloadOptions {
  /** Creator card to keep when hideNames is true. Defaults to the first card. */
  creatorId?: string;
  /** Raw participant names when the deck was already built with hideNames=true. */
  names?: readonly (string | null | undefined)[];
}

export const LINK_CIPHERTEXT_OVERHEAD = 29;
export const MAX_LINK_BYTES = thresholds.limits.linkMaxBytes;

export class PayloadTooLargeError extends Error {
  readonly size: number;
  readonly limit: number;

  constructor(size: number, limit: number) {
    super("PAYLOAD_TOO_LARGE");
    this.name = "PayloadTooLargeError";
    this.size = size;
    this.limit = limit;
  }
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function nonEmpty(value: string, fallback: string, max: number): string {
  const trimmed = value.trim();
  return truncate(trimmed.length > 0 ? value : fallback, max);
}

function cleanWordList(
  words: readonly WordCount[],
  maxItems: number,
): WordCount[] {
  const out: WordCount[] = [];
  for (const word of words) {
    if (out.length >= maxItems) break;
    const w = truncate(word.w, 64);
    const c = Math.round(word.c);
    if (w.length === 0 || !Number.isFinite(c) || c < 1) continue;
    out.push({ w, c });
  }
  return out;
}

function cleanEmojiList(
  emojis: ReadonlyArray<{ e: string; c: number }>,
  maxItems: number,
): Array<{ e: string; c: number }> {
  const out: Array<{ e: string; c: number }> = [];
  for (const emoji of emojis) {
    if (out.length >= maxItems) break;
    const e = truncate(emoji.e, 32);
    const c = Math.round(emoji.c);
    if (e.length === 0 || !Number.isFinite(c) || c < 1) continue;
    out.push({ e, c });
  }
  return out;
}

function cleanEmotions(emotions: EmotionsData): EmotionsData {
  return {
    sampleSize: Math.max(0, Math.round(emotions.sampleSize || 0)),
    note: nonEmpty(emotions.note, "по выборке", 200),
    labels: emotions.labels.slice(0, 28).map((entry) => ({
      label: nonEmpty(entry.label, "Тон", 64),
      value: clamp01(entry.value),
    })),
  };
}

function cleanTilt(tilt: TiltSummary): TiltSummary {
  const shares = tilt.shares
    ? {
        shares: Object.fromEntries(
          Object.entries(tilt.shares)
            .filter(
              (entry): entry is [string, number] =>
                typeof entry[1] === "number" && Number.isFinite(entry[1]),
            )
            .slice(0, 5)
            .map(([key, value]) => [key, clamp01(value)]),
        ),
      }
    : {};
  return {
    code: tilt.code,
    label: nonEmpty(tilt.label, "Общение", 100),
    share: clamp01(tilt.share),
    signs: tilt.signs.slice(0, 20).map((sign) => truncate(sign, 100)),
    confidenceNote: nonEmpty(
      tilt.confidenceNote,
      "примерно, по поведению в чате",
      100,
    ),
    ...shares,
  };
}

function cleanRecordFact(
  record: RecordFact,
  validIds: Set<string>,
): RecordFact {
  return {
    code: nonEmpty(record.code, "record", 64),
    label: nonEmpty(record.label, "Рекорд", 200),
    value:
      typeof record.value === "number"
        ? Number.isFinite(record.value)
          ? record.value
          : 0
        : record.value,
    participantId:
      record.participantId !== null && validIds.has(record.participantId)
        ? record.participantId
        : null,
  };
}

function cleanWindowSnapshot(window: WindowSnapshot): WindowSnapshot {
  return {
    peakHour:
      window.peakHour === null
        ? null
        : Math.max(0, Math.min(23, Math.round(window.peakHour))),
    medianLength:
      window.medianLength === null || !Number.isFinite(window.medianLength)
        ? null
        : Math.max(0, window.medianLength),
    topEmoji: cleanEmojiList(window.topEmoji, 20),
    topWords: cleanWordList(window.topWords, 50),
    activePeople: Math.max(0, Math.round(window.activePeople || 0)),
  };
}

function cleanYoyData(yoy: YoyData): YoyData {
  const next: YoyData = {
    windowLabel: truncate(yoy.windowLabel, 200),
    footnote: truncate(yoy.footnote, 300),
    cards: yoy.cards.slice(0, 3).map((card) => ({
      code: card.code,
      title: nonEmpty(card.title, "Сравнение", 200),
      rows: card.rows.slice(0, 10).map((row) => ({
        label: nonEmpty(row.label, "Показатель", 200),
        current: truncate(row.current, 100),
        previous: truncate(row.previous, 100),
        delta: truncate(row.delta, 100),
      })),
    })),
  };
  if (yoy.anomalyNote !== undefined) {
    next.anomalyNote = truncate(yoy.anomalyNote, 300);
  }
  return next;
}

function cleanMirrorCard(card: MirrorCard, validIds: Set<string>): MirrorCard {
  const favoriteWords = card.favoriteWords
    ? cleanWordList(card.favoriteWords, 5)
    : null;
  const highlights = scrubHighlights(card.highlights, null);
  const fp = card.fingerprint;
  const next: MirrorCard = {
    participantId: card.participantId,
    superpower: card.superpower
      ? {
          code: card.superpower.code,
          label: nonEmpty(card.superpower.label, "Суперсила", 100),
          evidence: Number.isFinite(card.superpower.evidence)
            ? card.superpower.evidence
            : 0,
        }
      : null,
    fastestReplyToId:
      card.fastestReplyToId !== null && validIds.has(card.fastestReplyToId)
        ? card.fastestReplyToId
        : null,
    became: card.became
      ? {
          before: {
            medianLength:
              card.became.before.medianLength === null ||
              !Number.isFinite(card.became.before.medianLength)
                ? null
                : Math.max(0, card.became.before.medianLength),
            peakHour:
              card.became.before.peakHour === null
                ? null
                : Math.max(
                    0,
                    Math.min(23, Math.round(card.became.before.peakHour)),
                  ),
            topEmoji: cleanEmojiList(card.became.before.topEmoji, 10),
            newWord:
              card.became.before.newWord === null
                ? null
                : truncate(card.became.before.newWord, 64),
          },
          after: {
            medianLength:
              card.became.after.medianLength === null ||
              !Number.isFinite(card.became.after.medianLength)
                ? null
                : Math.max(0, card.became.after.medianLength),
            peakHour:
              card.became.after.peakHour === null
                ? null
                : Math.max(
                    0,
                    Math.min(23, Math.round(card.became.after.peakHour)),
                  ),
            topEmoji: cleanEmojiList(card.became.after.topEmoji, 10),
            newWord:
              card.became.after.newWord === null
                ? null
                : truncate(card.became.after.newWord, 64),
          },
        }
      : null,
    favoriteWords:
      favoriteWords && favoriteWords.length > 0 ? favoriteWords : null,
    fingerprint: {
      emojiPer100: Number.isFinite(fp.emojiPer100)
        ? Math.max(0, fp.emojiPer100)
        : 0,
      topEmoji: cleanEmojiList(fp.topEmoji, 20),
      medianLength: Number.isFinite(fp.medianLength)
        ? Math.max(0, fp.medianLength)
        : 0,
      parenthesesShare: clamp01(fp.parenthesesShare),
      capsShare: clamp01(fp.capsShare),
      questionShare: clamp01(fp.questionShare),
      voiceShare: clamp01(fp.voiceShare),
      stickerShare: clamp01(fp.stickerShare),
      nightShare: clamp01(fp.nightShare),
      medianReplySec:
        fp.medianReplySec === null || !Number.isFinite(fp.medianReplySec)
          ? null
          : Math.max(0, fp.medianReplySec),
      initiatedShare: clamp01(fp.initiatedShare),
    },
    axes: card.axes.slice(0, 10).map((axis) => ({
      code: nonEmpty(axis.code, "axis", 64),
      value: Number.isFinite(axis.value) ? axis.value : 0,
    })),
    type: {
      code: card.type.code,
      label: nonEmpty(card.type.label, "Тип в чате", 100),
      evidence: card.type.evidence.slice(0, 10).map((axis) => ({
        code: nonEmpty(axis.code, "axis", 64),
        value: Number.isFinite(axis.value) ? axis.value : 0,
      })),
    },
    twinId:
      card.twinId !== null && validIds.has(card.twinId) ? card.twinId : null,
  };
  if (card.emotions) next.emotions = cleanEmotions(card.emotions);
  if (highlights !== undefined) next.highlights = highlights;
  return next;
}

/**
 * Enforces every array bound, string max length, and numeric range required by
 * link-payload.schema.json and validateLinkPayload for BOTH privacy modes.
 */
function normalizeSlideForContract(
  slide: DeckSlide,
  validIds: Set<string>,
): DeckSlide {
  const title = nonEmpty(slide.title, "Слайд", 500);
  const base =
    slide.subtitle !== undefined
      ? { id: slide.id, title, subtitle: truncate(slide.subtitle, 500) }
      : { id: slide.id, title };

  switch (slide.kind) {
    case "prologue": {
      const data = slide.data;
      return {
        ...base,
        kind: "prologue",
        data: {
          msgCount: Math.max(0, Math.round(data.msgCount || 0)),
          activeDays: Math.max(0, Math.round(data.activeDays || 0)),
          participantCount: Math.max(0, Math.round(data.participantCount || 0)),
          firstMessage: data.firstMessage
            ? {
                day: data.firstMessage.day,
                authorId:
                  data.firstMessage.authorId !== null &&
                  validIds.has(data.firstMessage.authorId)
                    ? data.firstMessage.authorId
                    : null,
              }
            : null,
          balance: data.balance
            ? data.balance
                .filter((entry) => validIds.has(entry.participantId))
                .slice(0, 2)
                .map((entry) => ({
                  participantId: entry.participantId,
                  msgShare: clamp01(entry.msgShare),
                  wordShare: clamp01(entry.wordShare),
                }))
            : null,
        },
      };
    }
    case "chapter": {
      const data = slide.data;
      return {
        ...base,
        kind: "chapter",
        data: {
          chapterIndex: Math.max(0, Math.min(2, Math.round(data.chapterIndex))),
          name: nonEmpty(data.name, `Глава ${data.chapterIndex + 1}`, 200),
          period: { from: data.period.from, to: data.period.to },
          msgCount: Math.max(0, Math.round(data.msgCount || 0)),
          topParticipantId:
            data.topParticipantId !== null &&
            validIds.has(data.topParticipantId)
              ? data.topParticipantId
              : null,
          topWords: cleanWordList(data.topWords, 50),
          record: data.record ? cleanRecordFact(data.record, validIds) : null,
          spikeMemory: data.spikeMemory
            ? {
                day: data.spikeMemory.day,
                msgCount: Math.max(
                  0,
                  Math.round(data.spikeMemory.msgCount || 0),
                ),
              }
            : null,
        },
      };
    }
    case "riddle": {
      const data = slide.data;
      const detail: Record<string, string | number | boolean | null> = {};
      for (const [key, value] of Object.entries(data.detail)) {
        if (
          value === null ||
          typeof value === "string" ||
          typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value))
        ) {
          detail[key] = value;
        }
      }
      return {
        ...base,
        kind: "riddle",
        data: {
          riddle: data.riddle,
          question: nonEmpty(data.question, "Загадка", 500),
          options: data.options.slice(0, 4).map((option) => ({
            id: nonEmpty(option.id, "opt", 32),
            label: nonEmpty(option.label, "Вариант", 200),
          })),
          correctOptionId: nonEmpty(data.correctOptionId, "opt", 32),
          reveal: nonEmpty(data.reveal, "Ответ", 500),
          detail,
          revealAfterSec: Math.max(
            1,
            Math.min(300, Math.round(data.revealAfterSec || 15)),
          ),
        },
      };
    }
    case "spikeDay": {
      const data = slide.data;
      return {
        ...base,
        kind: "spikeDay",
        data: {
          day: data.day,
          msgCount: Math.max(0, Math.round(data.msgCount || 0)),
          participantIds: data.participantIds
            .filter((id) => validIds.has(id))
            .slice(0, 50),
          unusualWords: cleanWordList(data.unusualWords, 10),
          isFallback: Boolean(data.isFallback),
        },
      };
    }
    case "words": {
      const data = slide.data;
      const next: WordsData = {
        topWords: cleanWordList(data.topWords, 100),
        born: cleanWordList(data.born, 50),
        died: cleanWordList(data.died, 50),
        thenNow: data.thenNow
          ? {
              before: cleanWindowSnapshot(data.thenNow.before),
              after: cleanWindowSnapshot(data.thenNow.after),
            }
          : null,
        tilt: data.tilt ? cleanTilt(data.tilt) : null,
        pairWords: data.pairWords
          ? {
              shared: cleanWordList(data.pairWords.shared, 50),
              personal: data.pairWords.personal
                .filter((entry) => validIds.has(entry.participantId))
                .slice(0, 2)
                .map((entry) => ({
                  participantId: entry.participantId,
                  words: cleanWordList(entry.words, 50),
                })),
            }
          : null,
      };
      if (data.yoy !== undefined) next.yoy = cleanYoyData(data.yoy);
      if (data.monthlyTop !== undefined) {
        const cleanedMonthly = data.monthlyTop
          .slice(0, 12)
          .map((entry) => ({
            month: entry.month.slice(0, 7),
            words: cleanWordList(entry.words, 20),
          }))
          .filter(
            (entry) =>
              /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(entry.month) &&
              entry.words.length >= 3,
          );
        if (cleanedMonthly.length > 0) next.monthlyTop = cleanedMonthly;
      }
      if (data.mood !== undefined) next.mood = cleanEmotions(data.mood);
      return { ...base, kind: "words", data: next };
    }
    case "mirror": {
      const data = slide.data;
      const next: MirrorData = {
        selectable: Boolean(data.selectable),
        participants: data.participants.slice(0, 50).map((participant) => ({
          id: participant.id,
          name:
            participant.name === null ? null : truncate(participant.name, 128),
          msgCount: Math.max(0, Math.round(participant.msgCount || 0)),
        })),
        cards: data.cards
          .filter((card) => validIds.has(card.participantId))
          .slice(0, 50)
          .map((card) => cleanMirrorCard(card, validIds)),
        pairRoles: data.pairRoles
          ? data.pairRoles
              .filter((role) => validIds.has(role.participantId))
              .slice(0, 2)
              .map((role) => ({
                participantId: role.participantId,
                role: nonEmpty(role.role, "Роль", 100),
                evidence: nonEmpty(role.evidence, "—", 200),
              }))
          : null,
      };
      if (data.emotions !== undefined)
        next.emotions = cleanEmotions(data.emotions);
      return { ...base, kind: "mirror", data: next };
    }
    case "finale": {
      const data = slide.data;
      return {
        ...base,
        kind: "finale",
        data: {
          summary: data.summary.slice(0, 10).map((item) => ({
            label: nonEmpty(item.label, "Итог", 200),
            value:
              typeof item.value === "number"
                ? Number.isFinite(item.value)
                  ? item.value
                  : 0
                : item.value,
          })),
          hasTracks: Boolean(data.hasTracks),
        },
      };
    }
    case "record": {
      const records = slide.data.records
        .slice(0, 3)
        .map((record) => cleanRecordFact(record, validIds));
      return {
        ...base,
        kind: "record",
        data: {
          records:
            records.length > 0
              ? records
              : [
                  {
                    code: "record",
                    label: "Рекорд",
                    value: 0,
                    participantId: null,
                  },
                ],
        },
      };
    }
  }
}

function scrubWordList(
  scrubber: NameScrubber,
  words: readonly WordCount[],
  hideNames: boolean,
): WordCount[] {
  const filtered = hideNames ? scrubber.filterWords(words) : words;
  return filtered.map((word) => ({
    w: truncate(word.w, 64),
    c: word.c,
  }));
}

function scrubRecord(
  record: RecordFact | null,
  scrubber: NameScrubber,
  validIds: Set<string>,
  hideNames: boolean,
): RecordFact | null {
  if (!record) return null;
  return {
    code: truncate(record.code, 64),
    label: truncate(
      hideNames ? scrubber.scrub(record.label, "Рекорд") : record.label,
      200,
    ),
    value:
      typeof record.value === "string"
        ? truncate(
            hideNames ? scrubber.scrub(record.value, "—") : record.value,
            200,
          )
        : record.value,
    participantId:
      record.participantId !== null && validIds.has(record.participantId)
        ? record.participantId
        : null,
  };
}

function scrubEmotions(
  emotions: EmotionsData,
  scrubber: NameScrubber,
): EmotionsData {
  return {
    sampleSize: emotions.sampleSize,
    note: truncate(scrubber.scrub(emotions.note, "…"), 200),
    labels: emotions.labels.slice(0, 28).map((label) => ({
      label: truncate(scrubber.scrub(label.label, "…"), 64),
      value: label.value,
    })),
  };
}

function scrubYoy(yoy: YoyData, scrubber: NameScrubber): YoyData {
  const next: YoyData = {
    windowLabel: truncate(scrubber.scrub(yoy.windowLabel, "…"), 200),
    footnote: truncate(scrubber.scrub(yoy.footnote, "…"), 300),
    cards: yoy.cards.slice(0, 3).map((card) => ({
      code: card.code,
      title: truncate(scrubber.scrub(card.title, "…"), 200),
      rows: card.rows.slice(0, 10).map((row) => ({
        label: truncate(scrubber.scrub(row.label, "…"), 200),
        current: truncate(scrubber.scrub(row.current, "—"), 100),
        previous: truncate(scrubber.scrub(row.previous, "—"), 100),
        delta: truncate(scrubber.scrub(row.delta, "—"), 100),
      })),
    })),
  };
  if (yoy.anomalyNote !== undefined) {
    next.anomalyNote = truncate(scrubber.scrub(yoy.anomalyNote, "…"), 300);
  }
  return next;
}

function scrubTilt(
  tilt: TiltSummary | null,
  scrubber: NameScrubber,
  hideNames: boolean,
): TiltSummary | null {
  if (!tilt) return null;
  const shares = tilt.shares
    ? {
        shares: Object.fromEntries(
          Object.entries(tilt.shares)
            .filter(
              (entry): entry is [string, number] =>
                typeof entry[1] === "number" && Number.isFinite(entry[1]),
            )
            .slice(0, 5)
            .map(([key, value]) => [key, Math.max(0, Math.min(1, value))]),
        ),
      }
    : {};
  if (!hideNames) {
    return { ...tilt, signs: [...tilt.signs], ...shares };
  }
  return {
    code: tilt.code,
    label: truncate(scrubber.scrub(tilt.label, "Уклон"), 100),
    share: tilt.share,
    signs: tilt.signs
      .map((sign) => truncate(scrubber.scrub(sign, ""), 100))
      .filter((sign) => sign.length > 0)
      .slice(0, 20),
    confidenceNote: truncate(
      scrubber.scrub(tilt.confidenceNote, "примерно, по поведению в чате"),
      100,
    ),
    ...shares,
  };
}

function scrubHighlights(
  highlights: MirrorCard["highlights"],
  scrubber: NameScrubber | null,
): MirrorCard["highlights"] {
  if (highlights === undefined) return undefined;
  return highlights.slice(0, MIRROR_HIGHLIGHT_COUNT).map((item) => {
    const detail =
      item.detail !== undefined
        ? truncate(
            scrubber ? scrubber.scrub(item.detail, "") : item.detail,
            200,
          )
        : "";
    return {
      code: truncate(item.code, 64),
      label: truncate(
        scrubber ? scrubber.scrub(item.label, "Факт") : item.label,
        100,
      ),
      value: truncate(
        scrubber ? scrubber.scrub(item.value, "—") : item.value,
        200,
      ),
      ...(detail.length > 0 ? { detail } : {}),
    };
  });
}

function scrubWindow(
  window: WindowSnapshot,
  scrubber: NameScrubber,
  hideNames: boolean,
): WindowSnapshot {
  return {
    peakHour: window.peakHour,
    medianLength: window.medianLength,
    topEmoji: window.topEmoji.map((emoji) => ({ ...emoji })),
    topWords: scrubWordList(scrubber, window.topWords, hideNames),
    activePeople: window.activePeople,
  };
}

function transformWordsData(
  data: WordsData,
  scrubber: NameScrubber,
  validIds: Set<string>,
  hideNames: boolean,
): WordsData {
  const next: WordsData = {
    topWords: scrubWordList(scrubber, data.topWords, hideNames),
    born: scrubWordList(scrubber, data.born, hideNames),
    died: scrubWordList(scrubber, data.died, hideNames),
    thenNow: data.thenNow
      ? {
          before: scrubWindow(data.thenNow.before, scrubber, hideNames),
          after: scrubWindow(data.thenNow.after, scrubber, hideNames),
        }
      : null,
    tilt: scrubTilt(data.tilt, scrubber, hideNames),
    pairWords: data.pairWords
      ? {
          shared: scrubWordList(scrubber, data.pairWords.shared, hideNames),
          personal: data.pairWords.personal
            .filter((entry) => validIds.has(entry.participantId))
            .slice(0, 2)
            .map((entry) => ({
              participantId: entry.participantId,
              words: scrubWordList(scrubber, entry.words, hideNames),
            })),
        }
      : null,
  };
  if (data.yoy !== undefined) {
    next.yoy = hideNames ? scrubYoy(data.yoy, scrubber) : cloneJson(data.yoy);
  }
  if (data.monthlyTop !== undefined) {
    next.monthlyTop = data.monthlyTop
      .slice(0, 12)
      .map((entry) => ({
        month: entry.month.slice(0, 7),
        words: scrubWordList(scrubber, entry.words, hideNames).slice(0, 20),
      }))
      .filter((entry) => entry.words.length >= 3);
  }
  if (data.mood !== undefined) {
    next.mood = scrubEmotions(data.mood, scrubber);
  }
  return next;
}

function transformMirrorData(
  data: MirrorData,
  privacy: PrivacyToggles,
  validIds: Set<string>,
  payloadParticipants: readonly DeckParticipant[],
  creatorId: string | undefined,
): MirrorData {
  let cards = data.cards.filter((card) => validIds.has(card.participantId));
  if (privacy.hideNames) {
    const chosen = creatorId
      ? cards.find((card) => card.participantId === creatorId)
      : cards[0];
    cards = chosen ? [chosen] : [];
  }
  let pairRoles = data.pairRoles
    ? data.pairRoles.filter((role) => validIds.has(role.participantId))
    : null;
  if (pairRoles && pairRoles.length === 0) pairRoles = null;
  const next: MirrorData = {
    selectable: privacy.hideNames ? false : data.selectable,
    participants: payloadParticipants.map((participant) => ({
      id: participant.id,
      name: participant.name,
      msgCount: participant.msgCount,
    })),
    cards: cards.map((card) => {
      const highlights = scrubHighlights(card.highlights, null);
      return {
        ...card,
        fastestReplyToId:
          card.fastestReplyToId !== null && validIds.has(card.fastestReplyToId)
            ? card.fastestReplyToId
            : null,
        twinId:
          card.twinId !== null && validIds.has(card.twinId)
            ? card.twinId
            : null,
        ...(highlights !== undefined ? { highlights } : {}),
      };
    }),
    pairRoles,
  };
  if (data.emotions) next.emotions = cloneJson(data.emotions);
  return next;
}

function scrubNewWord(
  value: string | null,
  scrubber: NameScrubber,
): string | null {
  if (value === null) return null;
  const cleaned = scrubber.scrub(value, "");
  return cleaned.trim().length === 0 ? null : truncate(cleaned, 64);
}

function scrubCard(
  card: MirrorCard,
  scrubber: NameScrubber,
  validIds: Set<string>,
): MirrorCard {
  const favoriteWords = card.favoriteWords
    ? scrubWordList(scrubber, card.favoriteWords, true)
    : null;
  const next: MirrorCard = {
    ...card,
    superpower: card.superpower
      ? {
          ...card.superpower,
          label: truncate(
            scrubber.scrub(card.superpower.label, "Суперсила"),
            100,
          ),
        }
      : null,
    fastestReplyToId:
      card.fastestReplyToId !== null && validIds.has(card.fastestReplyToId)
        ? card.fastestReplyToId
        : null,
    became: card.became
      ? {
          before: {
            ...card.became.before,
            newWord: scrubNewWord(card.became.before.newWord, scrubber),
          },
          after: {
            ...card.became.after,
            newWord: scrubNewWord(card.became.after.newWord, scrubber),
          },
        }
      : null,
    favoriteWords:
      favoriteWords && favoriteWords.length > 0 ? favoriteWords : null,
    type: {
      ...card.type,
      label: truncate(scrubber.scrub(card.type.label, "Тип в чате"), 100),
      evidence: card.type.evidence.map((axis) => ({ ...axis })),
    },
    twinId:
      card.twinId !== null && validIds.has(card.twinId) ? card.twinId : null,
  };
  if (card.emotions) next.emotions = scrubEmotions(card.emotions, scrubber);
  const highlights = scrubHighlights(card.highlights, scrubber);
  if (highlights !== undefined) next.highlights = highlights;
  return next;
}

function safeRecordForRiddle(
  data: RiddleData,
  usedCodes: Set<string>,
): RecordFact {
  const baseCode = data.riddle;
  const baseLabel = safeRecordLabels[baseCode] ?? "Факт года";
  let code: string = baseCode;
  let suffix = 2;
  while (usedCodes.has(code)) {
    code = `${baseCode}_${suffix}`;
    suffix += 1;
  }
  usedCodes.add(code);

  const numericKeys: Record<string, readonly string[]> = {
    crownWord: ["totalCount", "count", "repeatCount"],
    nightOwl: ["totalNightMessages", "nightMessages"],
    reviver: ["count"],
    replyFromPast: ["gapDays"],
    fingerprint: ["medianLength"],
  };
  let value: string | number = 0;
  for (const key of numericKeys[baseCode] ?? []) {
    const candidate = data.detail[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      value = candidate;
      break;
    }
  }
  return {
    code: truncate(code, 64),
    label: truncate(baseLabel, 200),
    value,
    participantId: null,
  };
}

function safeRecordSlide(slide: DeckSlide, usedCodes: Set<string>): DeckSlide {
  const data = slide.data as RiddleData;
  const record = safeRecordForRiddle(data, usedCodes);
  const recordData: RecordData = { records: [record] };
  return {
    id: slide.id,
    kind: "record",
    title: "Рекорд вместо загадки",
    data: recordData,
  };
}

function normalizeRiddle(
  data: RiddleData,
  chatKind: Deck["mode"],
  validIds: Set<string>,
): RiddleData | null {
  let options = data.options.filter(
    (option) => !/^p[0-9]{1,3}$/.test(option.id) || validIds.has(option.id),
  );
  const correct = options.find((option) => option.id === data.correctOptionId);
  if (!correct) return null;
  if (chatKind === "dm") {
    if (options.length < thresholds.riddles.optionsDm) return null;
    if (options.length > thresholds.riddles.optionsDm) {
      const other = options.find((option) => option.id !== correct.id);
      options = other ? [correct, other] : [correct];
    }
  } else {
    if (options.length < thresholds.riddles.minOptions) return null;
    if (options.length > thresholds.riddles.maxOptions) {
      const others = options
        .filter((option) => option.id !== correct.id)
        .slice(0, thresholds.riddles.maxOptions - 1);
      options = [correct, ...others];
    }
  }
  if (options.length < thresholds.riddles.minOptions) return null;

  const detail: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(data.detail)) {
    if (
      typeof value === "string" &&
      /^p[0-9]{1,3}$/.test(value) &&
      !validIds.has(value)
    ) {
      detail[key] = null;
    } else {
      detail[key] = value;
    }
  }
  return { ...data, options, detail };
}

function sanitizeSlideRefs(slide: DeckSlide, validIds: Set<string>): DeckSlide {
  switch (slide.kind) {
    case "prologue": {
      const data = slide.data;
      const next: PrologueData = {
        ...data,
        firstMessage: data.firstMessage
          ? {
              day: data.firstMessage.day,
              authorId:
                data.firstMessage.authorId !== null &&
                validIds.has(data.firstMessage.authorId)
                  ? data.firstMessage.authorId
                  : null,
            }
          : null,
        balance: data.balance
          ? data.balance
              .filter((entry) => validIds.has(entry.participantId))
              .slice(0, 2)
              .map((entry) => ({ ...entry }))
          : null,
      };
      return { ...slide, data: next };
    }
    case "chapter": {
      const data = slide.data;
      const next: ChapterData = {
        ...data,
        topParticipantId:
          data.topParticipantId !== null && validIds.has(data.topParticipantId)
            ? data.topParticipantId
            : null,
        record: data.record
          ? {
              ...data.record,
              participantId:
                data.record.participantId !== null &&
                validIds.has(data.record.participantId)
                  ? data.record.participantId
                  : null,
            }
          : null,
        spikeMemory: data.spikeMemory ? { ...data.spikeMemory } : null,
      };
      return { ...slide, data: next };
    }
    case "riddle": {
      const detail: Record<string, string | number | boolean | null> = {};
      for (const [key, value] of Object.entries(slide.data.detail)) {
        detail[key] =
          typeof value === "string" &&
          /^p[0-9]{1,3}$/.test(value) &&
          !validIds.has(value)
            ? null
            : value;
      }
      return {
        ...slide,
        data: {
          ...slide.data,
          options: slide.data.options
            .filter(
              (option) =>
                !/^p[0-9]{1,3}$/.test(option.id) || validIds.has(option.id),
            )
            .map((option) => ({ ...option })),
          detail,
        },
      };
    }
    case "spikeDay": {
      const data = slide.data;
      const next: SpikeDayData = {
        ...data,
        participantIds: data.participantIds
          .filter((id) => validIds.has(id))
          .slice(0, 50),
      };
      return { ...slide, data: next };
    }
    case "words": {
      const data = slide.data;
      const next: WordsData = {
        ...data,
        pairWords: data.pairWords
          ? {
              ...data.pairWords,
              personal: data.pairWords.personal
                .filter((entry) => validIds.has(entry.participantId))
                .slice(0, 2),
            }
          : null,
      };
      return { ...slide, data: next };
    }
    case "mirror": {
      const data = slide.data;
      const next: MirrorData = {
        ...data,
        cards: data.cards
          .filter((card) => validIds.has(card.participantId))
          .map((card) => ({
            ...card,
            fastestReplyToId:
              card.fastestReplyToId !== null &&
              validIds.has(card.fastestReplyToId)
                ? card.fastestReplyToId
                : null,
            twinId:
              card.twinId !== null && validIds.has(card.twinId)
                ? card.twinId
                : null,
          })),
        pairRoles: data.pairRoles
          ? data.pairRoles.filter((role) => validIds.has(role.participantId))
          : null,
      };
      return { ...slide, data: next };
    }
    case "finale": {
      const data = slide.data;
      const next: FinaleData = { ...data, summary: [...data.summary] };
      return { ...slide, data: next };
    }
    case "record": {
      const data = slide.data;
      const next: RecordData = {
        records: data.records.map((record) => ({
          ...record,
          participantId:
            record.participantId !== null && validIds.has(record.participantId)
              ? record.participantId
              : null,
        })),
      };
      return { ...slide, data: next };
    }
  }
}

function scrubSlide(
  slide: DeckSlide,
  scrubber: NameScrubber,
  validIds: Set<string>,
  payloadParticipants: readonly DeckParticipant[],
): DeckSlide {
  const title = truncate(scrubber.scrub(slide.title, "Слайд"), 500);
  const subtitle =
    slide.subtitle !== undefined
      ? truncate(scrubber.scrub(slide.subtitle, ""), 500)
      : undefined;
  const base =
    subtitle !== undefined
      ? { id: slide.id, title, subtitle }
      : { id: slide.id, title };

  switch (slide.kind) {
    case "prologue": {
      const data = slide.data;
      const next: PrologueData = {
        ...data,
        firstMessage: data.firstMessage
          ? {
              day: data.firstMessage.day,
              authorId:
                data.firstMessage.authorId !== null &&
                validIds.has(data.firstMessage.authorId)
                  ? data.firstMessage.authorId
                  : null,
            }
          : null,
        balance: data.balance
          ? data.balance
              .filter((entry) => validIds.has(entry.participantId))
              .slice(0, 2)
              .map((entry) => ({ ...entry }))
          : null,
      };
      return { ...base, kind: "prologue", data: next };
    }
    case "chapter": {
      const data = slide.data;
      const next: ChapterData = {
        ...data,
        name: truncate(
          scrubber.scrub(data.name, `Глава ${data.chapterIndex + 1}`),
          200,
        ),
        topParticipantId:
          data.topParticipantId !== null && validIds.has(data.topParticipantId)
            ? data.topParticipantId
            : null,
        topWords: scrubWordList(scrubber, data.topWords, true),
        record: scrubRecord(data.record, scrubber, validIds, true),
        spikeMemory: data.spikeMemory ? { ...data.spikeMemory } : null,
      };
      return { ...base, kind: "chapter", data: next };
    }
    case "spikeDay": {
      const data = slide.data;
      const next: SpikeDayData = {
        ...data,
        participantIds: data.participantIds
          .filter((id) => validIds.has(id))
          .slice(0, 50),
        unusualWords: scrubWordList(scrubber, data.unusualWords, true).slice(
          0,
          10,
        ),
      };
      return { ...base, kind: "spikeDay", data: next };
    }
    case "words": {
      const next = transformWordsData(slide.data, scrubber, validIds, true);
      return { ...base, kind: "words", data: next };
    }
    case "mirror": {
      const data = transformMirrorData(
        slide.data,
        { hideNames: true, hideQuotes: false, hideDates: false },
        validIds,
        payloadParticipants,
        undefined,
      );
      const next: MirrorData = {
        ...data,
        cards: data.cards.map((card) => scrubCard(card, scrubber, validIds)),
        pairRoles: data.pairRoles
          ? data.pairRoles
              .filter((role) => validIds.has(role.participantId))
              .map((role) => ({
                participantId: role.participantId,
                role: truncate(scrubber.scrub(role.role, "Роль"), 100),
                evidence: truncate(scrubber.scrub(role.evidence, "—"), 200),
              }))
          : null,
      };
      if (data.emotions) next.emotions = scrubEmotions(data.emotions, scrubber);
      return { ...base, kind: "mirror", data: next };
    }
    case "finale": {
      const data = slide.data;
      const next: FinaleData = {
        summary: data.summary.slice(0, 10).map((item) => ({
          label: truncate(scrubber.scrub(item.label, "Итог"), 200),
          value:
            typeof item.value === "string"
              ? truncate(scrubber.scrub(item.value, "—"), 200)
              : item.value,
        })),
        hasTracks: data.hasTracks,
      };
      return { ...base, kind: "finale", data: next };
    }
    case "record": {
      const data = slide.data;
      const next: RecordData = {
        records: data.records.map((record) => {
          const scrubbed = scrubRecord(record, scrubber, validIds, true);
          return (
            scrubbed ?? {
              code: record.code,
              label: "Рекорд",
              value: record.value,
              participantId: null,
            }
          );
        }),
      };
      return { ...base, kind: "record", data: next };
    }
    case "riddle": {
      const data = slide.data;
      const detail: Record<string, string | number | boolean | null> = {};
      for (const [key, value] of Object.entries(data.detail)) {
        detail[key] =
          typeof value === "string"
            ? truncate(scrubber.scrub(value, "…"), 200)
            : value;
      }
      const next: RiddleData = {
        ...data,
        question: truncate(scrubber.scrub(data.question, "…"), 500),
        options: data.options.map((option) => ({
          id: option.id,
          label: truncate(scrubber.scrub(option.label, "Вариант"), 200),
        })),
        reveal: truncate(scrubber.scrub(data.reveal, "…"), 500),
        detail,
      };
      return { ...base, kind: "riddle", data: next };
    }
  }
}

function mapStrings(
  value: unknown,
  transform: (text: string) => string,
): unknown {
  if (typeof value === "string") return transform(value);
  if (Array.isArray(value)) {
    return value.map((item) => mapStrings(item, transform));
  }
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      result[key] = mapStrings(child, transform);
    }
    return result;
  }
  return value;
}

const FULL_DATE_RE = /(?<!\d)(\d{4}-(?:0[1-9]|1[0-2]))-\d{2}(?!\d)/g;

export function hideDatesInString(text: string): string {
  return text.replace(FULL_DATE_RE, "$1");
}

export function buildLinkPayload(
  deck: Deck,
  privacy: PrivacyToggles = deck.privacy,
  options: BuildPayloadOptions = {},
): LinkPayload {
  const validIds = new Set<string>();
  const payloadParticipants: DeckParticipant[] = deck.participants
    .slice(0, thresholds.deck.maxParticipantsInPayload)
    .map((participant) => {
      validIds.add(participant.id);
      return {
        id: participant.id,
        name:
          privacy.hideNames || participant.name === null
            ? null
            : truncate(participant.name, 128),
        msgCount: participant.msgCount,
      };
    });

  const names = privacy.hideNames
    ? [
        ...deck.participants.map((participant) => participant.name),
        ...(options.names ?? []),
      ].filter((name): name is string => typeof name === "string")
    : [];
  const scrubber = createNameScrubber(names);

  // 7-дневная ссылка: ровно 1 слайд на сегмент (LinkViewer играет по сегментам).
  // Дополнительные DM-рубрики живут локально в segment.slides[1..].
  const sourceSlides: DeckSlide[] = [];
  for (const segment of deck.segments) {
    const primary = segment.slides[0];
    if (primary) sourceSlides.push(cloneJson(primary));
  }
  const slides = sourceSlides.slice(0, 100);

  const usedCodes = new Set<string>();
  for (const slide of slides) {
    if (slide.kind === "chapter" && slide.data.record) {
      usedCodes.add(slide.data.record.code);
    }
    if (slide.kind === "record") {
      for (const record of slide.data.records) usedCodes.add(record.code);
    }
  }

  const transformed: DeckSlide[] = [];
  for (const slide of slides) {
    let current: DeckSlide;
    if (privacy.hideNames && slide.kind === "riddle") {
      current = safeRecordSlide(slide, usedCodes);
    } else if (slide.kind === "mirror") {
      const data = transformMirrorData(
        slide.data,
        privacy,
        validIds,
        payloadParticipants,
        options.creatorId,
      );
      current = { ...slide, data };
    } else if (slide.kind === "riddle") {
      const normalized = normalizeRiddle(slide.data, deck.mode, validIds);
      current = normalized
        ? { ...slide, data: normalized }
        : safeRecordSlide(slide, usedCodes);
    } else {
      current = slide;
    }
    if (privacy.hideNames) {
      current = scrubSlide(current, scrubber, validIds, payloadParticipants);
    }
    current = sanitizeSlideRefs(current, validIds);
    current = normalizeSlideForContract(current, validIds);
    transformed.push(current);
  }

  const tracks = deck.tracks
    .filter((track) => /^[0-9]{1,64}$/.test(track.id))
    .slice(0, thresholds.deck.maxUserTracks)
    .map((track) => ({
      id: track.id,
      title: nonEmpty(
        privacy.hideNames ? scrubber.scrub(track.title, "Трек") : track.title,
        "Трек",
        256,
      ),
      artist: nonEmpty(
        privacy.hideNames
          ? scrubber.scrub(track.artist, "Артист")
          : track.artist,
        "Артист",
        256,
      ),
    }));

  let payload: LinkPayload = {
    version: 1,
    year: deck.year,
    chatKind: deck.mode,
    chatTitle:
      privacy.hideNames || deck.chatTitle === null
        ? null
        : truncate(deck.chatTitle, 256),
    period: { from: deck.period.from, to: deck.period.to },
    musicSeed: deckMusicSeed(deck),
    privacy: {
      hideNames: privacy.hideNames,
      hideQuotes: privacy.hideQuotes,
      hideDates: privacy.hideDates,
    },
    participants: payloadParticipants,
    slides: transformed,
    tracks,
  };

  if (privacy.hideDates) {
    payload = mapStrings(payload, hideDatesInString) as LinkPayload;
  }
  return payload;
}

export const buildPayload = buildLinkPayloadChecked;

export async function gzipPayload(payload: unknown): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const copy = new Uint8Array(bytes);
  const stream = new Blob([copy.buffer])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function measureEncryptedPayloadSize(
  payload: unknown,
): Promise<number> {
  const gzip = await gzipPayload(payload);
  return gzip.byteLength + LINK_CIPHERTEXT_OVERHEAD;
}

export async function assertPayloadSize(
  payload: unknown,
  limit = MAX_LINK_BYTES,
): Promise<number> {
  const size = await measureEncryptedPayloadSize(payload);
  if (size > limit) throw new PayloadTooLargeError(size, limit);
  return size;
}

export async function buildLinkPayloadChecked(
  deck: Deck,
  privacy: PrivacyToggles = deck.privacy,
  options: BuildPayloadOptions = {},
): Promise<LinkPayload> {
  const payload = buildLinkPayload(deck, privacy, options);
  await assertPayloadSize(payload);
  return payload;
}
