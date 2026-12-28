import type {
  ChapterData,
  Deck,
  DeckSegment,
  DeckSlide,
  MirrorData,
  PrologueData,
  RecordFact,
  WordsData,
} from "@tgwrapped/contracts";
import { participantLabel } from "../ui/deck/format.ts";
import { texts } from "../ui/texts.ts";

/**
 * Идентификаторы дополнительных DM-слайдов: строго ^s[0-9]{2}$, начиная с s11,
 * чтобы не пересекаться с сегментами s01..s10 и сохранять slides[0].id === segment.id.
 */
export const DM_EXTRA_IDS = {
  balance: "s11",
  calendar: "s12",
  speed: "s13",
  starter: "s14",
  hours: "s15",
  bornDied: "s16",
  award: "s17",
} as const;

export interface DmSceneAggregates {
  /** Ключи MM-DD (или YYYY-MM-DD) → число сообщений. */
  byDay?: Record<string, number> | undefined;
  hourHist?: readonly number[] | undefined;
  /** Уже замапленные id участников колоды (p1, p2, ...). */
  initiators?: Record<string, number> | undefined;
  replyLatency?: {
    median: number | null;
    p90: number | null;
    n: number;
  } | null;
  maxStreakDays?: number | undefined;
}

function primaryOf<K extends DeckSlide["kind"]>(
  deck: Deck,
  kind: K,
): Extract<DeckSlide, { kind: K }> | null {
  for (const segment of deck.segments) {
    const primary = segment.slides[0];
    if (primary?.kind === kind) {
      return primary as Extract<DeckSlide, { kind: K }>;
    }
  }
  return null;
}

function primaryFingerprint(deck: Deck, personIndex: number) {
  const mirror = primaryOf(deck, "mirror");
  return mirror?.data.cards[personIndex]?.fingerprint ?? null;
}

function nightShareFromHours(hours: readonly number[]): number | null {
  const total = hours.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (total <= 0) return null;
  const night = hours
    .slice(0, 6)
    .reduce((sum, value) => sum + Math.max(0, value), 0);
  return night / total;
}

/**
 * Добавляет DM-рубрики внутрь существующих 10 сегментов в segment.slides.
 * Схема контракта и схема payload не меняются. Группа, solo и канал не меняются.
 */
export function withDmSceneSlides(
  deck: Deck,
  agg: DmSceneAggregates | null = null,
): Deck {
  if (deck.mode !== "dm") return deck;

  const segments: DeckSegment[] = deck.segments.map((segment) => ({
    ...segment,
    slides: [...segment.slides],
  }));
  const existingIds = new Set(
    deck.segments.flatMap((segment) => segment.slides.map((s) => s.id)),
  );
  const pushToSegment = (segmentIndex: number, slide: DeckSlide) => {
    const segment = segments[segmentIndex];
    if (!segment || segment.slides.length >= 5) return;
    if (existingIds.has(slide.id)) return;
    existingIds.add(slide.id);
    segment.slides = [...segment.slides, slide];
  };

  const p0 = deck.participants[0]?.id ?? null;
  const p1 = deck.participants[1]?.id ?? null;

  // Инициативы: точные счётчики начатых разговоров из агрегатов, либо отпечаток пары.
  const fp0 = primaryFingerprint(deck, 0);
  const fp1 = primaryFingerprint(deck, 1);
  const initCount0 = p0 !== null ? (agg?.initiators?.[p0] ?? 0) : 0;
  const initCount1 = p1 !== null ? (agg?.initiators?.[p1] ?? 0) : 0;
  const initTotal = initCount0 + initCount1;
  const initShare0 =
    initTotal > 0
      ? initCount0 / initTotal
      : (fp0?.initiatedShare ?? (fp1 !== null ? 1 - fp1.initiatedShare : null));
  const initShare1 =
    initShare0 !== null ? Math.max(0, Math.min(1, 1 - initShare0)) : null;

  // s11 — Баланс пары: доли сообщений двух авторов и инициатива первого.
  const prologue = primaryOf(deck, "prologue");
  if (p0 !== null && p1 !== null) {
    const pData: PrologueData | null = prologue?.data ?? null;
    const p0Msg = deck.participants[0]?.msgCount ?? 0;
    const p1Msg = deck.participants[1]?.msgCount ?? 0;
    const sumMsg = p0Msg + p1Msg;
    const share0 =
      pData?.balance?.[0]?.msgShare ?? (sumMsg > 0 ? p0Msg / sumMsg : null);
    const share1 =
      pData?.balance?.[1]?.msgShare ?? (sumMsg > 0 ? p1Msg / sumMsg : null);
    if (share0 !== null && share1 !== null) {
      const records: RecordFact[] = [
        {
          code: "dm:balance-share",
          label: participantLabel(deck, p0),
          value: Math.round(share0 * 100),
          participantId: p0,
        },
        {
          code: "dm:balance-share",
          label: participantLabel(deck, p1),
          value: Math.round(share1 * 100),
          participantId: p1,
        },
      ];
      if (initShare0 !== null) {
        records.push({
          code: "dm:init-share",
          label: texts.scenes.initiatorShare,
          value: Math.round(initShare0 * 100),
          participantId: p0,
        });
      }
      const slide: DeckSlide = {
        id: DM_EXTRA_IDS.balance,
        kind: "record",
        title: texts.scenes.balanceTitle,
        data: { records },
      };
      pushToSegment(0, slide);
    }
  }

  // s12 — Месячный ритм и серия дней (12 столбцов через wordCount w/c).
  const byDay = agg?.byDay;
  if (byDay && Object.keys(byDay).length > 0) {
    const months = Array.from({ length: 12 }, () => 0);
    for (const [key, rawCount] of Object.entries(byDay)) {
      const count = Number(rawCount);
      if (!Number.isFinite(count) || count <= 0) continue;
      const monthDay = key.slice(-5);
      if (!/^\d{2}-\d{2}$/.test(monthDay)) continue;
      const mm = Number(monthDay.slice(0, 2));
      if (Number.isInteger(mm) && mm >= 1 && mm <= 12) {
        months[mm - 1] = (months[mm - 1] ?? 0) + Math.round(count);
      }
    }
    const totalYear = months.reduce((sum, value) => sum + value, 0);
    if (totalYear > 0) {
      const parentChapter = deck.segments[1]?.slides[0];
      const chapterIndex =
        parentChapter?.kind === "chapter" ? parentChapter.data.chapterIndex : 0;
      const data: ChapterData = {
        chapterIndex,
        name: texts.scenes.calendarTitle,
        period: deck.period,
        msgCount: totalYear,
        topParticipantId: null,
        // wordCount.c in deck.schema.json has minimum 1: omit empty months,
        // keeping month labels in `w` and exact total sum in msgCount.
        topWords: months
          .map((count, index) => ({
            w: texts.scenes.monthsShort[index] ?? String(index + 1),
            c: count,
          }))
          .filter((entry) => entry.c >= 1),
        record:
          typeof agg?.maxStreakDays === "number"
            ? {
                code: "dm:streak-days",
                label: texts.scenes.streakLabel,
                value: Math.round(agg.maxStreakDays),
                participantId: null,
              }
            : null,
        spikeMemory: null,
      };
      pushToSegment(1, {
        id: DM_EXTRA_IDS.calendar,
        kind: "chapter",
        title: texts.scenes.calendarTitle,
        data,
      });
    }
  }

  // s13 — Скорость ответа двух людей (медиана каждого + p90 чата).
  const replyRecords: RecordFact[] = [];
  const replyA = fp0?.medianReplySec ?? null;
  const replyB = fp1?.medianReplySec ?? null;
  if (replyA !== null && p0 !== null) {
    replyRecords.push({
      code: "dm:reply-median",
      label: texts.scenes.replyMedianLabel,
      value: Math.max(0, Math.round(replyA)),
      participantId: p0,
    });
  }
  if (replyB !== null && p1 !== null) {
    replyRecords.push({
      code: "dm:reply-median",
      label: texts.scenes.replyMedianLabel,
      value: Math.max(0, Math.round(replyB)),
      participantId: p1,
    });
  }
  const p90 = agg?.replyLatency?.p90 ?? null;
  if (p90 !== null && Number.isFinite(p90)) {
    replyRecords.push({
      code: "dm:reply-p90",
      label: texts.scenes.replyP90Label,
      value: Math.max(0, Math.round(p90)),
      participantId: null,
    });
  }
  if (replyRecords.length > 0) {
    pushToSegment(3, {
      id: DM_EXTRA_IDS.speed,
      kind: "record",
      title: texts.scenes.replyTitle,
      data: { records: replyRecords.slice(0, 3) },
    });
  }

  // s14 — Кто начинает разговор (доли инициативы пары).
  if (
    p0 !== null &&
    p1 !== null &&
    initShare0 !== null &&
    initShare1 !== null
  ) {
    pushToSegment(4, {
      id: DM_EXTRA_IDS.starter,
      kind: "record",
      title: texts.scenes.starterTitle,
      data: {
        records: [
          {
            code: "dm:init-share",
            label: participantLabel(deck, p0),
            value: Math.round(initShare0 * 100),
            participantId: p0,
          },
          {
            code: "dm:init-share",
            label: participantLabel(deck, p1),
            value: Math.round(initShare1 * 100),
            participantId: p1,
          },
        ],
      },
    });
  }

  // s15 — Круговые часы 00..23 и ночная доля (24 значения через wordCount).
  const hours = agg?.hourHist;
  if (hours && hours.length >= 24) {
    const cleanHours = hours
      .slice(0, 24)
      .map((value) => Math.max(0, Math.round(value)));
    const totalHours = cleanHours.reduce((sum, value) => sum + value, 0);
    const nightShare = nightShareFromHours(cleanHours);
    if (totalHours > 0 && nightShare !== null) {
      const parentChapter = deck.segments[6]?.slides[0];
      const chapterIndex =
        parentChapter?.kind === "chapter" ? parentChapter.data.chapterIndex : 2;
      pushToSegment(6, {
        id: DM_EXTRA_IDS.hours,
        kind: "chapter",
        title: texts.scenes.hoursTitle,
        data: {
          chapterIndex,
          name: texts.scenes.hoursTitle,
          period: deck.period,
          msgCount: totalHours,
          topParticipantId: null,
          // Omit zero-count hours (wordCount.c >= 1); hour stays encoded in `w`
          // ("00".."23") and sum of c still equals msgCount.
          topWords: cleanHours
            .map((count, hour) => ({
              w: String(hour).padStart(2, "0"),
              c: count,
            }))
            .filter((entry) => entry.c >= 1),
          record: {
            code: "dm:night-share",
            label: texts.scenes.nightShareLabel,
            value: Math.round(nightShare * 100),
            participantId: null,
          },
          spikeMemory: null,
        },
      });
    }
  }

  // s16 — Слова, которые родились и ушли (реальные born/died из словаря).
  const wordsPrimary = primaryOf(deck, "words");
  if (
    wordsPrimary !== null &&
    (wordsPrimary.data.born.length > 0 || wordsPrimary.data.died.length > 0)
  ) {
    const wordsData: WordsData = {
      ...wordsPrimary.data,
      topWords: wordsPrimary.data.topWords.slice(0, 24),
      born: wordsPrimary.data.born.slice(0, 12),
      died: wordsPrimary.data.died.slice(0, 12),
    };
    pushToSegment(7, {
      id: DM_EXTRA_IDS.bornDied,
      kind: "words",
      title: texts.scenes.bornDiedTitle,
      data: wordsData,
    });
  }

  // s17 — Награждение суперсил пары (отдельная сцена награждения с карточкой).
  const mirrorPrimary = primaryOf(deck, "mirror");
  if (mirrorPrimary !== null && mirrorPrimary.data.cards.length > 0) {
    const mirrorData: MirrorData = {
      ...mirrorPrimary.data,
      cards: mirrorPrimary.data.cards.slice(0, 2),
    };
    pushToSegment(8, {
      id: DM_EXTRA_IDS.award,
      kind: "mirror",
      title: texts.scenes.awardSuperpowerTitle,
      data: mirrorData,
    });
  }

  return { ...deck, segments };
}
