import type {
  Aggregates,
  YearAggregates,
  YoyCard,
  YoyData,
  YoyRow,
} from "@tgwrapped/contracts";
import { thresholds } from "@tgwrapped/contracts";
import { createNameScrubber, type NameScrubber } from "../share/scrub.ts";

export interface BuildComparisonOptions {
  year: number;
  hideNames?: boolean;
  names?: readonly (string | null | undefined)[];
}

const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const FOOTNOTE = "зависит от сохранившейся истории";
const ANOMALY_NOTE = "в прошлом году история могла быть сохранена не полностью";
const COMPOSITION_NOTE = "состав участников изменился";
const PERSON_LABEL = "Человек";
const EMPTY_VALUE = "—";
const SAME_TEXT = "примерно так же";
const NEW_TEXT = "новое";

interface ParsedDay {
  year: number;
  monthDay: string;
}

function parseIsoDay(value: unknown): ParsedDay | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || year < 1) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    year,
    monthDay: `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

function formatDayMonth(monthDay: string): string {
  const [monthText, dayText] = monthDay.split("-");
  const month = Number(monthText);
  const day = Number(dayText);
  const monthName = MONTHS_GENITIVE[month - 1];
  if (!monthName || !Number.isInteger(day)) return monthDay;
  return `${day} ${monthName}`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatInt(value: number): string {
  if (!isFiniteNumber(value)) return EMPTY_VALUE;
  const rounded = Math.round(value);
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function formatDecimal(value: number, digits: number): string {
  if (!isFiniteNumber(value)) return EMPTY_VALUE;
  return String(Number(value.toFixed(digits)));
}

function formatPercentShare(share: number): string {
  if (!isFiniteNumber(share)) return EMPTY_VALUE;
  const clamped = Math.max(0, Math.min(1, share));
  return `${Math.round(clamped * 100)}%`;
}

function formatDelta(
  current: number,
  previous: number,
  percentAllowedBase: number | null = thresholds.yoy.minBaseForPercent,
): string {
  if (!isFiniteNumber(current) || !isFiniteNumber(previous)) return EMPTY_VALUE;
  if (previous === 0) return current > 0 ? NEW_TEXT : SAME_TEXT;
  const relative = (current - previous) / previous;
  if (!isFiniteNumber(relative)) return EMPTY_VALUE;
  if (Math.abs(relative) < thresholds.yoy.noiseBand) return SAME_TEXT;
  const percentAllowed =
    percentAllowedBase === null ||
    (previous >= percentAllowedBase && current >= percentAllowedBase);
  if (percentAllowed) {
    const percent = relative * 100;
    if (percent >= thresholds.yoy.multiplierFromPercent) {
      const times = Math.max(2, Math.round(current / previous));
      return `в ${times} раз`;
    }
    const rounded = Math.round(percent);
    if (rounded === 0) return SAME_TEXT;
    return `${rounded > 0 ? "+" : ""}${rounded}%`;
  }
  const diff = current - previous;
  if (!Number.isInteger(diff)) {
    const rounded = Number(diff.toFixed(1));
    if (rounded === 0) return SAME_TEXT;
    return `${rounded > 0 ? "+" : ""}${String(rounded)}`;
  }
  return `${diff > 0 ? "+" : ""}${String(diff)}`;
}

function normalizeStart(monthDay: string): string {
  return monthDay === "02-29" ? "03-01" : monthDay;
}

function normalizeEnd(monthDay: string): string {
  return monthDay === "02-29" ? "02-28" : monthDay;
}

function monthDayOrdinal(monthDay: string): number | null {
  const match = /^(\d{2})-(\d{2})$/.exec(monthDay);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(2001, month - 1, day));
  if (date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day)
    return null;
  return Math.floor(date.getTime() / 86_400_000);
}

function countWindowDays(startMD: string, endMD: string): number {
  if (startMD > endMD) return 0;
  const start = monthDayOrdinal(startMD);
  const end = monthDayOrdinal(endMD);
  if (start === null || end === null) return 0;
  return Math.max(0, end - start + 1);
}

interface WindowMetrics {
  msgCount: number;
  activeDays: number;
}

function windowMetrics(
  yearAgg: YearAggregates,
  startMD: string,
  endMD: string,
  isFullWindow: boolean,
): WindowMetrics {
  let msgCount = 0;
  let activeDays = 0;
  let matchedDays = 0;
  const byDay = yearAgg.byDay;
  if (byDay !== null && typeof byDay === "object") {
    for (const [monthDay, raw] of Object.entries(byDay)) {
      if (!/^\d{2}-\d{2}$/.test(monthDay)) continue;
      if (monthDay === "02-29") continue;
      if (monthDay < startMD || monthDay > endMD) continue;
      if (!isFiniteNumber(raw) || raw <= 0) continue;
      matchedDays += 1;
      msgCount += raw;
      activeDays += 1;
    }
  }
  // Hand-built aggregates may carry only yearly totals and an empty byDay.
  if (matchedDays === 0 && isFullWindow) {
    const total =
      isFiniteNumber(yearAgg.msgCount) && yearAgg.msgCount > 0
        ? yearAgg.msgCount
        : 0;
    const active =
      isFiniteNumber(yearAgg.activeDays) && yearAgg.activeDays > 0
        ? yearAgg.activeDays
        : 0;
    if (total > 0) {
      msgCount = total;
      activeDays = active;
    }
  }
  return { msgCount, activeDays };
}

function cardVolume(current: WindowMetrics, previous: WindowMetrics): YoyCard {
  const currentAvg =
    current.activeDays > 0
      ? current.msgCount / current.activeDays
      : current.msgCount === 0
        ? 0
        : Number.NaN;
  const previousAvg =
    previous.activeDays > 0
      ? previous.msgCount / previous.activeDays
      : previous.msgCount === 0
        ? 0
        : Number.NaN;
  const rows: YoyRow[] = [
    {
      label: "Сообщений",
      current: formatInt(current.msgCount),
      previous: formatInt(previous.msgCount),
      delta: formatDelta(current.msgCount, previous.msgCount),
    },
    {
      label: "Активных дней",
      current: formatInt(current.activeDays),
      previous: formatInt(previous.activeDays),
      delta: formatDelta(current.activeDays, previous.activeDays),
    },
    {
      label: "В среднем в активный день",
      current: formatDecimal(currentAvg, 1),
      previous: formatDecimal(previousAvg, 1),
      delta: formatDelta(currentAvg, previousAvg),
    },
  ];
  return { code: "volume", title: "Объём", rows };
}

function sanitizeHourHist(hist: unknown): number[] | null {
  if (!Array.isArray(hist) || hist.length < 24) return null;
  const result: number[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const value = hist[hour];
    result.push(isFiniteNumber(value) && value > 0 ? value : 0);
  }
  return result;
}

function sumCounts(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    if (isFiniteNumber(value) && value > 0) total += value;
  }
  return total;
}

function peakHour(hist: readonly number[]): number {
  let bestHour = 0;
  let bestCount = -1;
  for (let hour = 0; hour < hist.length; hour += 1) {
    const count = hist[hour] ?? 0;
    if (count > bestCount) {
      bestCount = count;
      bestHour = hour;
    }
  }
  return bestHour;
}

function formatHour(hour: number): string {
  if (!Number.isInteger(hour)) return EMPTY_VALUE;
  const clamped = Math.max(0, Math.min(23, hour));
  return `${String(clamped).padStart(2, "0")}:00`;
}

function formatHourDelta(current: number, previous: number): string {
  if (current === previous) return SAME_TEXT;
  let shift = current - previous;
  if (shift > 12) shift -= 24;
  if (shift < -12) shift += 24;
  if (shift === 0) return SAME_TEXT;
  return `сдвинулось на ${shift > 0 ? "+" : ""}${shift} ч`;
}

function cardChronotype(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
): YoyCard | null {
  const currentHist = sanitizeHourHist(currentAgg.hourHist);
  const previousHist = sanitizeHourHist(previousAgg.hourHist);
  if (!currentHist || !previousHist) return null;
  const currentTotal = sumCounts(currentHist);
  const previousTotal = sumCounts(previousHist);
  if (currentTotal <= 0 || previousTotal <= 0) return null;
  const currentNight = sumCounts(currentHist.slice(0, 6)) / currentTotal;
  const previousNight = sumCounts(previousHist.slice(0, 6)) / previousTotal;
  const currentPeak = peakHour(currentHist);
  const previousPeak = peakHour(previousHist);
  const rows: YoyRow[] = [
    {
      label: "Час пика",
      current: formatHour(currentPeak),
      previous: formatHour(previousPeak),
      delta: formatHourDelta(currentPeak, previousPeak),
    },
    {
      label: "Ночные сообщения",
      current: formatPercentShare(currentNight),
      previous: formatPercentShare(previousNight),
      delta: formatDelta(currentNight, previousNight, null),
    },
  ];
  return { code: "chronotype", title: "Когда пишете", rows };
}

function collectTokens(
  items: readonly unknown[] | undefined,
  field: "w" | "e",
  scrubber: NameScrubber | null,
): Map<string, number> {
  const counts = new Map<string, number>();
  if (!Array.isArray(items)) return counts;
  for (const item of items) {
    if (item === null || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const token = record[field];
    const count = record.c;
    if (typeof token !== "string" || token.length === 0) continue;
    if (!isFiniteNumber(count) || count < thresholds.yoy.minWordCount) continue;
    if (scrubber?.matches(token)) continue;
    const existing = counts.get(token) ?? 0;
    if (count > existing) counts.set(token, count);
  }
  const sorted = [...counts.entries()].sort((a, b) =>
    b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
  );
  return new Map(sorted.slice(0, thresholds.yoy.topWordsLimit));
}

function collectYearTokens(
  yearAgg: YearAggregates,
  scrubber: NameScrubber | null,
): Map<string, number> {
  const words = collectTokens(yearAgg.topWords, "w", scrubber);
  const emoji = collectTokens(yearAgg.topEmoji, "e", scrubber);
  const merged = new Map<string, number>(words);
  for (const [token, count] of emoji) {
    const existing = merged.get(token) ?? 0;
    if (count > existing) merged.set(token, count);
  }
  return merged;
}

function cardWords(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
  scrubber: NameScrubber | null,
): YoyCard | null {
  const currentTokens = collectYearTokens(currentAgg, scrubber);
  const previousTokens = collectYearTokens(previousAgg, scrubber);
  const added = [...currentTokens.entries()]
    .filter(([token]) => !previousTokens.has(token))
    .sort((a, b) =>
      b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
    )
    .slice(0, 5);
  const dropped = [...previousTokens.entries()]
    .filter(([token]) => !currentTokens.has(token))
    .sort((a, b) =>
      b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
    )
    .slice(0, 5);
  if (added.length === 0 && dropped.length === 0) return null;
  const rows: YoyRow[] = [];
  for (const [token, count] of added) {
    rows.push({
      label: token,
      current: formatInt(count),
      previous: "0",
      delta: formatDelta(count, 0),
    });
  }
  for (const [token, count] of dropped) {
    rows.push({
      label: token,
      current: "0",
      previous: formatInt(count),
      delta: formatDelta(0, count),
    });
  }
  return { code: "words", title: "Слова", rows };
}

function participantCount(yearAgg: YearAggregates, id: string): number {
  const entry = yearAgg.participants?.[id];
  return isFiniteNumber(entry?.msgCount) && entry.msgCount > 0
    ? entry.msgCount
    : 0;
}

function initiatorCount(yearAgg: YearAggregates, id: string): number {
  const value = yearAgg.initiators?.[id];
  return isFiniteNumber(value) && value > 0 ? value : 0;
}

function persistentIds(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
): string[] {
  const current = currentAgg.participants;
  const previous = previousAgg.participants;
  if (!current || !previous) return [];
  return Object.keys(current).filter(
    (id) =>
      participantCount(currentAgg, id) >= thresholds.yoy.personMinMsgs &&
      participantCount(previousAgg, id) >= thresholds.yoy.personMinMsgs,
  );
}

function hasParticipantData(yearAgg: YearAggregates): boolean {
  return (
    yearAgg.participants !== null &&
    typeof yearAgg.participants === "object" &&
    Object.keys(yearAgg.participants).length > 0
  );
}

function persistentShare(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
  persistent: readonly string[],
): number | null {
  if (!hasParticipantData(currentAgg) || !hasParticipantData(previousAgg)) {
    return null;
  }
  let persistentMessages = 0;
  for (const id of persistent) {
    persistentMessages += participantCount(currentAgg, id);
  }
  let total = 0;
  for (const id of Object.keys(currentAgg.participants)) {
    total += participantCount(currentAgg, id);
  }
  if (total <= 0) return null;
  return persistentMessages / total;
}

function participantNumbers(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
): Map<string, number> {
  const ids = new Set<string>([
    ...Object.keys(currentAgg.participants ?? {}),
    ...Object.keys(previousAgg.participants ?? {}),
  ]);
  const sorted = [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const numbers = new Map<string, number>();
  for (let index = 0; index < sorted.length; index += 1) {
    const id = sorted[index];
    if (id !== undefined) numbers.set(id, index + 1);
  }
  return numbers;
}

function participantNames(
  currentAgg: YearAggregates,
  names: readonly (string | null | undefined)[] | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  if (!names) return map;
  const ids = Object.keys(currentAgg.participants ?? {});
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    const name = names[index];
    if (id !== undefined && typeof name === "string" && name.trim() !== "") {
      map.set(id, name.trim());
    }
  }
  return map;
}

function participantLabel(
  id: string,
  hideNames: boolean,
  names: Map<string, string>,
  numbers: Map<string, number>,
): string {
  if (!hideNames) {
    const name = names.get(id);
    if (name) return name;
  }
  return `${PERSON_LABEL} ${numbers.get(id) ?? 1}`;
}

function cardInitiators(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
  persistent: readonly string[],
  hideNames: boolean,
  names: Map<string, string>,
  numbers: Map<string, number>,
): YoyCard | null {
  if (persistent.length === 0) return null;
  const ordered = [...persistent].sort((a, b) => {
    const currentDiff =
      initiatorCount(currentAgg, b) - initiatorCount(currentAgg, a);
    if (currentDiff !== 0) return currentDiff;
    const previousDiff =
      initiatorCount(previousAgg, b) - initiatorCount(previousAgg, a);
    if (previousDiff !== 0) return previousDiff;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const rows: YoyRow[] = ordered.slice(0, 10).map((id) => {
    const current = initiatorCount(currentAgg, id);
    const previous = initiatorCount(previousAgg, id);
    return {
      label: participantLabel(id, hideNames, names, numbers),
      current: formatInt(current),
      previous: formatInt(previous),
      delta: formatDelta(current, previous),
    };
  });
  return { code: "initiators", title: "Кто начинает разговор", rows };
}

function cardRecords(
  currentAgg: YearAggregates,
  previousAgg: YearAggregates,
): YoyCard | null {
  const currentStreak = isFiniteNumber(currentAgg.maxStreakDays)
    ? currentAgg.maxStreakDays
    : Number.NaN;
  const previousStreak = isFiniteNumber(previousAgg.maxStreakDays)
    ? previousAgg.maxStreakDays
    : Number.NaN;
  const currentGap = isFiniteNumber(currentAgg.longestGapDays)
    ? currentAgg.longestGapDays
    : Number.NaN;
  const previousGap = isFiniteNumber(previousAgg.longestGapDays)
    ? previousAgg.longestGapDays
    : Number.NaN;
  const hasAny =
    (isFiniteNumber(currentStreak) && currentStreak > 0) ||
    (isFiniteNumber(previousStreak) && previousStreak > 0) ||
    (isFiniteNumber(currentGap) && currentGap > 0) ||
    (isFiniteNumber(previousGap) && previousGap > 0);
  if (!hasAny) return null;
  const rows: YoyRow[] = [
    {
      label: "Серия дней",
      current: formatInt(currentStreak),
      previous: formatInt(previousStreak),
      delta: formatDelta(currentStreak, previousStreak),
    },
    {
      label: "Самая длинная пауза",
      current: formatDecimal(currentGap, 1),
      previous: formatDecimal(previousGap, 1),
      delta: formatDelta(currentGap, previousGap),
    },
  ];
  return { code: "records", title: "Рекорды", rows };
}

function scrubYoyData(yoy: YoyData, scrubber: NameScrubber): YoyData {
  const safe = (value: string, fallback = "…"): string =>
    scrubber.scrub(value, fallback);
  const next: YoyData = {
    windowLabel: safe(yoy.windowLabel),
    footnote: safe(yoy.footnote),
    cards: yoy.cards.map((card) => ({
      code: card.code,
      title: safe(card.title, "Год к году"),
      rows: card.rows.map((row) => ({
        label: safe(row.label),
        current: safe(row.current, EMPTY_VALUE),
        previous: safe(row.previous, EMPTY_VALUE),
        delta: safe(row.delta, EMPTY_VALUE),
      })),
    })),
  };
  if (yoy.anomalyNote !== undefined) {
    next.anomalyNote = safe(yoy.anomalyNote);
  }
  return next;
}

export function buildComparison(
  aggregates: Aggregates,
  options: BuildComparisonOptions,
): YoyData | null {
  const year = options.year;
  if (!Number.isInteger(year)) return null;
  const meta = aggregates.meta;
  if (!meta) return null;
  const first = parseIsoDay(meta.firstMessageDay);
  const last = parseIsoDay(meta.lastMessageDay);
  if (!first || !last) return null;
  if (first.year >= year) return null;

  const currentAgg = aggregates.years[String(year)];
  const previousAgg = aggregates.years[String(year - 1)];
  if (!currentAgg || !previousAgg) return null;

  const incomplete = last.year === year && last.monthDay < "12-31";
  const endMD = normalizeEnd(incomplete ? last.monthDay : "12-31");
  const partialStart = first.year === year - 1 && first.monthDay > "01-01";
  const startMD = normalizeStart(
    first.year === year - 1 ? first.monthDay : "01-01",
  );
  if (startMD > endMD) return null;
  const windowDays = countWindowDays(startMD, endMD);
  if (windowDays < thresholds.yoy.minWindowDays) return null;

  const isFullWindow = startMD === "01-01" && endMD === "12-31";
  const current = windowMetrics(currentAgg, startMD, endMD, isFullWindow);
  const previous = windowMetrics(previousAgg, startMD, endMD, isFullWindow);
  if (
    !isFiniteNumber(current.msgCount) ||
    !isFiniteNumber(current.activeDays) ||
    !isFiniteNumber(previous.msgCount) ||
    !isFiniteNumber(previous.activeDays)
  ) {
    return null;
  }

  const hideNames = options.hideNames === true;
  const scrubber = hideNames ? createNameScrubber(options.names ?? []) : null;

  const windowLabelParts: string[] = [];
  if (partialStart) windowLabelParts.push(`с ${formatDayMonth(startMD)}`);
  if (incomplete) {
    windowLabelParts.push(`по состоянию на ${formatDayMonth(last.monthDay)}`);
  }
  const windowLabel =
    windowLabelParts.length > 0
      ? windowLabelParts.join(" ")
      : `${year - 1} и ${year}`;

  const previousEmpty = previous.msgCount === 0;
  if (previousEmpty) {
    if (
      current.msgCount < thresholds.yoy.minMsgsWindow ||
      current.activeDays < thresholds.yoy.minActiveDays
    ) {
      return null;
    }
    let data: YoyData = {
      windowLabel,
      footnote: FOOTNOTE,
      cards: [cardVolume(current, previous)],
    };
    if (scrubber) data = scrubYoyData(data, scrubber);
    return data;
  }

  if (
    current.msgCount < thresholds.yoy.minMsgsWindow ||
    current.activeDays < thresholds.yoy.minActiveDays ||
    previous.msgCount < thresholds.yoy.minMsgsWindow ||
    previous.activeDays < thresholds.yoy.minActiveDays
  ) {
    return null;
  }

  const persistent = persistentIds(currentAgg, previousAgg);
  const share = persistentShare(currentAgg, previousAgg, persistent);
  const compositionChanged =
    meta.chatKind === "group" &&
    share !== null &&
    share < thresholds.yoy.minPersistentShare;

  const nameMap = participantNames(currentAgg, options.names);
  const numberMap = participantNumbers(currentAgg, previousAgg);

  const volumeCard = cardVolume(current, previous);
  const chronotypeCard = cardChronotype(currentAgg, previousAgg);
  const wordsCard = cardWords(currentAgg, previousAgg, scrubber);
  const initiatorsCard =
    meta.chatKind === "group"
      ? cardInitiators(
          currentAgg,
          previousAgg,
          persistent,
          hideNames,
          nameMap,
          numberMap,
        )
      : null;
  const recordsCard = isFullWindow
    ? cardRecords(currentAgg, previousAgg)
    : null;

  const orderedCards: Array<YoyCard | null> = compositionChanged
    ? [volumeCard, initiatorsCard, chronotypeCard, wordsCard, recordsCard]
    : [volumeCard, chronotypeCard, wordsCard, initiatorsCard, recordsCard];
  const cards: YoyCard[] = [];
  for (const card of orderedCards) {
    if (card && cards.length < 3) cards.push(card);
  }
  if (cards.length === 0) return null;

  const currentDensity =
    current.activeDays > 0 ? current.msgCount / current.activeDays : 0;
  const previousDensity =
    previous.activeDays > 0 ? previous.msgCount / previous.activeDays : 0;
  const anomaly =
    previousDensity > 0 &&
    currentDensity / previousDensity >= thresholds.yoy.anomalyRatio;

  const footnote = compositionChanged
    ? `${FOOTNOTE}; ${COMPOSITION_NOTE}`
    : FOOTNOTE;

  let data: YoyData = {
    windowLabel,
    footnote,
    cards,
  };
  if (anomaly) {
    data = { ...data, anomalyNote: ANOMALY_NOTE };
  }
  if (scrubber) data = scrubYoyData(data, scrubber);
  return data;
}
