import {
  type ChatKind,
  type RecordsGroupCode,
  type RecordsGuess,
  type RecordsGuessOption,
  type RecordsLibraryItem,
  type RecordsMonthRow,
  type RecordsRow,
  thresholds,
} from "@tgwrapped/contracts";
import {
  daysBetween,
  isCapsMessage,
  median,
  sortedMessages,
  weekdayOfDay,
} from "../categories/people/helpers.ts";
import { splitConversations } from "../categories/people/tilt.ts";
import type { MessageRecord, ServiceCallRecord } from "../shared/pipeline.ts";
import { fnv1a32, mulberry32 } from "../shared/seed.ts";
import { codePointLength, forEachWord } from "../text/index.ts";
import { texts } from "../ui/texts.ts";

export type RecordsTexts = typeof texts.recordsLibrary;

export interface RecordsBuildInput {
  /** All messages from export (used for byId lookup of reply parents outside year). */
  messages: readonly MessageRecord[];
  /** Service phone_call records from summary.calls. */
  calls?: readonly ServiceCallRecord[];
  year: number;
  mode: ChatKind;
  chatId: string | null;
  tz: string;
  monthlyTop?: Array<{ month: string; words: Array<{ w: string; c: number }> }>;
  /** Maps raw parser authorId to deck participant id ("p1".."p50") when present. */
  mapAuthorId: (rawAuthorId: string) => string | undefined;
}

export interface MinuteClockInfo {
  hour: number;
  minute: number;
  minuteOfDay: number;
  hhmm: string;
}

export interface YearContext {
  input: RecordsBuildInput;
  t: RecordsTexts;
  yearMsgs: MessageRecord[];
  allById: Map<number, MessageRecord>;
  byAuthor: Map<string, MessageRecord[]>;
  authorRawIds: string[];
  monthTotals: number[];
  monthKeys: string[];
  activeMonthIndices: number[];
  peakMonthIdx: number;
  hourHist: number[];
  hourOf: (ts: number) => number;
  minuteOf: (ts: number) => MinuteClockInfo;
  sessions: MessageRecord[][];
  pid: (rawAuthorId: string) => string | undefined;
  minAuthorMsgs: number;
}

function createMinuteClock(tz: string): (ts: number) => MinuteClockInfo {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  const cache = new Map<number, MinuteClockInfo>();
  return (ts: number) => {
    const bucket = Math.floor(ts / 60);
    const hit = cache.get(bucket);
    if (hit) return hit;
    const parts = formatter.formatToParts(new Date(ts * 1000));
    let hour = 0;
    let minute = 0;
    for (const p of parts) {
      if (p.type === "hour") hour = Number(p.value) % 24;
      else if (p.type === "minute") minute = Number(p.value);
    }
    const hh = String(hour).padStart(2, "0");
    const mm = String(minute).padStart(2, "0");
    const info: MinuteClockInfo = {
      hour,
      minute,
      minuteOfDay: hour * 60 + minute,
      hhmm: `${hh}:${mm}`,
    };
    cache.set(bucket, info);
    return info;
  };
}

export function createYearContext(input: RecordsBuildInput): YearContext {
  const yearMsgs = sortedMessages(
    input.messages.filter((m) => m.day.startsWith(`${input.year}-`)),
  );
  const allById = new Map<number, MessageRecord>();
  for (const m of input.messages) {
    // Ignore invalid/placeholder ids and keep first occurrence on duplicate ids.
    if (m.id <= 0 || allById.has(m.id)) continue;
    allById.set(m.id, m);
  }

  const byAuthor = new Map<string, MessageRecord[]>();
  const monthTotals = new Array<number>(12).fill(0);
  const hourHist = new Array<number>(24).fill(0);
  const clock = createMinuteClock(input.tz);
  const hourCache = new Map<number, number>();
  const hourOf = (ts: number): number => {
    const b = Math.floor(ts / 3600);
    const hit = hourCache.get(b);
    if (hit !== undefined) return hit;
    const h = clock(ts).hour;
    hourCache.set(b, h);
    return h;
  };

  for (const m of yearMsgs) {
    const list = byAuthor.get(m.authorId) ?? [];
    list.push(m);
    byAuthor.set(m.authorId, list);
    const mIdx = Number(m.day.slice(5, 7)) - 1;
    if (mIdx >= 0 && mIdx < 12)
      monthTotals[mIdx] = (monthTotals[mIdx] ?? 0) + 1;
    const h = hourOf(m.timestampSec);
    if (h >= 0 && h < 24) hourHist[h] = (hourHist[h] ?? 0) + 1;
  }

  const authorRawIds = [...byAuthor.keys()].sort((a, b) => {
    const ca = byAuthor.get(a)?.length ?? 0;
    const cb = byAuthor.get(b)?.length ?? 0;
    return cb - ca || (a < b ? -1 : a > b ? 1 : 0);
  });

  const activeMonthIndices: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    if ((monthTotals[i] ?? 0) > 0) activeMonthIndices.push(i);
  }
  let peakMonthIdx = 0;
  for (let i = 0; i < 12; i += 1) {
    if ((monthTotals[i] ?? 0) > (monthTotals[peakMonthIdx] ?? 0))
      peakMonthIdx = i;
  }

  return {
    input,
    t: texts.recordsLibrary,
    yearMsgs,
    allById,
    byAuthor,
    authorRawIds,
    monthTotals,
    monthKeys: Array.from(
      { length: 12 },
      (_, i) => `${input.year}-${String(i + 1).padStart(2, "0")}`,
    ),
    activeMonthIndices,
    peakMonthIdx,
    hourHist,
    hourOf,
    minuteOf: clock,
    sessions: splitConversations(yearMsgs),
    pid: input.mapAuthorId,
    minAuthorMsgs: thresholds.common.minParticipantMessages,
  };
}

const NF_INT = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return NF_INT.format(Math.round(n));
}

export function fmtDec1(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return (Math.round(n * 10) / 10).toFixed(1).replace(".", ",");
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function fmtPct(share: number): string {
  return `${Math.round(clamp01(share) * 100)}%`;
}

export function fmtDurationSec(sec: number): string {
  const u = texts.recordsLibrary.units;
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0)
    return m > 0 ? `${h} ${u.hours} ${m} ${u.minutes}` : `${h} ${u.hours}`;
  if (m > 0)
    return s > 0 ? `${m} ${u.minutes} ${s} ${u.seconds}` : `${m} ${u.minutes}`;
  return `${s} ${u.seconds}`;
}

export function fmtDaysSpan(days: number): string {
  if (!Number.isFinite(days) || days < 0) return "0";
  if (days < 1) return fmtDurationSec(days * 86400);
  if (days < 10) return `${fmtDec1(days)} ${texts.recordsLibrary.units.days}`;
  return `${Math.round(days)} ${texts.recordsLibrary.units.days}`;
}

export function dayIndex(day: string): number {
  const parts = day.split("-");
  return (
    Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) /
    86400000
  );
}

/** Monday-first weekday 0..6 ("Пн".."Вс"). */
export function weekdayMon0(day: string): number {
  const sun0 = weekdayOfDay(day);
  return (sun0 + 6) % 7;
}

export function countWords(text: string): number {
  let n = 0;
  forEachWord(text, () => {
    n += 1;
  });
  return n;
}

export function wordCodePoints(text: string): number {
  return codePointLength(text);
}

export function medianOrZero(values: readonly number[]): number {
  return median(values) ?? 0;
}

/** Share of other values strictly below `target` (percentile 0..100). */
export function percentileBelow(
  values: readonly number[],
  target: number,
): number {
  if (values.length === 0) return 0;
  let below = 0;
  for (const v of values) if (v < target) below += 1;
  return Math.round((below / values.length) * 100);
}

export function rankDesc(values: readonly number[], target: number): number {
  let rank = 1;
  for (const v of values) if (v > target) rank += 1;
  return rank;
}

export function authorVolumeContext(
  ctx: YearContext,
  rawAuthorId: string,
): string {
  const total = ctx.yearMsgs.length;
  const own = ctx.byAuthor.get(rawAuthorId)?.length ?? 0;
  const counts = ctx.authorRawIds.map(
    (id) => ctx.byAuthor.get(id)?.length ?? 0,
  );
  const share = total > 0 ? own / total : 0;
  return `${ctx.t.ctx.shareOfPeriod(fmtPct(share))} · ${ctx.t.ctx.authorRank(
    rankDesc(counts, own),
    counts.length,
    percentileBelow(counts, own),
  )}`;
}

export function monthCompareContext(ctx: YearContext, mIdx: number): string {
  const total = ctx.yearMsgs.length;
  const count = ctx.monthTotals[mIdx] ?? 0;
  const peak = Math.max(1, ctx.monthTotals[ctx.peakMonthIdx] ?? 0);
  const name = ctx.t.monthNames[ctx.peakMonthIdx] ?? "";
  return `${ctx.t.ctx.shareOfPeriod(fmtPct(total > 0 ? count / total : 0))} · ${ctx.t.ctx.comparePeakMonth(
    fmtPct(count / peak),
    name,
  )}`;
}

export function authorMetricContext(
  valuesByRawAuthor: ReadonlyMap<string, number>,
  targetRawId: string,
): string | undefined {
  const target = valuesByRawAuthor.get(targetRawId);
  if (target === undefined || valuesByRawAuthor.size === 0) return undefined;
  const vals = [...valuesByRawAuthor.values()];
  return `${texts.recordsLibrary.ctx.authorMetricPct(
    percentileBelow(vals, target),
    vals.length,
  )} · ${texts.recordsLibrary.ctx.chatMedianNote(fmtDec1(medianOrZero(vals)))}`;
}

export interface RowSpec {
  label: string;
  value: string | number;
  participantId?: string | undefined;
  targetParticipantId?: string | undefined;
}

const PID_RE = /^p[0-9]{1,3}$/u;

export function cleanValue(v: string | number): string | number {
  if (typeof v === "number") {
    return Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : 0;
  }
  return v.slice(0, 160);
}

export function toRow(spec: RowSpec): RecordsRow {
  const row: RecordsRow = {
    label: (spec.label ?? "").slice(0, 120),
    value: cleanValue(spec.value),
  };
  if (spec.participantId && PID_RE.test(spec.participantId)) {
    row.participantId = spec.participantId;
  }
  if (spec.targetParticipantId && PID_RE.test(spec.targetParticipantId)) {
    row.targetParticipantId = spec.targetParticipantId;
  }
  return row;
}

export function toMonthRow(
  month: string,
  label: string,
  value: string | number,
): RecordsMonthRow {
  return {
    month: /^\d{4}-\d{2}$/.test(month) ? month : "2026-01",
    label: label.slice(0, 40),
    value: cleanValue(value),
  };
}

export interface ItemSpec {
  num: number;
  code: string;
  group: RecordsGroupCode;
  available: boolean;
  value: string | number;
  participantId?: string | undefined;
  targetParticipantId?: string | undefined;
  context?: string | undefined;
  detail?: string | undefined;
  reason?: string | undefined;
  facts?: readonly RowSpec[] | undefined;
  rows?: readonly RowSpec[] | undefined;
  monthly?: readonly RecordsMonthRow[] | undefined;
  grid?: readonly number[] | undefined;
  guess?: RecordsGuess | undefined;
}

const NUM_KEY_BY_NUM: Record<number, keyof RecordsTexts["titles"]> = {
  1: "noisyMinute",
  2: "earliestLatest",
  3: "speedShooter",
  4: "monthlyChart",
  5: "chronotype7x24",
  6: "participantEras",
  7: "personalStreaks",
  8: "topVoices",
  9: "voiceMonologue",
  10: "voiceTotals",
  11: "stickerSeries",
  12: "longestCall",
  13: "mediaMix",
  14: "letterOfYear",
  15: "textMonologue",
  16: "laconic",
  17: "longestWord",
  18: "styleAwards",
  19: "editorClean",
  20: "archivistShare",
  21: "longestConversation",
  22: "pingPong",
  23: "deepThread",
  24: "oldestReply",
  25: "openerFinisher",
  26: "doubleTexter",
  27: "authorPause",
  28: "dmLatencyRatio",
  29: "dmCharBalance",
  30: "replyNetwork",
  31: "topInterlocutors",
  32: "magnet",
  33: "quietInterlocutor",
  34: "mediator",
  35: "memeOriginator",
  36: "insideJokes",
  37: "linkKeeper",
  38: "chatPhases",
  39: "endsConversations",
  40: "nightTalk",
  41: "pairHourOverlap",
  42: "reactionOfYear",
  43: "milestones",
  44: "guessBeforeReveal",
  45: "receiptsLibrary",
  46: "bigNumberContext",
};

export function titleForNum(num: number): string {
  const t = texts.recordsLibrary.titles;
  const key = NUM_KEY_BY_NUM[num];
  return key ? t[key] : `Рекорд ${num}`;
}

export function makeItem(spec: ItemSpec): RecordsLibraryItem {
  const item: RecordsLibraryItem = {
    num: Math.max(1, Math.min(46, Math.trunc(spec.num))),
    code:
      spec.code.replace(/[^a-zA-Z0-9:_-]/g, "").slice(0, 48) || `r${spec.num}`,
    group: spec.group,
    title: titleForNum(spec.num).slice(0, 120),
    available: spec.available,
    value: cleanValue(spec.value),
  };
  if (spec.participantId && PID_RE.test(spec.participantId)) {
    item.participantId = spec.participantId;
  }
  if (spec.targetParticipantId && PID_RE.test(spec.targetParticipantId)) {
    item.targetParticipantId = spec.targetParticipantId;
  }
  if (spec.context && spec.context.trim() !== "") {
    item.context = spec.context.slice(0, 240);
  }
  if (spec.detail && spec.detail.trim() !== "") {
    item.detail = spec.detail.slice(0, 240);
  }
  if (!spec.available && spec.reason && spec.reason.trim() !== "") {
    item.reason = spec.reason.slice(0, 200);
  }
  if (spec.facts && spec.facts.length > 0) {
    item.facts = spec.facts.slice(0, 6).map(toRow);
  }
  if (spec.rows && spec.rows.length > 0) {
    item.rows = spec.rows.slice(0, 20).map(toRow);
  }
  if (spec.monthly && spec.monthly.length > 0) {
    item.monthly = spec.monthly.slice(0, 12).map((m) => ({
      month: m.month,
      label: m.label.slice(0, 40),
      value: cleanValue(m.value),
    }));
  }
  if (spec.grid && spec.grid.length > 0) {
    item.grid = spec.grid
      .slice(0, 168)
      .map((x) => Math.max(0, Math.round(Number.isFinite(x) ? x : 0)));
  }
  if (spec.guess) {
    const g = spec.guess;
    const ids = new Set(g.options.map((o) => o.id));
    const validIds =
      new Set(g.options.map((o) => o.id)).size === g.options.length;
    if (
      ids.has(g.correctOptionId) &&
      validIds &&
      g.options.length >= 2 &&
      g.options.length <= 4 &&
      g.question.trim() !== ""
    ) {
      const options: RecordsGuessOption[] = g.options.map((o) => {
        const out: RecordsGuessOption = {
          id: o.id.slice(0, 32),
          label: (o.label ?? "").slice(0, 120),
        };
        if (o.participantId && PID_RE.test(o.participantId)) {
          out.participantId = o.participantId;
        }
        return out;
      });
      item.guess = {
        question: g.question.slice(0, 200),
        options,
        correctOptionId: g.correctOptionId,
      };
    }
  }
  return item;
}

export function unavailableItem(
  num: number,
  code: string,
  group: RecordsGroupCode,
  reason: string,
): RecordsLibraryItem {
  return makeItem({
    num,
    code,
    group,
    available: false,
    value: "—",
    reason,
  });
}

export interface GuessOptSpec {
  label?: string | undefined;
  participantId?: string | undefined;
}

function guessOptKey(o: GuessOptSpec): string {
  return `${o.participantId ?? ""}|${o.label ?? ""}`;
}

export function makeSeededGuess(
  seedKey: string,
  salt: string,
  question: string,
  correct: GuessOptSpec,
  distractors: readonly GuessOptSpec[],
): RecordsGuess | undefined {
  const correctKey = guessOptKey(correct);
  const pool: GuessOptSpec[] = [];
  const seen = new Set<string>([correctKey]);
  for (const d of distractors) {
    const k = guessOptKey(d);
    if (seen.has(k)) continue;
    seen.add(k);
    pool.push(d);
  }
  const rng = mulberry32(fnv1a32(`${seedKey}|guess|${salt}`));
  const shuffledPool = [...pool];
  for (let i = shuffledPool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = shuffledPool[i] as GuessOptSpec;
    const b = shuffledPool[j] as GuessOptSpec;
    shuffledPool[i] = b;
    shuffledPool[j] = a;
  }
  const chosen = shuffledPool.slice(0, 3);
  const combined: GuessOptSpec[] = [correct, ...chosen];
  for (let i = combined.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = combined[i] as GuessOptSpec;
    const b = combined[j] as GuessOptSpec;
    combined[i] = b;
    combined[j] = a;
  }
  if (combined.length < 2) return undefined;

  const options: RecordsGuessOption[] = combined.map((o, idx) => {
    const opt: RecordsGuessOption = {
      id: `opt${idx}`,
      label: o.label ?? "",
    };
    if (o.participantId) opt.participantId = o.participantId;
    return opt;
  });
  const correctIdx = combined.findIndex((o) => guessOptKey(o) === correctKey);
  if (correctIdx < 0) return undefined;
  return {
    question,
    options,
    correctOptionId: `opt${correctIdx}`,
  };
}

export function daysBetweenDays(a: string, b: string): number {
  return daysBetween(a, b);
}

export { isCapsMessage, median, splitConversations };
