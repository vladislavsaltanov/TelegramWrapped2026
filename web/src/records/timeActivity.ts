import type { RecordsLibraryItem, RecordsMonthRow } from "@tgwrapped/contracts";
import {
  authorMetricContext,
  dayIndex,
  fmtDaysSpan,
  fmtNum,
  fmtPct,
  makeItem,
  makeSeededGuess,
  medianOrZero,
  monthCompareContext,
  type RowSpec,
  toMonthRow,
  unavailableItem,
  weekdayMon0,
  type YearContext,
} from "./common.ts";

const GROUP_A = "A" as const;

function allMonthRows(ctx: YearContext): RecordsMonthRow[] {
  return ctx.monthKeys.map((mk, i) =>
    toMonthRow(mk, ctx.t.monthNames[i] ?? mk, ctx.monthTotals[i] ?? 0),
  );
}

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

export function buildTimeActivityRecords(
  ctx: YearContext,
): RecordsLibraryItem[] {
  const out: RecordsLibraryItem[] = [];
  const t = ctx.t;
  const msgs = ctx.yearMsgs;
  const total = msgs.length;

  // 1. Самая шумная минута (скользящее 60-секундное окно).
  if (total === 0) {
    out.push(unavailableItem(1, "noisyMinute", GROUP_A, t.reasons.noMessages));
  } else {
    let bestCount = 0;
    let bestStart = 0;
    let end = 0;
    for (let start = 0; start < msgs.length; start += 1) {
      const ts = msgs[start]?.timestampSec ?? 0;
      while (end < msgs.length && (msgs[end]?.timestampSec ?? 0) - ts < 60) {
        end += 1;
      }
      const count = end - start;
      if (count > bestCount) {
        bestCount = count;
        bestStart = start;
      }
    }
    // Non-overlapping top windows for Receipts (avoid 20 shifted duplicates of one burst).
    const candidates: Array<{ count: number; idx: number }> = [];
    let wEnd = 0;
    for (let s = 0; s < msgs.length; s += 1) {
      const ts = msgs[s]?.timestampSec ?? 0;
      if (wEnd < s) wEnd = s;
      while (wEnd < msgs.length && (msgs[wEnd]?.timestampSec ?? 0) - ts < 60) {
        wEnd += 1;
      }
      const count = wEnd - s;
      if (count >= Math.max(1, Math.floor(bestCount * 0.4))) {
        candidates.push({ count, idx: s });
      }
    }
    candidates.sort((a, b) => b.count - a.count || a.idx - b.idx);
    const pickedRows: RowSpec[] = [];
    const intervals: Array<{ from: number; to: number }> = [];
    for (const c of candidates) {
      if (pickedRows.length >= 20) break;
      const startTs = msgs[c.idx]?.timestampSec ?? 0;
      if (intervals.some((iv) => startTs < iv.to && startTs + 60 > iv.from)) {
        continue;
      }
      intervals.push({ from: startTs, to: startTs + 60 });
      const windowAuthors = new Set<string>();
      for (let k = c.idx; k < msgs.length; k += 1) {
        const m = msgs[k];
        if (!m || m.timestampSec - startTs >= 60) break;
        windowAuthors.add(m.authorId);
      }
      const first = msgs[c.idx];
      const clock = first ? ctx.minuteOf(first.timestampSec) : null;
      pickedRows.push({
        label: `${first?.day ?? ""} ${clock?.hhmm ?? ""} · авторов ${windowAuthors.size}`,
        value: c.count,
      });
    }
    const bestMsg = msgs[bestStart];
    const bestTs = bestMsg?.timestampSec ?? 0;
    const bestClock = ctx.minuteOf(bestTs);
    const bestAuthors = new Set<string>();
    for (let k = bestStart; k < msgs.length; k += 1) {
      const m = msgs[k];
      if (!m || m.timestampSec - bestTs >= 60) break;
      bestAuthors.add(m.authorId);
    }
    const mIdx =
      Number((bestMsg?.day ?? `${ctx.input.year}-01-01`).slice(5, 7)) - 1;
    out.push(
      makeItem({
        num: 1,
        code: "noisyMinute",
        group: GROUP_A,
        available: true,
        value: bestCount,
        context: `${t.ctx.windowFormula(60)} · ${monthCompareContext(ctx, Math.max(0, Math.min(11, mIdx)))}`,
        detail: `${bestMsg?.day ?? ""} ${bestClock.hhmm} · ${t.labels.distinctAuthors}: ${bestAuthors.size}`,
        rows: pickedRows,
        monthly: allMonthRows(ctx),
      }),
    );
  }

  // 2. Самое раннее и самое позднее по времени суток сообщение (экстремумы времени суток).
  if (total === 0) {
    out.push(
      unavailableItem(2, "earliestLatest", GROUP_A, t.reasons.noMessages),
    );
  } else {
    let earliest = msgs[0];
    let latest = msgs[0];
    for (const m of msgs) {
      const curMin = ctx.minuteOf(m.timestampSec).minuteOfDay;
      if (
        !earliest ||
        curMin < ctx.minuteOf(earliest.timestampSec).minuteOfDay
      ) {
        earliest = m;
      }
      if (!latest || curMin > ctx.minuteOf(latest.timestampSec).minuteOfDay) {
        latest = m;
      }
    }
    const eClock = earliest ? ctx.minuteOf(earliest.timestampSec) : null;
    const lClock = latest ? ctx.minuteOf(latest.timestampSec) : null;
    const spanMin =
      eClock && lClock
        ? (lClock.minuteOfDay - eClock.minuteOfDay + 1440) % 1440
        : 0;
    out.push(
      makeItem({
        num: 2,
        code: "earliestLatest",
        group: GROUP_A,
        available: true,
        value: `${eClock?.hhmm ?? "—"} – ${lClock?.hhmm ?? "—"}`,
        participantId: earliest ? ctx.pid(earliest.authorId) : undefined,
        context: `Размах суточного времени: ${fmtDaysSpan(spanMin / 1440)} · ${t.ctx.localTimeNote(ctx.input.tz)}`,
        detail: t.labels.timeOfDayNote,
        facts: [
          {
            label: `${t.labels.earliestClock} · ${earliest?.day ?? ""}`,
            value: eClock?.hhmm ?? "—",
            participantId: earliest ? ctx.pid(earliest.authorId) : undefined,
          },
          {
            label: `${t.labels.latestClock} · ${latest?.day ?? ""}`,
            value: lClock?.hhmm ?? "—",
            participantId: latest ? ctx.pid(latest.authorId) : undefined,
          },
        ],
      }),
    );
  }

  // 3. Скорострел: максимум сообщений одного автора за скользящие 10 минут (600 с).
  if (total === 0) {
    out.push(unavailableItem(3, "speedShooter", GROUP_A, t.reasons.noMessages));
  } else {
    let globalBest = { count: 0, rawAuthorId: "", startTs: 0 };
    const perAuthorBest = new Map<string, number>();
    const burstCandidates: Array<{
      count: number;
      rawAuthorId: string;
      startTs: number;
    }> = [];
    for (const [rawId, list] of ctx.byAuthor) {
      let bestForAuthor = 0;
      let wEnd = 0;
      for (let s = 0; s < list.length; s += 1) {
        const ts = list[s]?.timestampSec ?? 0;
        if (wEnd < s) wEnd = s;
        while (
          wEnd < list.length &&
          (list[wEnd]?.timestampSec ?? 0) - ts < 600
        ) {
          wEnd += 1;
        }
        const count = wEnd - s;
        if (count > bestForAuthor) bestForAuthor = count;
        if (count >= 3) {
          burstCandidates.push({ count, rawAuthorId: rawId, startTs: ts });
        }
        if (count > globalBest.count) {
          globalBest = { count, rawAuthorId: rawId, startTs: ts };
        }
      }
      perAuthorBest.set(rawId, bestForAuthor);
    }
    burstCandidates.sort(
      (a, b) =>
        b.count - a.count ||
        a.startTs - b.startTs ||
        (a.rawAuthorId < b.rawAuthorId ? -1 : 1),
    );
    const rows: RowSpec[] = [];
    const usedIntervals = new Map<
      string,
      Array<{ from: number; to: number }>
    >();
    for (const b of burstCandidates) {
      if (rows.length >= 20) break;
      const ivs = usedIntervals.get(b.rawAuthorId) ?? [];
      if (ivs.some((iv) => b.startTs < iv.to && b.startTs + 600 > iv.from))
        continue;
      ivs.push({ from: b.startTs, to: b.startTs + 600 });
      usedIntervals.set(b.rawAuthorId, ivs);
      const mClock = ctx.minuteOf(b.startTs);
      const day = msgs.find((m) => m.timestampSec >= b.startTs)?.day ?? "";
      rows.push({
        label: `${day} ${mClock.hhmm}`,
        value: b.count,
        participantId: ctx.pid(b.rawAuthorId),
      });
    }
    const bestDate = msgs.find((m) => m.timestampSec >= globalBest.startTs);
    const bestClock = ctx.minuteOf(globalBest.startTs);
    out.push(
      makeItem({
        num: 3,
        code: "speedShooter",
        group: GROUP_A,
        available: true,
        value: globalBest.count,
        participantId: ctx.pid(globalBest.rawAuthorId),
        context:
          authorMetricContext(perAuthorBest, globalBest.rawAuthorId) ??
          t.ctx.windowFormula(600),
        detail: `${bestDate?.day ?? ""} ${bestClock.hhmm} · ${t.ctx.windowFormula(600)}`,
        rows,
        monthly: allMonthRows(ctx),
        guess: makeSeededGuess(
          `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
          "speedShooter",
          "Кто выпустил больше всего сообщений за одно 10-минутное окно?",
          { participantId: ctx.pid(globalBest.rawAuthorId) },
          ctx.authorRawIds.flatMap((id) => {
            if (id === globalBest.rawAuthorId) return [];
            const pid = ctx.pid(id);
            return pid !== undefined ? [{ participantId: pid }] : [];
          }),
        ),
      }),
    );
  }

  // 4. Динамика по месяцам — ранжированный чарт.
  if (total === 0 || ctx.activeMonthIndices.length === 0) {
    out.push(unavailableItem(4, "monthlyChart", GROUP_A, t.reasons.noMessages));
  } else {
    const ranked = ctx.monthKeys
      .map((_mk, i) => ({ i, count: ctx.monthTotals[i] ?? 0 }))
      .sort((a, b) => b.count - a.count || a.i - b.i);
    const peakName = t.monthNames[ctx.peakMonthIdx] ?? "";
    const peakCount = ctx.monthTotals[ctx.peakMonthIdx] ?? 0;
    out.push(
      makeItem({
        num: 4,
        code: "monthlyChart",
        group: GROUP_A,
        available: true,
        value: peakName,
        context: monthCompareContext(ctx, ctx.peakMonthIdx),
        detail: `${peakName} (${ctx.monthKeys[ctx.peakMonthIdx]}) — ${fmtNum(peakCount)} ${t.units.messages}`,
        rows: ranked.map((r) => ({
          label: t.monthNames[r.i] ?? "",
          value: r.count,
        })),
        monthly: allMonthRows(ctx),
        guess: makeSeededGuess(
          `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
          "monthlyChart",
          "В каком месяце в чате было больше всего сообщений?",
          { label: peakName },
          ctx.monthKeys
            .map((_mk, i) => ({ label: t.monthNames[i] ?? "" }))
            .filter((_o, i) => i !== ctx.peakMonthIdx),
        ),
      }),
    );
  }

  // 5. Полный хронотип 7×24 (Пн..Вс × 0..23) + пиковые час и день.
  if (total === 0) {
    out.push(
      unavailableItem(5, "chronotype7x24", GROUP_A, t.reasons.noMessages),
    );
  } else {
    const grid = new Array<number>(168).fill(0);
    const weekdayTotals = new Array<number>(7).fill(0);
    for (const m of msgs) {
      const w = weekdayMon0(m.day);
      const h = ctx.hourOf(m.timestampSec);
      const idx = w * 24 + h;
      grid[idx] = (grid[idx] ?? 0) + 1;
      weekdayTotals[w] = (weekdayTotals[w] ?? 0) + 1;
    }
    let bestCell = 0;
    for (let i = 1; i < 168; i += 1) {
      if ((grid[i] ?? 0) > (grid[bestCell] ?? 0)) bestCell = i;
    }
    const bestW = Math.floor(bestCell / 24);
    const bestH = bestCell % 24;
    let bestHour = 0;
    let bestDay = 0;
    for (let h = 0; h < 24; h += 1) {
      if ((ctx.hourHist[h] ?? 0) > (ctx.hourHist[bestHour] ?? 0)) bestHour = h;
    }
    for (let w = 0; w < 7; w += 1) {
      if ((weekdayTotals[w] ?? 0) > (weekdayTotals[bestDay] ?? 0)) bestDay = w;
    }
    const topCells = grid
      .map((c, idx) => ({ c, idx }))
      .filter((x) => x.c > 0)
      .sort((a, b) => b.c - a.c || a.idx - b.idx)
      .slice(0, 20);
    out.push(
      makeItem({
        num: 5,
        code: "chronotype7x24",
        group: GROUP_A,
        available: true,
        value: `${t.weekdayNames[bestW] ?? ""}, ${hourLabel(bestH)}`,
        context: `${t.labels.peakCellLabel}: ${fmtPct(bestCell >= 0 ? (grid[bestCell] ?? 0) / total : 0)} всех сообщений`,
        detail: t.ctx.localTimeNote(ctx.input.tz),
        facts: [
          { label: t.labels.peakHourLabel, value: hourLabel(bestHour) },
          {
            label: t.labels.peakWeekdayLabel,
            value: t.weekdayNames[bestDay] ?? "",
          },
        ],
        rows: topCells.map((c) => {
          const w = Math.floor(c.idx / 24);
          const h = c.idx % 24;
          return {
            label: `${t.weekdayShort[w] ?? ""} ${hourLabel(h)}–${hourLabel((h + 1) % 24)}`,
            value: c.c,
          };
        }),
        grid,
        guess: makeSeededGuess(
          `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
          "peakHour7x24",
          "В какой час суток в чате чаще всего писали сообщения?",
          { label: hourLabel(bestHour) },
          Array.from({ length: 24 }, (_, h) => ({
            label: hourLabel(h),
          })).filter((_o, h) => h !== bestHour),
        ),
      }),
    );
  }

  // 6. Эры активности участников (первое/последнее, длинные выпадения ≥14 дней и возвращения).
  const eraAuthors: Array<{
    rawId: string;
    firstDay: string;
    lastDay: string;
    maxGap: number;
    returns: number;
  }> = [];
  for (const [rawId, list] of ctx.byAuthor) {
    if (list.length < 2) continue;
    let maxGap = 0;
    let returns = 0;
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const cur = list[i];
      if (!prev || !cur) continue;
      const dGap = Math.max(0, dayIndex(cur.day) - dayIndex(prev.day));
      if (dGap > maxGap) maxGap = dGap;
      if (dGap >= 14) returns += 1;
    }
    eraAuthors.push({
      rawId,
      firstDay: list[0]?.day ?? "",
      lastDay: list[list.length - 1]?.day ?? "",
      maxGap,
      returns,
    });
  }
  if (eraAuthors.length === 0) {
    out.push(
      unavailableItem(6, "participantEras", GROUP_A, t.reasons.noAuthorPauses),
    );
  } else {
    eraAuthors.sort((a, b) => b.maxGap - a.maxGap || b.returns - a.returns);
    const withReturns = eraAuthors.filter((a) => a.returns > 0).length;
    const totalReturns = eraAuthors.reduce((s, a) => s + a.returns, 0);
    out.push(
      makeItem({
        num: 6,
        code: "participantEras",
        group: GROUP_A,
        available: true,
        value: withReturns,
        context: `Участников с длинными паузами (≥14 дн.) и возвращениями · медиана макс. паузы: ${fmtDaysSpan(
          medianOrZero(eraAuthors.map((a) => a.maxGap)),
        )}`,
        detail: `${t.labels.eraReturns}: ${fmtNum(totalReturns)}`,
        rows: eraAuthors.slice(0, 20).map((a) => ({
          label: `${a.firstDay} → ${a.lastDay} · ${t.labels.eraReturns}: ${a.returns}`,
          value: a.maxGap,
          participantId: ctx.pid(a.rawId),
        })),
      }),
    );
  }

  // 7. Персональные стрики активности по авторам.
  const streaks = new Map<string, number>();
  for (const [rawId, list] of ctx.byAuthor) {
    const days = [...new Set(list.map((m) => m.day))].sort();
    streaks.set(rawId, bestStreakForAuthor(days, dayIndex));
  }
  const maxStreak = Math.max(0, ...streaks.values());
  if (maxStreak < 2 || total === 0) {
    out.push(
      unavailableItem(7, "personalStreaks", GROUP_A, t.reasons.noStreaks),
    );
  } else {
    // Recompute exact best run window for champion.
    const topStreaks = [...streaks.entries()]
      .map(([rawId, days]) => ({ rawId, days }))
      .sort((a, b) => b.days - a.days || (a.rawId < b.rawId ? -1 : 1));
    const champId = topStreaks[0]?.rawId ?? "";
    const champList = ctx.byAuthor.get(champId) ?? [];
    const champDays = [...new Set(champList.map((m) => m.day))].sort();
    const run = bestRunWindow(champDays);
    out.push(
      makeItem({
        num: 7,
        code: "personalStreaks",
        group: GROUP_A,
        available: true,
        value: maxStreak,
        participantId: ctx.pid(champId),
        context:
          authorMetricContext(streaks, champId) ??
          `${maxStreak} ${t.units.days}`,
        detail: `${run.startDay} – ${run.endDay} · ${t.labels.streakDays}`,
        rows: topStreaks.slice(0, 20).map((s) => {
          const l = ctx.byAuthor.get(s.rawId) ?? [];
          const uniqueDays = new Set(l.map((m) => m.day)).size;
          return {
            label: `${t.labels.streakDays} · активных дней за год ${uniqueDays}`,
            value: s.days,
            participantId: ctx.pid(s.rawId),
          };
        }),
        guess: makeSeededGuess(
          `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
          "personalStreaks",
          "У кого самая длинная личная серия активных дней подряд?",
          { participantId: ctx.pid(champId) },
          topStreaks.slice(1).flatMap((s) => {
            const pid = ctx.pid(s.rawId);
            return pid !== undefined ? [{ participantId: pid }] : [];
          }),
        ),
      }),
    );
  }
  return out;
}

function bestStreakForAuthor(
  days: readonly string[],
  toIdx: (d: string) => number,
): number {
  let best = 0;
  let cur = 0;
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i];
    if (d === undefined) continue;
    cur = i > 0 && toIdx(d) - toIdx(days[i - 1] ?? "") === 1 ? cur + 1 : 1;
    if (cur > best) best = cur;
  }
  return best;
}

function bestRunWindow(days: readonly string[]): {
  startDay: string;
  endDay: string;
} {
  let bestLen = 0;
  let bestEnd = 0;
  let curLen = 0;
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i];
    if (d === undefined) continue;
    if (i > 0 && dayIndex(d) - dayIndex(days[i - 1] ?? "") === 1) {
      curLen += 1;
    } else {
      curLen = 1;
    }
    if (curLen > bestLen) {
      bestLen = curLen;
      bestEnd = i;
    }
  }
  return {
    startDay: days[bestEnd - bestLen + 1] ?? "",
    endDay: days[bestEnd] ?? "",
  };
}
