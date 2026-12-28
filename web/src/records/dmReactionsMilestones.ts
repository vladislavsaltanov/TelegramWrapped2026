import type { RecordsLibraryItem } from "@tgwrapped/contracts";
import {
  fmtDec1,
  fmtDurationSec,
  fmtPct,
  makeItem,
  medianOrZero,
  type RowSpec,
  toMonthRow,
  unavailableItem,
  type YearContext,
} from "./common.ts";

const GROUP_F = "F" as const;

interface ReactionBreakdown {
  total: number;
  regular: number;
  paid: number;
  custom: number;
}

function reactionSum(m: {
  reactions?: Array<{ type: string; count: number }> | null;
}): ReactionBreakdown {
  let paid = 0;
  let custom = 0;
  let total = 0;
  for (const r of m.reactions ?? []) {
    const c = Number.isFinite(r.count) && r.count > 0 ? r.count : 0;
    total += c;
    if (r.type === "paid") paid += c;
    else if (r.type === "custom_emoji") custom += c;
  }
  return {
    total,
    paid,
    custom,
    regular: Math.max(0, total - paid - custom),
  };
}

export function buildDmReactionsMilestonesRecords(
  ctx: YearContext,
): RecordsLibraryItem[] {
  const out: RecordsLibraryItem[] = [];
  const t = ctx.t;
  const msgs = ctx.yearMsgs;

  // 39. Кто заканчивает разговоры (доля последних сообщений сессий в паре, DM).
  if (ctx.input.mode !== "dm") {
    out.push(
      unavailableItem(39, "endsConversations", GROUP_F, t.reasons.dmOnly),
    );
  } else if (ctx.sessions.length === 0) {
    out.push(
      unavailableItem(39, "endsConversations", GROUP_F, t.reasons.noSessions),
    );
  } else {
    const totalS = ctx.sessions.length;
    const endedBy = new Map<string, number>();
    for (const s of ctx.sessions) {
      const last = s[s.length - 1];
      if (last)
        endedBy.set(last.authorId, (endedBy.get(last.authorId) ?? 0) + 1);
    }
    const ranked = ctx.authorRawIds
      .map((rawId) => ({
        rawId,
        count: endedBy.get(rawId) ?? 0,
        share: (endedBy.get(rawId) ?? 0) / totalS,
      }))
      .sort((a, b) => b.count - a.count || (a.rawId < b.rawId ? -1 : 1));
    const top = ranked[0];
    if (top) {
      out.push(
        makeItem({
          num: 39,
          code: "endsConversations",
          group: GROUP_F,
          available: true,
          value: fmtPct(top.share),
          participantId: ctx.pid(top.rawId),
          context: `${t.labels.endSessionShare} · ${t.labels.sessionsTotalLabel}: ${totalS} (разрыв >3 ч)`,
          detail: t.labels.endSessionCount,
          facts: ranked.slice(0, 4).map((r) => ({
            label: `${t.labels.endSessionCount}: ${r.count} / ${totalS}`,
            value: fmtPct(r.share),
            participantId: ctx.pid(r.rawId),
          })),
        }),
      );
    }
  }

  // 40. Самый долгий ночной разговор (сессии с ≥50% сообщений в 23:00–05:00 локального времени).
  {
    const nightSessions = ctx.sessions
      .map((s) => {
        let night = 0;
        for (const m of s) {
          const h = ctx.hourOf(m.timestampSec);
          if (h >= 23 || h < 5) night += 1;
        }
        const dur =
          (s[s.length - 1]?.timestampSec ?? 0) - (s[0]?.timestampSec ?? 0);
        return { s, night, dur };
      })
      .filter((x) => x.night >= Math.ceil(x.s.length * 0.5) && x.night > 0);
    if (nightSessions.length === 0) {
      out.push(
        unavailableItem(40, "nightTalk", GROUP_F, t.reasons.noNightTalk),
      );
    } else {
      const byCount = [...nightSessions].sort(
        (a, b) => b.s.length - a.s.length || b.dur - a.dur,
      );
      const byDur = [...nightSessions].sort((a, b) => b.dur - a.dur);
      const bestC = byCount[0];
      const bestD = byDur[0];
      const monthNight = new Array<number>(12).fill(0);
      for (const x of nightSessions) {
        const mi = Number((x.s[0]?.day ?? "").slice(5, 7)) - 1;
        if (mi >= 0 && mi < 12) monthNight[mi] = (monthNight[mi] ?? 0) + 1;
      }
      if (bestC && bestD) {
        out.push(
          makeItem({
            num: 40,
            code: "nightTalk",
            group: GROUP_F,
            available: true,
            value: bestC.s.length,
            context: `${t.labels.nightSessionsCount}: ${nightSessions.length} · критерий: ≥50% сообщений сессии в 23:00–05:00 · ${t.ctx.localTimeNote(ctx.input.tz)}`,
            detail: `${bestC.s[0]?.day ?? ""} → ${bestC.s[bestC.s.length - 1]?.day ?? ""} · ${t.labels.sessionDurLabel} ${fmtDurationSec(bestC.dur)}`,
            facts: [
              {
                label: `${t.labels.nightDurTitle} · ${bestD.s[0]?.day ?? ""} → ${bestD.s[bestD.s.length - 1]?.day ?? ""}`,
                value: fmtDurationSec(bestD.dur),
              },
            ],
            rows: byCount.slice(0, 20).map((x) => ({
              label: `${x.s[0]?.day ?? ""} · ${t.labels.sessionDurLabel} ${fmtDurationSec(x.dur)} · ночных ${x.night}/${x.s.length}`,
              value: x.s.length,
            })),
            monthly: ctx.monthKeys.map((mk, i) =>
              toMonthRow(mk, t.monthNames[i] ?? mk, monthNight[i] ?? 0),
            ),
          }),
        );
      }
    }
  }

  // 41. Пересечение часовых паттернов пары и дни, когда активны оба (DM).
  if (ctx.input.mode !== "dm") {
    out.push(unavailableItem(41, "pairHourOverlap", GROUP_F, t.reasons.dmOnly));
  } else if (ctx.authorRawIds.length < 2) {
    out.push(
      unavailableItem(41, "pairHourOverlap", GROUP_F, t.reasons.noPairCurves),
    );
  } else {
    const aId = ctx.authorRawIds[0] ?? "";
    const bId = ctx.authorRawIds[1] ?? "";
    const listA = ctx.byAuthor.get(aId) ?? [];
    const listB = ctx.byAuthor.get(bId) ?? [];
    const histA = new Array<number>(24).fill(0);
    const histB = new Array<number>(24).fill(0);
    for (const m of listA) {
      const h = ctx.hourOf(m.timestampSec);
      if (h >= 0 && h < 24) histA[h] = (histA[h] ?? 0) + 1;
    }
    for (const m of listB) {
      const h = ctx.hourOf(m.timestampSec);
      if (h >= 0 && h < 24) histB[h] = (histB[h] ?? 0) + 1;
    }
    const shareA = histA.map((c) => (listA.length > 0 ? c / listA.length : 0));
    const shareB = histB.map((c) => (listB.length > 0 ? c / listB.length : 0));
    let overlap = 0;
    let bestCommonH = 0;
    let bestCommonVal = -1;
    const gridPct: number[] = [];
    for (let h = 0; h < 24; h += 1) {
      const sa = shareA[h] ?? 0;
      const sb = shareB[h] ?? 0;
      overlap += Math.min(sa, sb);
      const joint = Math.min(sa, sb);
      if (joint > bestCommonVal) {
        bestCommonVal = joint;
        bestCommonH = h;
      }
      gridPct.push(Math.round(sa * 100));
    }
    for (let h = 0; h < 24; h += 1) {
      gridPct.push(Math.round((shareB[h] ?? 0) * 100));
    }
    const daysA = new Set(listA.map((m) => m.day));
    const daysB = new Set(listB.map((m) => m.day));
    let bothDays = 0;
    for (const d of daysA) if (daysB.has(d)) bothDays += 1;
    const activeChatDays = new Set(msgs.map((m) => m.day)).size;

    out.push(
      makeItem({
        num: 41,
        code: "pairHourOverlap",
        group: GROUP_F,
        available: true,
        value: fmtPct(overlap),
        participantId: ctx.pid(aId),
        targetParticipantId: ctx.pid(bId),
        context: `${t.labels.overlapFormula} · ${t.ctx.localTimeNote(ctx.input.tz)}`,
        detail: `${t.labels.bestHourLabel}: ${String(bestCommonH).padStart(2, "0")}:00`,
        facts: [
          {
            label: t.labels.bestHourLabel,
            value: `${String(bestCommonH).padStart(2, "0")}:00`,
          },
          {
            label: `${t.labels.bothDaysLabel} · ${t.labels.bothDaysShareLabel} ${fmtPct(bothDays / Math.max(1, activeChatDays))}`,
            value: bothDays,
          },
        ],
        grid: gridPct,
      }),
    );
  }

  // 42. Сообщение года по реакциям (обычные, paid, custom — максимум суммы count).
  {
    const anyReactionArray = msgs.some((m) => Array.isArray(m.reactions));
    const withReactions = msgs
      .map((m) => ({ m, b: reactionSum(m) }))
      .filter((x) => x.b.total > 0)
      .sort(
        (a, b) => b.b.total - a.b.total || a.m.timestampSec - b.m.timestampSec,
      );
    if (!anyReactionArray) {
      out.push(
        unavailableItem(42, "reactionOfYear", GROUP_F, t.reasons.noReactions),
      );
    } else if (withReactions.length === 0) {
      out.push(
        unavailableItem(
          42,
          "reactionOfYear",
          GROUP_F,
          t.reasons.noReactionCounts,
        ),
      );
    } else {
      const best = withReactions[0];
      const medTotal = medianOrZero(withReactions.map((x) => x.b.total));
      if (best) {
        const b = best.b;
        out.push(
          makeItem({
            num: 42,
            code: "reactionOfYear",
            group: GROUP_F,
            available: true,
            value: b.total,
            participantId: ctx.pid(best.m.authorId),
            context:
              medTotal > 0
                ? `${t.ctx.compareMedian(fmtDec1(b.total / medTotal), `${fmtDec1(medTotal)} реакций`)} · среди ${withReactions.length} сообщений с реакциями`
                : t.labels.reactionsSum,
            detail: `${best.m.day} · ${t.ctx.noQuotesNote}`,
            facts: [
              {
                label: t.labels.reactionsBreakdownLabel,
                value: `${b.regular} · ${b.paid} · ${b.custom}`,
                participantId: ctx.pid(best.m.authorId),
              },
            ],
            rows: withReactions.slice(0, 20).map((x) => ({
              label: `${x.m.day} · ${t.labels.reactionsBreakdownLabel}: ${x.b.regular}/${x.b.paid}/${x.b.custom}`,
              value: x.b.total,
              participantId: ctx.pid(x.m.authorId),
            })),
          }),
        );
      }
    }
  }

  // 43. Майлстоуны переписки: первое, тысячное, самое длинное, самое реагируемое (без цитаты).
  if (msgs.length === 0) {
    out.push(unavailableItem(43, "milestones", GROUP_F, t.reasons.noMessages));
  } else {
    const first = msgs[0];
    const thousand = msgs.length >= 1000 ? msgs[999] : undefined;
    let longest = msgs[0];
    for (const m of msgs) {
      if (m.text.length > (longest?.text.length ?? 0)) longest = m;
    }
    let mostReacted: { m: (typeof msgs)[number]; sum: number } | null = null;
    if (msgs.some((m) => Array.isArray(m.reactions))) {
      for (const m of msgs) {
        const sum = reactionSum(m).total;
        if (sum > 0 && (!mostReacted || sum > mostReacted.sum)) {
          mostReacted = { m, sum };
        }
      }
    }
    const facts: RowSpec[] = [];
    if (first) {
      facts.push({
        label: `${t.labels.firstMsgMilestone} · ${first.day} · ${t.labels.ordinalInYear}`,
        value: 1,
        participantId: ctx.pid(first.authorId),
      });
    }
    if (thousand) {
      facts.push({
        label: `${t.labels.thousandMsgMilestone} · ${thousand.day} · ${t.labels.ordinalInYear}`,
        value: 1000,
        participantId: ctx.pid(thousand.authorId),
      });
    }
    if (longest) {
      facts.push({
        label: `${t.labels.longestMsgMilestone} · ${longest.day}`,
        value: longest.text.length,
        participantId: ctx.pid(longest.authorId),
      });
    }
    if (mostReacted) {
      facts.push({
        label: `${t.labels.reactedMsgMilestone} · ${mostReacted.m.day}`,
        value: mostReacted.sum,
        participantId: ctx.pid(mostReacted.m.authorId),
      });
    }
    out.push(
      makeItem({
        num: 43,
        code: "milestones",
        group: GROUP_F,
        available: facts.length >= 2,
        value: facts.length,
        context: thousand
          ? `Майлстоуны внутри выбранного периода · ${t.ctx.noQuotesNote}`
          : t.ctx.thousandMissing(msgs.length),
        detail: t.ctx.noQuotesNote,
        facts,
      }),
    );
  }

  return out;
}
