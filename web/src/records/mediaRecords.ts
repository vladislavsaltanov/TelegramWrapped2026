import type { RecordsLibraryItem } from "@tgwrapped/contracts";
import {
  authorVolumeContext,
  fmtDurationSec,
  fmtPct,
  makeItem,
  makeSeededGuess,
  medianOrZero,
  type RowSpec,
  toMonthRow,
  unavailableItem,
  type YearContext,
} from "./common.ts";

const GROUP_B = "B" as const;

interface VoiceMonologueRun {
  rawAuthorId: string;
  count: number;
  voiceSecSum: number;
  firstTs: number;
  lastTs: number;
  startDay: string;
  endDay: string;
}

export function buildMediaRecords(ctx: YearContext): RecordsLibraryItem[] {
  const out: RecordsLibraryItem[] = [];
  const t = ctx.t;
  const msgs = ctx.yearMsgs;

  const voices = msgs.filter(
    (m) =>
      m.mediaType === "voice_message" &&
      typeof m.voiceDurationSec === "number" &&
      Number.isFinite(m.voiceDurationSec) &&
      m.voiceDurationSec >= 0,
  );

  const voiceMonthlyMinutes = new Array<number>(12).fill(0);
  for (const v of voices) {
    const mIdx = Number(v.day.slice(5, 7)) - 1;
    if (mIdx >= 0 && mIdx < 12) {
      voiceMonthlyMinutes[mIdx] =
        (voiceMonthlyMinutes[mIdx] ?? 0) + (v.voiceDurationSec ?? 0) / 60;
    }
  }
  const voiceMonthRows = ctx.monthKeys.map((mk, i) =>
    toMonthRow(
      mk,
      t.monthNames[i] ?? mk,
      Math.round(voiceMonthlyMinutes[i] ?? 0),
    ),
  );

  // 8. Топ голосовых по длительности (при равенстве — раньше по дате).
  if (voices.length === 0) {
    out.push(unavailableItem(8, "topVoices", GROUP_B, t.reasons.noVoice));
  } else {
    const sortedVoices = [...voices].sort(
      (a, b) =>
        (b.voiceDurationSec ?? 0) - (a.voiceDurationSec ?? 0) ||
        a.timestampSec - b.timestampSec,
    );
    const best = sortedVoices[0];
    if (best) {
      const bestDur = best.voiceDurationSec ?? 0;
      const med = medianOrZero(voices.map((v) => v.voiceDurationSec ?? 0));
      const medStr = fmtDurationSec(med);
      const ratioStr =
        med > 0 ? (bestDur / med).toFixed(1).replace(".", ",") : "—";
      out.push(
        makeItem({
          num: 8,
          code: "topVoices",
          group: GROUP_B,
          available: true,
          value: fmtDurationSec(bestDur),
          participantId: ctx.pid(best.authorId),
          context:
            med > 0
              ? `Рекордное голосовое в ${ratioStr} раза длиннее медианы (${medStr})`
              : t.ctx.voiceMedianNote(medStr),
          detail: `${t.labels.voiceDuration} · ${best.day} · ${t.ctx.noQuotesNote}`,
          rows: sortedVoices.slice(0, 20).map((v) => ({
            label: v.day,
            value: fmtDurationSec(v.voiceDurationSec ?? 0),
            participantId: ctx.pid(v.authorId),
          })),
          monthly: voiceMonthRows,
          guess: makeSeededGuess(
            `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
            "topVoices",
            "У кого в этом чате самое длинное голосовое за год?",
            { participantId: ctx.pid(best.authorId) },
            [...new Set(voices.map((v) => v.authorId))].flatMap((id) => {
              if (id === best.authorId) return [];
              const pid = ctx.pid(id);
              return pid !== undefined ? [{ participantId: pid }] : [];
            }),
          ),
        }),
      );
    }
  }

  // 9. Голосовой монолог: подряд ≥3 голосовых одного автора без чужих сообщений (разрыв ≤3 ч).
  const runs: VoiceMonologueRun[] = [];
  let cur: VoiceMonologueRun | null = null;
  const closeRun = () => {
    if (cur && cur.count >= 3) runs.push(cur);
    cur = null;
  };
  for (const m of msgs) {
    const dur = m.voiceDurationSec ?? 0;
    const isVoice =
      m.mediaType === "voice_message" &&
      typeof m.voiceDurationSec === "number" &&
      Number.isFinite(dur);
    if (
      cur &&
      isVoice &&
      m.authorId === cur.rawAuthorId &&
      m.timestampSec - cur.lastTs <= 3 * 3600
    ) {
      cur.count += 1;
      cur.voiceSecSum += dur;
      cur.lastTs = m.timestampSec;
      cur.endDay = m.day;
    } else {
      closeRun();
      if (isVoice) {
        cur = {
          rawAuthorId: m.authorId,
          count: 1,
          voiceSecSum: dur,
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
      unavailableItem(9, "voiceMonologue", GROUP_B, t.reasons.noVoiceRuns),
    );
  } else {
    runs.sort(
      (a, b) =>
        b.voiceSecSum - a.voiceSecSum ||
        b.count - a.count ||
        a.firstTs - b.firstTs,
    );
    const best = runs[0];
    if (best) {
      out.push(
        makeItem({
          num: 9,
          code: "voiceMonologue",
          group: GROUP_B,
          available: true,
          value: fmtDurationSec(best.voiceSecSum),
          participantId: ctx.pid(best.rawAuthorId),
          context: `${authorVolumeContext(ctx, best.rawAuthorId)} · ${t.ctx.windowFormula(3 * 3600)}`,
          detail: `${best.count} ${t.labels.voiceRunCount} · ${best.startDay} → ${best.endDay} · ${t.labels.voiceSpan}: ${fmtDurationSec(best.lastTs - best.firstTs)}`,
          rows: runs.slice(0, 20).map((r) => ({
            label: `${r.startDay} → ${r.endDay} · голосовых ${r.count} · размах ${fmtDurationSec(r.lastTs - r.firstTs)}`,
            value: fmtDurationSec(r.voiceSecSum),
            participantId: ctx.pid(r.rawAuthorId),
          })),
          monthly: voiceMonthRows,
        }),
      );
    }
  }

  // 10. Суммарное время говорения (минуты за год) и средняя длина по авторам, самое короткое голосовое.
  if (voices.length === 0) {
    out.push(unavailableItem(10, "voiceTotals", GROUP_B, t.reasons.noVoice));
  } else {
    let totalSec = 0;
    let shortest = voices[0];
    const lengths: number[] = [];
    const perAuthor = new Map<string, { count: number; totalSec: number }>();
    for (const v of voices) {
      const d = v.voiceDurationSec ?? 0;
      totalSec += d;
      lengths.push(d);
      if (
        !shortest ||
        d < (shortest.voiceDurationSec ?? Infinity) ||
        (d === (shortest.voiceDurationSec ?? 0) &&
          v.timestampSec < shortest.timestampSec)
      ) {
        shortest = v;
      }
      const entry = perAuthor.get(v.authorId) ?? { count: 0, totalSec: 0 };
      entry.count += 1;
      entry.totalSec += d;
      perAuthor.set(v.authorId, entry);
    }
    const totalMin = Math.round(totalSec / 60);
    const avgSec = totalSec / voices.length;
    const topAuthors = [...perAuthor.entries()]
      .map(([rawId, v]) => ({ rawId, ...v }))
      .sort(
        (a, b) => b.totalSec - a.totalSec || a.rawId.localeCompare(b.rawId),
      );
    const shortDur = shortest?.voiceDurationSec ?? 0;
    out.push(
      makeItem({
        num: 10,
        code: "voiceTotals",
        group: GROUP_B,
        available: true,
        value: totalMin,
        context: `${t.labels.voiceTotalMin} · ${t.ctx.shareOfPeriod(fmtPct(voices.length / Math.max(1, msgs.length)))} (голосовых среди сообщений) · ${t.ctx.voiceMedianNote(fmtDurationSec(medianOrZero(lengths)))}`,
        detail: `${t.labels.voiceAvgLabel.split("·")[0]?.trim() ?? "Средняя"} по чату: ${fmtDurationSec(avgSec)}`,
        facts: [
          {
            label: `${t.labels.shortestVoiceLabel} · ${shortest?.day ?? ""}`,
            value: fmtDurationSec(shortDur),
            participantId: shortest ? ctx.pid(shortest.authorId) : undefined,
          },
        ],
        rows: topAuthors.slice(0, 20).map((a) => ({
          label: `${t.labels.voiceAvgLabel}: ${fmtDurationSec(a.totalSec / Math.max(1, a.count))} · ${a.count} шт.`,
          value: Math.round(a.totalSec / 60),
          participantId: ctx.pid(a.rawId),
        })),
        monthly: voiceMonthRows,
      }),
    );
  }

  // 11. Стикер-серия: самая длинная подряд серия стикеров одного автора без текста.
  let bestStickerRun = { count: 0, rawId: "", startDay: "", endDay: "" };
  const stickerRuns: Array<{
    count: number;
    rawId: string;
    startDay: string;
    endDay: string;
  }> = [];
  let sRun: {
    count: number;
    rawId: string;
    startDay: string;
    endDay: string;
  } | null = null;
  const closeSticker = () => {
    if (sRun && sRun.count >= 2) stickerRuns.push(sRun);
    if (sRun && sRun.count > bestStickerRun.count) bestStickerRun = sRun;
    sRun = null;
  };
  for (const m of msgs) {
    const isStickerNoText = m.mediaType === "sticker" && m.text.trim() === "";
    if (sRun && isStickerNoText && m.authorId === sRun.rawId) {
      sRun.count += 1;
      sRun.endDay = m.day;
    } else {
      closeSticker();
      if (isStickerNoText) {
        sRun = {
          count: 1,
          rawId: m.authorId,
          startDay: m.day,
          endDay: m.day,
        };
      }
    }
  }
  closeSticker();
  if (bestStickerRun.count < 2) {
    out.push(
      unavailableItem(11, "stickerSeries", GROUP_B, t.reasons.noStickers),
    );
  } else {
    stickerRuns.sort(
      (a, b) => b.count - a.count || (a.startDay < b.startDay ? -1 : 1),
    );
    out.push(
      makeItem({
        num: 11,
        code: "stickerSeries",
        group: GROUP_B,
        available: true,
        value: bestStickerRun.count,
        participantId: ctx.pid(bestStickerRun.rawId),
        context: authorVolumeContext(ctx, bestStickerRun.rawId),
        detail: `${t.labels.stickerRunLabel} · ${bestStickerRun.startDay} – ${bestStickerRun.endDay}`,
        rows: stickerRuns.slice(0, 20).map((r) => ({
          label: `${r.startDay} – ${r.endDay}`,
          value: r.count,
          participantId: ctx.pid(r.rawId),
        })),
      }),
    );
  }

  // 12. Самый долгий звонок (service phone_call с duration_seconds).
  const calls = (ctx.input.calls ?? [])
    .filter((c) => c.day.startsWith(`${ctx.input.year}-`) && c.durationSec > 0)
    .sort(
      (a, b) =>
        b.durationSec - a.durationSec || a.timestampSec - b.timestampSec,
    );
  if (calls.length === 0) {
    out.push(unavailableItem(12, "longestCall", GROUP_B, t.reasons.noCalls));
  } else {
    const best = calls[0];
    const totalCallSec = calls.reduce((s, c) => s + c.durationSec, 0);
    const callMonthMin = new Array<number>(12).fill(0);
    for (const c of calls) {
      const mIdx = Number(c.day.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        callMonthMin[mIdx] = (callMonthMin[mIdx] ?? 0) + c.durationSec / 60;
      }
    }
    if (best) {
      out.push(
        makeItem({
          num: 12,
          code: "longestCall",
          group: GROUP_B,
          available: true,
          value: fmtDurationSec(best.durationSec),
          participantId: ctx.pid(best.authorId),
          context: `${t.labels.callTotalTime}: ${fmtDurationSec(totalCallSec)} · самый долгий — это ${fmtPct(best.durationSec / Math.max(1, totalCallSec))} всего времени звонков`,
          detail: `${t.labels.callsCountLabel}: ${calls.length} · ${t.ctx.localTimeNote(ctx.input.tz)}`,
          rows: calls.slice(0, 20).map((c) => ({
            label: c.day,
            value: fmtDurationSec(c.durationSec),
            participantId: ctx.pid(c.authorId),
          })),
          monthly: ctx.monthKeys.map((mk, i) =>
            toMonthRow(
              mk,
              t.monthNames[i] ?? mk,
              Math.round(callMonthMin[i] ?? 0),
            ),
          ),
        }),
      );
    }
  }

  // 13. Микс медиа и custom emoji (премиум-эмодзи).
  const catCounts: Record<string, number> = {
    photo: 0,
    video: 0,
    circle: 0,
    voice: 0,
    audio: 0,
    sticker: 0,
    file: 0,
    other: 0,
  };
  let mediaMsgs = 0;
  let customEmoji = 0;
  const mediaMonthCounts = new Array<number>(12).fill(0);
  for (const m of msgs) {
    customEmoji += m.customEmojiCount ?? 0;
    const mt = m.mediaType;
    if (mt === null || mt === undefined) continue;
    mediaMsgs += 1;
    if (mt === "photo") catCounts.photo = (catCounts.photo ?? 0) + 1;
    else if (mt === "video_file" || mt === "video")
      catCounts.video = (catCounts.video ?? 0) + 1;
    else if (mt === "video_message")
      catCounts.circle = (catCounts.circle ?? 0) + 1;
    else if (mt === "voice_message")
      catCounts.voice = (catCounts.voice ?? 0) + 1;
    else if (mt === "audio_file" || mt === "audio")
      catCounts.audio = (catCounts.audio ?? 0) + 1;
    else if (mt === "sticker") catCounts.sticker = (catCounts.sticker ?? 0) + 1;
    else if (mt === "file") catCounts.file = (catCounts.file ?? 0) + 1;
    else catCounts.other = (catCounts.other ?? 0) + 1;
    const mIdx = Number(m.day.slice(5, 7)) - 1;
    if (mIdx >= 0 && mIdx < 12) {
      mediaMonthCounts[mIdx] = (mediaMonthCounts[mIdx] ?? 0) + 1;
    }
  }
  if (mediaMsgs === 0 && customEmoji === 0) {
    out.push(unavailableItem(13, "mediaMix", GROUP_B, t.reasons.noMedia));
  } else {
    const l = t.labels;
    const cats: Array<{ key: string; label: string }> = [
      { key: "photo", label: l.mediaPhoto },
      { key: "video", label: l.mediaVideo },
      { key: "circle", label: l.mediaCircle },
      { key: "voice", label: l.mediaVoice },
      { key: "audio", label: l.mediaAudio },
      { key: "sticker", label: l.mediaSticker },
      { key: "file", label: l.mediaFile },
      { key: "other", label: l.mediaOther },
    ];
    const rows: RowSpec[] = cats.map((c) => {
      const cnt = catCounts[c.key] ?? 0;
      return {
        label: `${c.label} · ${fmtPct(mediaMsgs > 0 ? cnt / mediaMsgs : 0)}`,
        value: cnt,
      };
    });
    rows.push({
      label: l.mediaCustomEmoji,
      value: customEmoji,
    });
    rows.sort((a, b) => Number(b.value) - Number(a.value));
    out.push(
      makeItem({
        num: 13,
        code: "mediaMix",
        group: GROUP_B,
        available: true,
        value: mediaMsgs,
        context: `${t.ctx.shareOfPeriod(fmtPct(mediaMsgs / Math.max(1, msgs.length)))} (медиа-сообщений среди всех)`,
        detail: `${l.mediaCustomEmoji}: ${customEmoji}`,
        rows,
        monthly: ctx.monthKeys.map((mk, i) =>
          toMonthRow(mk, t.monthNames[i] ?? mk, mediaMonthCounts[i] ?? 0),
        ),
      }),
    );
  }

  return out;
}
