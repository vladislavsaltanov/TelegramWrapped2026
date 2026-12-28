import type { RecordsLibraryItem } from "@tgwrapped/contracts";
import type { MessageRecord } from "../shared/pipeline.ts";
import {
  authorMetricContext,
  countWords,
  fmtDec1,
  fmtDurationSec,
  fmtNum,
  fmtPct,
  isCapsMessage,
  makeItem,
  medianOrZero,
  type RowSpec,
  unavailableItem,
  type YearContext,
} from "./common.ts";

const GROUP_C = "C" as const;

const URL_OR_TAG_RE = /https?:\/\/\S+|www\.[^\s]+|#\S+/gu;

function fmtSpanSmart(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0 с";
  if (sec >= 2 * 86400) {
    const d = Math.round((sec / 86400) * 10) / 10;
    return `${fmtDec1(d)} дн.`;
  }
  return fmtDurationSec(sec);
}

/** Pool for share-based style awards: >=20 messages, or all authors with >=1 in tiny chats. */
function styleAwardPool(ctx: YearContext): {
  pool: string[];
  usedThreshold: number;
} {
  const strict = ctx.authorRawIds.filter(
    (id) => (ctx.byAuthor.get(id)?.length ?? 0) >= ctx.minAuthorMsgs,
  );
  if (strict.length > 0)
    return { pool: strict, usedThreshold: ctx.minAuthorMsgs };
  return { pool: ctx.authorRawIds, usedThreshold: 1 };
}

export function buildTextStyleRecords(ctx: YearContext): RecordsLibraryItem[] {
  const out: RecordsLibraryItem[] = [];
  const t = ctx.t;
  const msgs = ctx.yearMsgs;
  const textMsgs = msgs.filter((m) => m.text.trim().length > 0);
  const u = t.units;

  // Precompute word counts lazily in a single pass over non-empty texts.
  const wordsById = new Map<number, number>();
  for (const m of textMsgs) {
    wordsById.set(m.id, countWords(m.text));
  }

  // 14. Письмо года: самое длинное по символам и отдельно по словам (без цитаты).
  if (textMsgs.length === 0) {
    out.push(
      unavailableItem(14, "letterOfYear", GROUP_C, t.reasons.noMessages),
    );
  } else {
    let maxChars = textMsgs[0];
    let maxWords = textMsgs[0];
    for (const m of textMsgs) {
      if (!maxChars || m.text.length > maxChars.text.length) maxChars = m;
      const w = wordsById.get(m.id) ?? 0;
      const mw = maxWords ? (wordsById.get(maxWords.id) ?? 0) : 0;
      if (
        !maxWords ||
        w > mw ||
        (w === mw && m.timestampSec < maxWords.timestampSec)
      ) {
        maxWords = m;
      }
    }
    const medLen = medianOrZero(msgs.map((m) => m.text.length));
    const cLen = maxChars?.text.length ?? 0;
    const medStr = `${fmtNum(medLen)} ${t.labels.charsShort}`;
    out.push(
      makeItem({
        num: 14,
        code: "letterOfYear",
        group: GROUP_C,
        available: true,
        value: cLen,
        participantId: maxChars ? ctx.pid(maxChars.authorId) : undefined,
        context:
          medLen > 0
            ? `${t.ctx.compareMedian(fmtDec1(cLen / medLen), medStr)} · ${t.labels.longestByChars}`
            : t.labels.longestByChars,
        detail: `${maxChars?.day ?? ""} · ${t.ctx.noQuotesNote}`,
        facts: [
          {
            label: `${t.labels.longestByChars} · ${maxChars?.day ?? ""}`,
            value: `${fmtNum(cLen)} ${u.characters}`,
            participantId: maxChars ? ctx.pid(maxChars.authorId) : undefined,
          },
          {
            label: `${t.labels.longestByWords} · ${maxWords?.day ?? ""} · ${maxWords?.text.length ?? 0} ${t.labels.charsShort}`,
            value: `${wordsById.get(maxWords?.id ?? -1) ?? 0} ${t.labels.wordsShort}`,
            participantId: maxWords ? ctx.pid(maxWords.authorId) : undefined,
          },
        ],
        rows: [...textMsgs]
          .sort(
            (a, b) =>
              b.text.length - a.text.length || a.timestampSec - b.timestampSec,
          )
          .slice(0, 20)
          .map((m) => ({
            label: `${m.day} · ${wordsById.get(m.id) ?? 0} ${t.labels.wordsShort}`,
            value: m.text.length,
            participantId: ctx.pid(m.authorId),
          })),
      }),
    );
  }

  // 15. Текстовый монолог: серия подряд сообщений одного автора.
  interface TextRun {
    rawId: string;
    count: number;
    chars: number;
    words: number;
    firstTs: number;
    lastTs: number;
    startDay: string;
    endDay: string;
  }
  const runs: TextRun[] = [];
  let curRun: TextRun | null = null;
  const closeRun = () => {
    if (curRun && curRun.count >= 2) runs.push(curRun);
    curRun = null;
  };
  for (const m of msgs) {
    const hasText = m.text.trim().length > 0;
    if (curRun && hasText && m.authorId === curRun.rawId) {
      curRun.count += 1;
      curRun.chars += m.text.length;
      curRun.words += wordsById.get(m.id) ?? 0;
      curRun.lastTs = m.timestampSec;
      curRun.endDay = m.day;
    } else {
      closeRun();
      if (hasText) {
        curRun = {
          rawId: m.authorId,
          count: 1,
          chars: m.text.length,
          words: wordsById.get(m.id) ?? 0,
          firstTs: m.timestampSec,
          lastTs: m.timestampSec,
          startDay: m.day,
          endDay: m.day,
        };
      }
    }
  }
  closeRun();
  if (runs.length === 0) {
    out.push(
      unavailableItem(15, "textMonologue", GROUP_C, t.reasons.noTextRuns),
    );
  } else {
    runs.sort(
      (a, b) => b.count - a.count || b.chars - a.chars || a.firstTs - b.firstTs,
    );
    const best = runs[0];
    if (best) {
      out.push(
        makeItem({
          num: 15,
          code: "textMonologue",
          group: GROUP_C,
          available: true,
          value: best.count,
          participantId: ctx.pid(best.rawId),
          context: `${t.ctx.shareOfPeriod(fmtPct(best.count / Math.max(1, msgs.length)))} · медиана длины серий (≥2): ${fmtDec1(
            medianOrZero(runs.map((r) => r.count)),
          )}`,
          detail: `${best.startDay} → ${best.endDay} · ${t.labels.runSpan}: ${fmtDurationSec(best.lastTs - best.firstTs)}`,
          facts: [
            {
              label: t.labels.charsInRun,
              value: fmtNum(best.chars),
            },
            {
              label: t.labels.wordsInRun,
              value: fmtNum(best.words),
            },
          ],
          rows: runs.slice(0, 20).map((r) => ({
            label: `${r.startDay} · ${r.chars} ${t.labels.charsShort} · ${r.words} ${t.labels.wordsShort} · ${fmtDurationSec(r.lastTs - r.firstTs)}`,
            value: r.count,
            participantId: ctx.pid(r.rawId),
          })),
        }),
      );
    }
  }

  // 16. Самый немногословный ответ и чемпион лаконичности (медиана при ≥50 сообщениях).
  let shortestReply: MessageRecord | null = null;
  for (const m of msgs) {
    const trimmed = m.text.trim();
    if (m.replyToId === null) continue;
    if (m.mediaType !== null && m.mediaType !== undefined) continue;
    if (trimmed.length === 0) continue;
    if (!/[\p{L}\p{N}]/u.test(trimmed)) continue;
    if ((wordsById.get(m.id) ?? 0) < 1) continue;
    if (
      !shortestReply ||
      trimmed.length < shortestReply.text.trim().length ||
      (trimmed.length === shortestReply.text.trim().length &&
        m.timestampSec < shortestReply.timestampSec)
    ) {
      shortestReply = m;
    }
  }
  const laconicCandidates: Array<{
    rawId: string;
    med: number;
    count: number;
  }> = [];
  for (const [rawId, list] of ctx.byAuthor) {
    if (list.length < 50) continue;
    const med = medianOrZero(list.map((m) => m.text.length));
    laconicCandidates.push({ rawId, med, count: list.length });
  }
  laconicCandidates.sort(
    (a, b) => a.med - b.med || (a.rawId < b.rawId ? -1 : 1),
  );
  const champ = laconicCandidates[0] ?? null;

  if (!shortestReply && !champ) {
    out.push(
      unavailableItem(16, "laconic", GROUP_C, t.reasons.noContentReplies),
    );
  } else {
    const shortTrim = shortestReply ? shortestReply.text.trim().length : 0;
    const facts: RowSpec[] = [];
    if (champ) {
      facts.push({
        label: `${t.labels.laconicMedian} · сообщений ${champ.count}`,
        value: `${fmtNum(champ.med)} ${u.characters}`,
        participantId: ctx.pid(champ.rawId),
      });
    }
    if (shortestReply) {
      facts.push({
        label: `${t.labels.shortestReplyLabel} · ${shortestReply.day} · ${wordsById.get(shortestReply.id) ?? 0} ${t.labels.wordsShort}`,
        value: `${fmtNum(shortTrim)} ${u.characters}`,
        participantId: ctx.pid(shortestReply.authorId),
      });
    }
    const headlineVal = champ ? champ.med : shortTrim;
    const headlinePid = champ
      ? ctx.pid(champ.rawId)
      : shortestReply
        ? ctx.pid(shortestReply.authorId)
        : undefined;
    out.push(
      makeItem({
        num: 16,
        code: "laconic",
        group: GROUP_C,
        available: true,
        value: headlineVal,
        participantId: headlinePid,
        context: champ
          ? t.ctx.minAuthorsThreshold(50)
          : `${t.labels.shortestReplyLabel} · ${t.ctx.noQuotesNote}`,
        detail: champ
          ? `${t.labels.laconicMedian} (порог 50 сообщений)`
          : `${t.labels.shortestReplyLabel} (${t.labels.medianCharsLabel})`,
        facts,
        rows: laconicCandidates.slice(0, 20).map((c) => ({
          label: `сообщений ${c.count} · ${t.labels.medianCharsLabel.toLowerCase()}`,
          value: c.med,
          participantId: ctx.pid(c.rawId),
        })),
      }),
    );
  }

  // 17. Самое длинное слово года (без URL и хэштегов).
  const wordFreq = new Map<string, number>();
  for (const m of textMsgs) {
    const cleaned = m.text.replace(URL_OR_TAG_RE, " ");
    const localSeen = new Set<string>();
    for (const token of tokenizeForLongestWord(cleaned)) {
      if (wordFreq.size > 400_000 && !wordFreq.has(token)) continue;
      if (localSeen.has(token)) continue;
      localSeen.add(token);
      wordFreq.set(token, (wordFreq.get(token) ?? 0) + 1);
    }
  }
  const wordsByLen = [...wordFreq.entries()]
    .filter(([w]) => /[\p{L}]/u.test(w) && Array.from(w).length >= 2)
    .map(([w, freq]) => ({ w, len: Array.from(w).length, freq }));
  if (wordsByLen.length === 0) {
    out.push(unavailableItem(17, "longestWord", GROUP_C, t.reasons.noMessages));
  } else {
    wordsByLen.sort(
      (a, b) => b.len - a.len || b.freq - a.freq || (a.w < b.w ? -1 : 1),
    );
    const bestWord = wordsByLen[0];
    if (bestWord) {
      const sameLenCount = wordsByLen.filter(
        (x) => x.len === bestWord.len,
      ).length;
      out.push(
        makeItem({
          num: 17,
          code: "longestWord",
          group: GROUP_C,
          available: true,
          value: bestWord.w,
          context: `Длина: ${bestWord.len} ${u.characters} · встречается в ${bestWord.freq} сообщениях${sameLenCount > 1 ? ` (такой же длины слов: ${sameLenCount}, показано самое частое)` : ""}`,
          detail: "URL и хэштеги исключены из подсчёта",
          rows: wordsByLen.slice(0, 20).map((x) => ({
            label: x.w,
            value: x.len,
          })),
        }),
      );
    }
  }

  // 18. Титулы: «Вопрошающий», «Восклицательный чемпион», «Крикун».
  {
    const { pool, usedThreshold } = styleAwardPool(ctx);
    if (pool.length === 0) {
      out.push(
        unavailableItem(18, "styleAwards", GROUP_C, t.reasons.fewAuthors),
      );
    } else {
      let qBest: { id: string; share: number } | null = null;
      let exBest: { id: string; share: number } | null = null;
      let capsBest: { id: string; share: number } | null = null;
      for (const id of pool) {
        const list = ctx.byAuthor.get(id) ?? [];
        const n = Math.max(1, list.length);
        let q = 0;
        let ex = 0;
        let cap = 0;
        for (const m of list) {
          if (m.text.includes("?")) q += 1;
          if (m.text.includes("!")) ex += 1;
          if (m.text.trim().length >= 3 && isCapsMessage(m.text)) cap += 1;
        }
        const qs = q / n;
        const es = ex / n;
        const cs = cap / n;
        if (!qBest || qs > qBest.share || (qs === qBest.share && id < qBest.id))
          qBest = { id, share: qs };
        if (
          !exBest ||
          es > exBest.share ||
          (es === exBest.share && id < exBest.id)
        )
          exBest = { id, share: es };
        if (
          !capsBest ||
          cs > capsBest.share ||
          (cs === capsBest.share && id < capsBest.id)
        )
          capsBest = { id, share: cs };
      }
      const winners = new Set(
        [qBest?.id, exBest?.id, capsBest?.id].filter(
          (x): x is string => x !== undefined,
        ),
      );
      out.push(
        makeItem({
          num: 18,
          code: "styleAwards",
          group: GROUP_C,
          available: true,
          value: winners.size,
          participantId: qBest ? ctx.pid(qBest.id) : undefined,
          context: `${t.labels.differentAwardWinners} (${t.labels.thresholdUsedLabel}: ≥${usedThreshold} ${u.messages})`,
          detail: t.labels.thresholdUsedLabel,
          facts: [
            qBest
              ? {
                  label: t.labels.questionAward,
                  value: fmtPct(qBest.share),
                  participantId: ctx.pid(qBest.id),
                }
              : { label: t.labels.questionAward, value: "—" },
            exBest
              ? {
                  label: t.labels.exclaimAward,
                  value: fmtPct(exBest.share),
                  participantId: ctx.pid(exBest.id),
                }
              : { label: t.labels.exclaimAward, value: "—" },
            capsBest
              ? {
                  label: t.labels.capsAward,
                  value: fmtPct(capsBest.share),
                  participantId: ctx.pid(capsBest.id),
                }
              : { label: t.labels.capsAward, value: "—" },
          ],
        }),
      );
    }
  }

  // 19. Редактор-чистюля: доля отредактированных, самая быстрая и самая поздняя правка.
  let totalEdited = 0;
  let fastestEdit: { delta: number; day: string; rawId: string } | null = null;
  let latestEdit: { delta: number; day: string; rawId: string } | null = null;
  const editedShareMap = new Map<string, { edited: number; total: number }>();
  for (const m of msgs) {
    const isEdited = m.edited === true;
    const prev = editedShareMap.get(m.authorId) ?? { edited: 0, total: 0 };
    prev.total += 1;
    if (isEdited) prev.edited += 1;
    editedShareMap.set(m.authorId, prev);
    if (isEdited) totalEdited += 1;
    if (isEdited && typeof m.editedSec === "number" && m.editedSec > 0) {
      const delta = m.editedSec - m.timestampSec;
      if (delta >= 0) {
        if (!fastestEdit || delta < fastestEdit.delta) {
          fastestEdit = { delta, day: m.day, rawId: m.authorId };
        }
        if (!latestEdit || delta > latestEdit.delta) {
          latestEdit = { delta, day: m.day, rawId: m.authorId };
        }
      }
    }
  }
  const editorPool = [...editedShareMap.entries()]
    .filter(([, v]) => v.total >= ctx.minAuthorMsgs)
    .map(([rawId, v]) => ({ rawId, share: v.edited / v.total, ...v }));
  const editorPoolFinal =
    editorPool.length > 0
      ? editorPool
      : [...editedShareMap.entries()].map(([rawId, v]) => ({
          rawId,
          share: v.edited / Math.max(1, v.total),
          ...v,
        }));
  editorPoolFinal.sort(
    (a, b) => b.share - a.share || (a.rawId < b.rawId ? -1 : 1),
  );

  if (totalEdited === 0) {
    out.push(unavailableItem(19, "editorClean", GROUP_C, t.reasons.noEdited));
  } else {
    const topEd = editorPoolFinal[0];
    const facts: RowSpec[] = [];
    if (fastestEdit) {
      facts.push({
        label: `${t.labels.fastestEditLabel} · ${fastestEdit.day}`,
        value: fmtSpanSmart(fastestEdit.delta),
        participantId: ctx.pid(fastestEdit.rawId),
      });
    }
    if (latestEdit) {
      facts.push({
        label: `${t.labels.latestEditLabel} · ${latestEdit.day}`,
        value: fmtSpanSmart(latestEdit.delta),
        participantId: ctx.pid(latestEdit.rawId),
      });
    }
    out.push(
      makeItem({
        num: 19,
        code: "editorClean",
        group: GROUP_C,
        available: true,
        value: fmtPct(topEd?.share ?? 0),
        participantId: topEd ? ctx.pid(topEd.rawId) : undefined,
        context: `${t.labels.editedShareLabel} лидера · в чате отредактировано ${totalEdited} из ${msgs.length} сообщений (${fmtPct(totalEdited / Math.max(1, msgs.length))})`,
        detail: fastestEdit
          ? `edited_unixtime − date: от ${fmtSpanSmart(fastestEdit.delta)} до ${fmtSpanSmart(latestEdit?.delta ?? fastestEdit.delta)}`
          : "Точные метки edited_unixtime в выгрузке отсутствуют — показана доля правок.",
        facts,
        rows: editorPoolFinal.slice(0, 20).map((e) => ({
          label: `отредактировано ${e.edited} из ${e.total}`,
          value: fmtPct(e.share),
          participantId: ctx.pid(e.rawId),
        })),
      }),
    );
  }

  // 20. Архивариус: доля сообщений >1000 символов при ≥20 сообщениях у автора.
  const archPool: Array<{
    rawId: string;
    share: number;
    longCount: number;
    total: number;
  }> = [];
  for (const [rawId, list] of ctx.byAuthor) {
    if (list.length < 20) continue;
    let longCount = 0;
    for (const m of list) {
      if (m.text.length > 1000) longCount += 1;
    }
    archPool.push({
      rawId,
      share: longCount / list.length,
      longCount,
      total: list.length,
    });
  }
  archPool.sort((a, b) => b.share - a.share || (a.rawId < b.rawId ? -1 : 1));
  if (archPool.length === 0) {
    out.push(
      unavailableItem(20, "archivistShare", GROUP_C, t.reasons.fewAuthors),
    );
  } else {
    const archShareByRaw = new Map(archPool.map((a) => [a.rawId, a.share]));
    const top = archPool[0];
    if (top) {
      out.push(
        makeItem({
          num: 20,
          code: "archivistShare",
          group: GROUP_C,
          available: true,
          value: fmtPct(top.share),
          participantId: ctx.pid(top.rawId),
          context: `${authorMetricContext(archShareByRaw, top.rawId) ?? ""} · ${t.ctx.minAuthorsThreshold(20)}`,
          detail: t.labels.archivistShareLabel,
          rows: archPool.slice(0, 20).map((a) => ({
            label: `${a.longCount} из ${a.total} сообщений >1000 симв.`,
            value: fmtPct(a.share),
            participantId: ctx.pid(a.rawId),
          })),
        }),
      );
    }
  }

  return out;
}

function tokenizeForLongestWord(text: string): string[] {
  const out: string[] = [];
  const re = /[\p{L}\p{N}]+/gu;
  for (const m of text.matchAll(re)) {
    const tok = m[0].toLowerCase().replace(/ё/g, "е");
    const cpLen = Array.from(tok).length;
    if (cpLen >= 2) out.push(tok);
  }
  return out;
}
