import { type RecordsLibraryItem, thresholds } from "@tgwrapped/contracts";
import type { MessageRecord } from "../shared/pipeline.ts";
import {
  fmtDaysSpan,
  fmtDec1,
  fmtDurationSec,
  fmtNum,
  fmtPct,
  makeItem,
  medianOrZero,
  type RowSpec,
  unavailableItem,
  type YearContext,
} from "./common.ts";

const GROUP_D = "D" as const;

/** Path-compressed root resolution for reply chains with cycle guards. */
function buildRootResolver(allById: Map<number, MessageRecord>) {
  const memo = new Map<number, number>();
  return (startId: number): number => {
    const cached = memo.get(startId);
    if (cached !== undefined) return cached;
    let curId = startId;
    let lastKnownId = startId;
    let result = startId;
    const path: number[] = [];
    const visited = new Set<number>();
    let cyclic = false;
    for (let steps = 0; steps < 5000; steps += 1) {
      if (visited.has(curId)) {
        result = startId;
        cyclic = true;
        break;
      }
      const hit = memo.get(curId);
      if (hit !== undefined) {
        result = hit;
        break;
      }
      visited.add(curId);
      const msg = allById.get(curId);
      if (!msg) {
        result = lastKnownId;
        break;
      }
      lastKnownId = curId;
      if (msg.replyToId === null) {
        result = curId;
        break;
      }
      path.push(curId);
      curId = msg.replyToId;
      result = lastKnownId;
    }
    if (!cyclic) {
      for (const id of path) {
        if (!memo.has(id)) memo.set(id, result);
      }
      memo.set(startId, result);
    }
    return result;
  };
}

export function buildConversationRecords(
  ctx: YearContext,
): RecordsLibraryItem[] {
  const out: RecordsLibraryItem[] = [];
  const t = ctx.t;
  const msgs = ctx.yearMsgs;
  const sessions = ctx.sessions;
  const totalSess = sessions.length;

  // 21. Самый длинный разговор года (макс. сообщений и отдельно макс. длительность).
  if (totalSess === 0 || msgs.length === 0) {
    out.push(
      unavailableItem(21, "longestConversation", GROUP_D, t.reasons.noSessions),
    );
  } else {
    let maxCountSess = sessions[0] ?? [];
    let maxDurSess = sessions[0] ?? [];
    for (const s of sessions) {
      if (s.length > maxCountSess.length) maxCountSess = s;
      const dur =
        (s[s.length - 1]?.timestampSec ?? 0) - (s[0]?.timestampSec ?? 0);
      const bestDur =
        (maxDurSess[maxDurSess.length - 1]?.timestampSec ?? 0) -
        (maxDurSess[0]?.timestampSec ?? 0);
      if (dur > bestDur) maxDurSess = s;
    }
    const sessionLens = sessions.map((s) => s.length);
    const medSess = medianOrZero(sessionLens);
    const topCountFirst = maxCountSess[0];
    const topCountLast = maxCountSess[maxCountSess.length - 1];
    const durFirst = maxDurSess[0];
    const durLast = maxDurSess[maxDurSess.length - 1];
    const durSecOf = (arr: readonly MessageRecord[]) =>
      (arr[arr.length - 1]?.timestampSec ?? 0) - (arr[0]?.timestampSec ?? 0);
    const sessMonth = new Array<number>(12).fill(0);
    for (const s of sessions) {
      const day = s[0]?.day ?? "";
      const mi = Number(day.slice(5, 7)) - 1;
      if (mi >= 0 && mi < 12) sessMonth[mi] = (sessMonth[mi] ?? 0) + 1;
    }
    out.push(
      makeItem({
        num: 21,
        code: "longestConversation",
        group: GROUP_D,
        available: true,
        value: maxCountSess.length,
        context: `${t.ctx.compareMedian(
          fmtDec1(maxCountSess.length / Math.max(1, medSess)),
          `${fmtNum(medSess)} ${t.units.messages}`,
        )} · ${t.labels.sessionsTotalLabel}: ${totalSess}`,
        detail: `${topCountFirst?.day ?? ""} → ${topCountLast?.day ?? ""} · ${t.labels.sessionDurLabel}: ${fmtDurationSec(durSecOf(maxCountSess))}`,
        facts: [
          {
            label: `${t.labels.maxSessionDur} · ${durFirst?.day ?? ""} → ${durLast?.day ?? ""}`,
            value: fmtDurationSec(durSecOf(maxDurSess)),
          },
        ],
        rows: [...sessions]
          .sort(
            (a, b) =>
              b.length - a.length ||
              (a[0]?.timestampSec ?? 0) - (b[0]?.timestampSec ?? 0),
          )
          .slice(0, 20)
          .map((s) => ({
            label: `${s[0]?.day ?? ""} · ${t.labels.sessionDurLabel} ${fmtDurationSec(durSecOf(s))}`,
            value: s.length,
          })),
        monthly: ctx.monthKeys.map((mk, i) => ({
          month: mk,
          label: t.monthNames[i] ?? mk,
          value: sessMonth[i] ?? 0,
        })),
      }),
    );
  }

  // 22. Пинг-понг года (строгое чередование ≥6) и быстрая перестрелка (10 ходов).
  {
    const rallies: Array<{
      startIdx: number;
      len: number;
      aId: string;
      bId: string;
      durSec: number;
      day: string;
    }> = [];
    let runStart = 0;
    const pushRun = (endExclusive: number) => {
      const len = endExclusive - runStart;
      if (len < 6) return;
      const a = msgs[runStart];
      const b = msgs[runStart + 1];
      const last = msgs[endExclusive - 1];
      if (!a || !b || !last) return;
      rallies.push({
        startIdx: runStart,
        len,
        aId: a.authorId,
        bId: b.authorId,
        durSec: last.timestampSec - a.timestampSec,
        day: a.day,
      });
    };
    for (let i = 1; i < msgs.length; i += 1) {
      const cur = msgs[i];
      const prev = msgs[i - 1];
      if (!cur || !prev) continue;
      let continues = cur.authorId !== prev.authorId;
      if (continues && i - runStart >= 2) {
        const prevPrev = msgs[i - 2];
        continues =
          prevPrev !== undefined && cur.authorId === prevPrev.authorId;
      }
      if (!continues) {
        pushRun(i);
        runStart = cur.authorId !== prev.authorId ? i - 1 : i;
      }
    }
    pushRun(msgs.length);

    if (rallies.length === 0) {
      out.push(unavailableItem(22, "pingPong", GROUP_D, t.reasons.noRallies));
    } else {
      const sortedRallies = [...rallies].sort(
        (a, b) =>
          b.len - a.len || a.durSec - b.durSec || a.startIdx - b.startIdx,
      );
      const best = sortedRallies[0];
      // Fastest strict-alternation 10-message window across all runs >= 10.
      let fastest10: {
        sec: number;
        ts: number;
        id1: string;
        id2: string;
      } | null = null;
      for (const r of rallies) {
        if (r.len < 10) continue;
        for (let k = 0; k <= r.len - 10; k += 1) {
          const first = msgs[r.startIdx + k];
          const last = msgs[r.startIdx + k + 9];
          const second = msgs[r.startIdx + k + 1];
          if (!first || !last || !second) continue;
          const sec = last.timestampSec - first.timestampSec;
          if (!fastest10 || sec < fastest10.sec) {
            fastest10 = {
              sec,
              ts: first.timestampSec,
              id1: first.authorId,
              id2: second.authorId,
            };
          }
        }
      }
      if (best) {
        const facts: RowSpec[] = [
          {
            label: `${t.labels.pingPongPair} · ${best.day}`,
            value: `${best.len} ${t.labels.rallyTurns}`,
            participantId: ctx.pid(best.aId),
            targetParticipantId: ctx.pid(best.bId),
          },
        ];
        if (fastest10) {
          const day10 =
            msgs.find((m) => m.timestampSec >= fastest10.ts)?.day ?? "";
          facts.push({
            label: `${t.labels.quickTen} · ${day10}`,
            value: fmtDurationSec(fastest10.sec),
            participantId: ctx.pid(fastest10.id1),
            targetParticipantId: ctx.pid(fastest10.id2),
          });
        }
        out.push(
          makeItem({
            num: 22,
            code: "pingPong",
            group: GROUP_D,
            available: true,
            value: best.len,
            context: `${t.labels.rallyTime}: ${fmtDurationSec(best.durSec)} · медиана длины раллей (≥6): ${fmtDec1(medianOrZero(rallies.map((r) => r.len)))}`,
            detail: fastest10
              ? t.labels.quickTen
              : "Серий из 10 строгих ходов нет — показано лучшее ралли от 6 ходов.",
            facts,
            rows: sortedRallies.slice(0, 20).map((r) => ({
              label: `${r.day} · ${t.labels.rallyTime} ${fmtDurationSec(r.durSec)}`,
              value: r.len,
              participantId: ctx.pid(r.aId),
              targetParticipantId: ctx.pid(r.bId),
            })),
          }),
        );
      }
    }
  }

  // 23. Самый глубокий тред и тред года (корень с наибольшим числом потомков).
  const resolveRoot = buildRootResolver(ctx.allById);
  const descendants = new Map<number, number>();
  let foundReplyLinks = 0;

  // Memoized chain message count (path compression, O(N) total, cycle-safe).
  const depthMemo = new Map<number, number>();
  const chainLenFromId = (startId: number): number => {
    const hit = depthMemo.get(startId);
    if (hit !== undefined) return hit;
    const localPath: number[] = [];
    const localSeen = new Set<number>();
    let baseLen = 0;
    let curId = startId;
    let cyclic = false;
    for (let steps = 0; steps < 100_000; steps += 1) {
      if (localSeen.has(curId)) {
        cyclic = true;
        break;
      }
      const cached = depthMemo.get(curId);
      if (cached !== undefined) {
        baseLen = cached;
        break;
      }
      const msg = ctx.allById.get(curId);
      if (!msg || curId <= 0) break;
      localSeen.add(curId);
      localPath.push(curId);
      if (msg.replyToId === null || msg.replyToId <= 0) break;
      curId = msg.replyToId;
    }
    const total = baseLen + localPath.length;
    if (!cyclic) {
      for (let k = 0; k < localPath.length; k += 1) {
        const nodeId = localPath[k];
        if (nodeId !== undefined && !depthMemo.has(nodeId)) {
          depthMemo.set(nodeId, baseLen + (localPath.length - k));
        }
      }
    }
    return total;
  };

  let deepest: { chainLen: number; msg: MessageRecord } | null = null;
  for (const m of msgs) {
    if (m.replyToId === null || m.replyToId <= 0) continue;
    const parent = ctx.allById.get(m.replyToId);
    if (!parent) continue;
    foundReplyLinks += 1;
    const chainLen =
      m.id > 0 ? chainLenFromId(m.id) : chainLenFromId(parent.id) + 1;
    if (!deepest || chainLen > deepest.chainLen) {
      deepest = { chainLen, msg: m };
    }
    const rootId = m.id > 0 ? resolveRoot(m.id) : resolveRoot(parent.id);
    if (rootId !== m.id) {
      descendants.set(rootId, (descendants.get(rootId) ?? 0) + 1);
    }
  }
  if (foundReplyLinks === 0) {
    out.push(unavailableItem(23, "deepThread", GROUP_D, t.reasons.noThreads));
  } else {
    const rootRanks = [...descendants.entries()]
      .map(([rootId, count]) => ({
        rootId,
        count,
        msg: ctx.allById.get(rootId),
      }))
      .filter((r) => r.msg !== undefined)
      .sort((a, b) => b.count - a.count || a.rootId - b.rootId);
    const topRoot = rootRanks[0];
    const facts: RowSpec[] = [];
    if (deepest) {
      facts.push({
        label: `${t.labels.deepestChain} · ${deepest.msg.day}`,
        value: deepest.chainLen,
        participantId: ctx.pid(deepest.msg.authorId),
      });
    }
    if (topRoot?.msg) {
      facts.push({
        label: `${t.labels.rootDateLabel} · ${topRoot.msg.day}`,
        value: `${t.labels.descendants}: ${topRoot.count}`,
        participantId: ctx.pid(topRoot.msg.authorId),
      });
    }
    out.push(
      makeItem({
        num: 23,
        code: "deepThread",
        group: GROUP_D,
        available: true,
        value: deepest?.chainLen ?? 0,
        context: `${t.labels.chainDepth} · ответов по reply_to в периоде с известным родителем: ${foundReplyLinks}`,
        detail: t.ctx.replyWindowNote,
        facts,
        rows: rootRanks.slice(0, 20).map((r) => ({
          label: `${t.labels.rootDateLabel}: ${r.msg?.day ?? ""}`,
          value: r.count,
          participantId: r.msg ? ctx.pid(r.msg.authorId) : undefined,
        })),
      }),
    );
  }

  // 24. Самый старый ответ («спасатель веток») — ответ на самое давнее исходное.
  {
    const replyGaps: Array<{
      gapSec: number;
      replyDay: string;
      parentDay: string;
      rawId: string;
    }> = [];
    for (const m of msgs) {
      if (m.replyToId === null) continue;
      const parent = ctx.allById.get(m.replyToId);
      if (!parent || parent.timestampSec >= m.timestampSec) continue;
      replyGaps.push({
        gapSec: m.timestampSec - parent.timestampSec,
        replyDay: m.day,
        parentDay: parent.day,
        rawId: m.authorId,
      });
    }
    if (replyGaps.length === 0) {
      out.push(
        unavailableItem(24, "oldestReply", GROUP_D, t.reasons.noReplies),
      );
    } else {
      replyGaps.sort((a, b) => b.gapSec - a.gapSec);
      const best = replyGaps[0];
      const olderThan7d = replyGaps.filter((g) => g.gapSec >= 7 * 86400).length;
      if (best) {
        out.push(
          makeItem({
            num: 24,
            code: "oldestReply",
            group: GROUP_D,
            available: true,
            value: fmtDaysSpan(best.gapSec / 86400),
            participantId: ctx.pid(best.rawId),
            context: `${t.ctx.replyWindowNote} · ответов старше 7 дней: ${fmtPct(olderThan7d / replyGaps.length)} от всех ответов с известным родителем`,
            detail: `${t.labels.replyOnLabel} ${best.replyDay} · ${t.labels.replyToOldLabel} ${best.parentDay}`,
            rows: replyGaps.slice(0, 20).map((g) => ({
              label: `${t.labels.replyOnLabel} ${g.replyDay} · ${t.labels.replyToOldLabel} ${g.parentDay}`,
              value: fmtDaysSpan(g.gapSec / 86400),
              participantId: ctx.pid(g.rawId),
            })),
          }),
        );
      }
    }
  }

  // 25. Зачинатель и финишёр (сессии с разрывом >3 ч).
  if (totalSess < 2) {
    out.push(
      unavailableItem(25, "openerFinisher", GROUP_D, t.reasons.noSessions),
    );
  } else {
    const started = new Map<string, number>();
    const ended = new Map<string, number>();
    for (const s of sessions) {
      const first = s[0];
      const last = s[s.length - 1];
      if (first)
        started.set(first.authorId, (started.get(first.authorId) ?? 0) + 1);
      if (last) ended.set(last.authorId, (ended.get(last.authorId) ?? 0) + 1);
    }
    const startShares = new Map<string, number>();
    const endShares = new Map<string, number>();
    for (const id of ctx.authorRawIds) {
      startShares.set(id, (started.get(id) ?? 0) / totalSess);
      endShares.set(id, (ended.get(id) ?? 0) / totalSess);
    }
    let openerId = ctx.authorRawIds[0] ?? "";
    let finisherId = ctx.authorRawIds[0] ?? "";
    for (const id of ctx.authorRawIds) {
      if ((startShares.get(id) ?? 0) > (startShares.get(openerId) ?? 0))
        openerId = id;
      if ((endShares.get(id) ?? 0) > (endShares.get(finisherId) ?? 0))
        finisherId = id;
    }
    out.push(
      makeItem({
        num: 25,
        code: "openerFinisher",
        group: GROUP_D,
        available: true,
        value: fmtPct(startShares.get(openerId) ?? 0),
        participantId: ctx.pid(openerId),
        context: `${t.labels.sessionsTotalLabel}: ${totalSess} · ${t.labels.openerShare}`,
        detail: t.labels.startedEndedCounts,
        facts: [
          {
            label: t.labels.openerShare,
            value: fmtPct(startShares.get(openerId) ?? 0),
            participantId: ctx.pid(openerId),
          },
          {
            label: t.labels.finisherShare,
            value: fmtPct(endShares.get(finisherId) ?? 0),
            participantId: ctx.pid(finisherId),
          },
        ],
        rows: ctx.authorRawIds.slice(0, 20).map((id) => ({
          label: `${t.labels.finisherShare}: ${fmtPct(endShares.get(id) ?? 0)}`,
          value: fmtPct(startShares.get(id) ?? 0),
          participantId: ctx.pid(id),
        })),
      }),
    );
  }

  // 26. Двойной текстовик: доля серий ≥2 подряд, после которых ответил другой.
  {
    const blocks: Array<{
      rawId: string;
      count: number;
      followedByOther: boolean;
    }> = [];
    let i = 0;
    while (i < msgs.length) {
      const first = msgs[i];
      if (!first) break;
      let j = i + 1;
      while (j < msgs.length && msgs[j]?.authorId === first.authorId) j += 1;
      const next = msgs[j];
      blocks.push({
        rawId: first.authorId,
        count: j - i,
        followedByOther: next !== undefined && next.authorId !== first.authorId,
      });
      i = j;
    }
    const perAuthor = new Map<string, { multi: number; eligible: number }>();
    for (const b of blocks) {
      if (!b.followedByOther) continue;
      const e = perAuthor.get(b.rawId) ?? { multi: 0, eligible: 0 };
      e.eligible += 1;
      if (b.count >= 2) e.multi += 1;
      perAuthor.set(b.rawId, e);
    }
    const candidates: Array<{
      rawId: string;
      share: number;
      multi: number;
      eligible: number;
    }> = [];
    for (const [rawId, e] of perAuthor) {
      if (
        e.eligible >= 5 &&
        (ctx.byAuthor.get(rawId)?.length ?? 0) >= ctx.minAuthorMsgs
      ) {
        candidates.push({ rawId, share: e.multi / e.eligible, ...e });
      }
    }
    candidates.sort(
      (a, b) => b.share - a.share || (a.rawId < b.rawId ? -1 : 1),
    );
    if (candidates.length === 0) {
      out.push(
        unavailableItem(26, "doubleTexter", GROUP_D, t.reasons.fewAuthors),
      );
    } else {
      const top = candidates[0];
      const shareMap = new Map(candidates.map((c) => [c.rawId, c.share]));
      if (top) {
        const medShare = medianOrZero(candidates.map((c) => c.share));
        out.push(
          makeItem({
            num: 26,
            code: "doubleTexter",
            group: GROUP_D,
            available: true,
            value: fmtPct(top.share),
            participantId: ctx.pid(top.rawId),
            context: `${t.labels.doubleShareLabel} · ${t.ctx.minAuthorsThreshold(ctx.minAuthorMsgs)} (блоков с ответом ≥5) · ${t.ctx.chatMedianNote(fmtPct(medShare))}`,
            detail:
              shareMap.size > 0 ? `Авторов в сравнении: ${shareMap.size}` : "",
            rows: candidates.slice(0, 20).map((c) => ({
              label: `серий ≥2: ${c.multi} из ${c.eligible} отвеченных блоков`,
              value: fmtPct(c.share),
              participantId: ctx.pid(c.rawId),
            })),
          }),
        );
      }
    }
  }

  // 27. Самая длинная пауза конкретного автора между его сообщениями и возвращение (мягко).
  {
    const pauses: Array<{
      rawId: string;
      gapSec: number;
      prevDay: string;
      returnDay: string;
    }> = [];
    for (const [rawId, list] of ctx.byAuthor) {
      let best: { gapSec: number; prevDay: string; returnDay: string } | null =
        null;
      for (let k = 1; k < list.length; k += 1) {
        const prev = list[k - 1];
        const cur = list[k];
        if (!prev || !cur) continue;
        const gapSec = cur.timestampSec - prev.timestampSec;
        if (gapSec <= 0) continue;
        if (!best || gapSec > best.gapSec) {
          best = { gapSec, prevDay: prev.day, returnDay: cur.day };
        }
      }
      if (best) pauses.push({ rawId, ...best });
    }
    pauses.sort((a, b) => b.gapSec - a.gapSec || (a.rawId < b.rawId ? -1 : 1));
    if (pauses.length === 0) {
      out.push(
        unavailableItem(27, "authorPause", GROUP_D, t.reasons.noAuthorPauses),
      );
    } else {
      const top = pauses[0];
      const medGap = medianOrZero(pauses.map((p) => p.gapSec / 86400));
      if (top) {
        out.push(
          makeItem({
            num: 27,
            code: "authorPause",
            group: GROUP_D,
            available: true,
            value: fmtDaysSpan(top.gapSec / 86400),
            participantId: ctx.pid(top.rawId),
            context: `${t.labels.pauseDaysLabel} · ${t.ctx.chatMedianNote(fmtDaysSpan(medGap))}`,
            detail: `${t.labels.betweenDates} ${top.prevDay} ${t.labels.andDate} ${top.returnDay} · ${t.ctx.noQuotesNote}`,
            rows: pauses.slice(0, 20).map((p) => ({
              label: `${t.labels.betweenDates} ${p.prevDay} ${t.labels.andDate} ${p.returnDay}`,
              value: fmtDaysSpan(p.gapSec / 86400),
              participantId: ctx.pid(p.rawId),
            })),
          }),
        );
      }
    }
  }

  // 28. Асимметрия латентности в DM в обе стороны (медианы ответа, cap 24h как в fingerprint).
  if (ctx.input.mode !== "dm") {
    out.push(unavailableItem(28, "dmLatencyRatio", GROUP_D, t.reasons.dmOnly));
  } else {
    const aId = ctx.authorRawIds[0];
    const bId = ctx.authorRawIds[1];
    if (!aId || !bId) {
      out.push(
        unavailableItem(28, "dmLatencyRatio", GROUP_D, t.reasons.dmOnly),
      );
    } else {
      const capSec = thresholds.common.latencyCapHours * 3600;
      const ab: number[] = [];
      const ba: number[] = [];
      for (const m of msgs) {
        if (m.replyToId === null) continue;
        const parent = ctx.allById.get(m.replyToId);
        if (!parent || parent.timestampSec > m.timestampSec) continue;
        if (m.authorId === aId && parent.authorId === bId) {
          ab.push(Math.min(m.timestampSec - parent.timestampSec, capSec));
        } else if (m.authorId === bId && parent.authorId === aId) {
          ba.push(Math.min(m.timestampSec - parent.timestampSec, capSec));
        }
      }
      if (ab.length < 3 || ba.length < 3) {
        out.push(
          unavailableItem(
            28,
            "dmLatencyRatio",
            GROUP_D,
            t.reasons.noLatencyPair,
          ),
        );
      } else {
        const medAb = medianOrZero(ab);
        const medBa = medianOrZero(ba);
        // ab = replies BY a TO b; ba = replies BY b TO a. Slower side has larger own-reply median.
        const slowerId = medAb >= medBa ? aId : bId;
        const slowerMed = Math.max(medAb, medBa);
        const fasterMed = Math.min(medAb, medBa);
        const ratio = fasterMed > 0 ? slowerMed / fasterMed : 1;
        out.push(
          makeItem({
            num: 28,
            code: "dmLatencyRatio",
            group: GROUP_D,
            available: true,
            value: `в ${fmtDec1(ratio)} раза медленнее`,
            participantId: ctx.pid(slowerId),
            context: `${t.labels.latencyRatioLabel} · cap ${thresholds.common.latencyCapHours} ч как в медиане ответа профиля`,
            detail: `${t.labels.medianReplyOwn}: ${fmtDurationSec(slowerMed)} против ${fmtDurationSec(fasterMed)}`,
            facts: [
              {
                label: t.labels.medianReplyOwn,
                value: fmtDurationSec(medAb),
                participantId: ctx.pid(aId),
              },
              {
                label: t.labels.medianReplyOwn,
                value: fmtDurationSec(medBa),
                participantId: ctx.pid(bId),
              },
            ],
          }),
        );
      }
    }
  }

  // 29. Доли символов каждого и средний/медианный размер сообщения в DM балансе.
  if (ctx.input.mode !== "dm") {
    out.push(unavailableItem(29, "dmCharBalance", GROUP_D, t.reasons.dmOnly));
  } else {
    let totalChars = 0;
    const stats = ctx.authorRawIds.map((rawId) => {
      const list = ctx.byAuthor.get(rawId) ?? [];
      let chars = 0;
      for (const m of list) chars += m.text.length;
      totalChars += chars;
      return {
        rawId,
        chars,
        share: 0,
        avg: list.length > 0 ? chars / list.length : 0,
        med: medianOrZero(list.map((m) => m.text.length)),
      };
    });
    for (const s of stats) s.share = totalChars > 0 ? s.chars / totalChars : 0;
    stats.sort((a, b) => b.share - a.share);
    const top = stats[0];
    if (!top || totalChars === 0) {
      out.push(
        unavailableItem(29, "dmCharBalance", GROUP_D, t.reasons.noMessages),
      );
    } else {
      out.push(
        makeItem({
          num: 29,
          code: "dmCharBalance",
          group: GROUP_D,
          available: true,
          value: fmtPct(top.share),
          participantId: ctx.pid(top.rawId),
          context: `${t.labels.charShareLabel} · ${t.labels.avgAndMedianLen}`,
          detail: `Суммарно символов в тексте DM: ${fmtNum(totalChars)}`,
          facts: stats.slice(0, 6).map((s) => ({
            label: `${t.labels.avgAndMedianLen}: ${fmtNum(s.avg)} / ${fmtNum(s.med)} · ${t.labels.charShareLabel}`,
            value: fmtPct(s.share),
            participantId: ctx.pid(s.rawId),
          })),
        }),
      );
    }
  }

  return out;
}
