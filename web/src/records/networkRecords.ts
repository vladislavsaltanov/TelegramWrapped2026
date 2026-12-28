import type { RecordsLibraryItem } from "@tgwrapped/contracts";
import { WordCache } from "../text/cache.ts";
import { forEachWord } from "../text/index.ts";
import {
  authorVolumeContext,
  fmtDec1,
  fmtNum,
  fmtPct,
  makeItem,
  makeSeededGuess,
  medianOrZero,
  type RowSpec,
  toMonthRow,
  unavailableItem,
  type YearContext,
} from "./common.ts";

const GROUP_E = "E" as const;
const memeCache = new WordCache();
const MAX_MEME_ENTRIES = 150_000;
const MAX_MEME_AUTHORS = 64;

interface MemeEntry {
  label: string;
  msgCount: number;
  firstTs: number;
  firstAuthor: string;
  byAuthor: Map<string, number>;
}

/** Collects per-message unique bigram and hashtag keys plus bigram text map. */
function extractMemeKeysPerMessage(m: { text: string; hashtags?: string[] }): {
  keys: Set<string>;
  labels: Map<string, string>;
} {
  const keys = new Set<string>();
  const labels = new Map<string, string>();
  const words: Array<{
    norm: string;
    stop: boolean;
    numeric: boolean;
    len: number;
  }> = [];
  forEachWord(m.text, (raw) => {
    const info = memeCache.get(raw);
    words.push({
      norm: info.norm,
      stop: info.stop,
      numeric: info.numeric,
      len: info.length,
    });
  });
  for (let i = 1; i < words.length; i += 1) {
    const prev = words[i - 1];
    const cur = words[i];
    if (!prev || !cur) continue;
    if (prev.stop || cur.stop || prev.numeric || cur.numeric) continue;
    if (prev.len < 3 || cur.len < 3) continue;
    const text = `${prev.norm} ${cur.norm}`;
    if (text.length > 90) continue;
    const key = `b:${text}`;
    keys.add(key);
    labels.set(key, text);
  }
  for (const h of m.hashtags ?? []) {
    const clean = h.trim().toLowerCase();
    if (!clean) continue;
    const key = `h:${clean}`;
    keys.add(key);
    labels.set(key, `#${clean}`);
  }
  return { keys, labels };
}

function domainOfUrl(u: string): string | null {
  try {
    const withProto = /^https?:\/\//iu.test(u) ? u : `https://${u}`;
    const host = new URL(withProto).hostname.toLowerCase();
    if (!host?.includes(".")) return null;
    return host.replace(/^www\./u, "").slice(0, 80);
  } catch {
    return null;
  }
}

export function buildNetworkRecords(ctx: YearContext): RecordsLibraryItem[] {
  const out: RecordsLibraryItem[] = [];
  const t = ctx.t;
  const msgs = ctx.yearMsgs;

  // Peer reply graph edges A -> B (excluding self-replies for graph metrics).
  const outEdges = new Map<string, Map<string, number>>();
  let totalPeerReplies = 0;
  for (const m of msgs) {
    if (m.replyToId === null) continue;
    const parent = ctx.allById.get(m.replyToId);
    if (!parent || parent.timestampSec > m.timestampSec) continue;
    if (parent.authorId === m.authorId) continue;
    const from = m.authorId;
    const to = parent.authorId;
    const row = outEdges.get(from) ?? new Map<string, number>();
    row.set(to, (row.get(to) ?? 0) + 1);
    outEdges.set(from, row);
    totalPeerReplies += 1;
  }

  const receivedFromOthers = new Map<string, number>();
  for (const row of outEdges.values()) {
    for (const [to, w] of row) {
      receivedFromOthers.set(to, (receivedFromOthers.get(to) ?? 0) + w);
    }
  }

  // 30. Сеть ответов («кто кому отвечает» — исходящие/входящие связи).
  {
    const directed: Array<{ from: string; to: string; w: number }> = [];
    for (const [from, row] of outEdges) {
      for (const [to, w] of row) directed.push({ from, to, w });
    }
    if (directed.length === 0) {
      out.push(
        unavailableItem(30, "replyNetwork", GROUP_E, t.reasons.noReplies),
      );
    } else {
      const edgeSet = new Set(directed.map((e) => `${e.from}\u0000${e.to}`));
      let mutual = 0;
      for (const e of directed) {
        if (e.from < e.to && edgeSet.has(`${e.to}\u0000${e.from}`)) mutual += 1;
      }
      directed.sort((a, b) => b.w - a.w || a.from.localeCompare(b.from));
      const rows: RowSpec[] = [];
      for (const e of directed) {
        if (rows.length >= 20) break;
        const pFrom = ctx.pid(e.from);
        const pTo = ctx.pid(e.to);
        if (!pFrom || !pTo) continue;
        rows.push({
          label: "",
          value: e.w,
          participantId: pFrom,
          targetParticipantId: pTo,
        });
      }
      out.push(
        makeItem({
          num: 30,
          code: "replyNetwork",
          group: GROUP_E,
          available: true,
          value: directed.length,
          context: `${t.labels.networkEdges} (без самоответов) · ${t.labels.mutualPairs}: ${mutual} · всего ответов по связям: ${totalPeerReplies}`,
          detail: t.ctx.replyWindowNote,
          facts: [
            { label: t.labels.mutualPairs, value: mutual },
            { label: t.labels.repliesBetweenLabel, value: totalPeerReplies },
          ],
          rows,
        }),
      );
    }
  }

  // 31. Топ собеседников по числу сообщений (списком).
  {
    const topRaw = ctx.authorRawIds[0];
    if (!topRaw || msgs.length === 0) {
      out.push(
        unavailableItem(31, "topInterlocutors", GROUP_E, t.reasons.noMessages),
      );
    } else {
      const topCount = ctx.byAuthor.get(topRaw)?.length ?? 0;
      out.push(
        makeItem({
          num: 31,
          code: "topInterlocutors",
          group: GROUP_E,
          available: true,
          value: topCount,
          participantId: ctx.pid(topRaw),
          context: authorVolumeContext(ctx, topRaw),
          detail: `${t.labels.interlocutorShare}: ${fmtPct(topCount / msgs.length)}`,
          rows: ctx.authorRawIds.slice(0, 20).map((rawId) => {
            const c = ctx.byAuthor.get(rawId)?.length ?? 0;
            return {
              label: `${t.labels.interlocutorShare}: ${fmtPct(c / msgs.length)}`,
              value: c,
              participantId: ctx.pid(rawId),
            };
          }),
          guess: makeSeededGuess(
            `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
            "topInterlocutors",
            "Кто написал больше всех сообщений в этом чате за год?",
            { participantId: ctx.pid(topRaw) },
            ctx.authorRawIds.slice(1).flatMap((id) => {
              const pid = ctx.pid(id);
              return pid !== undefined ? [{ participantId: pid }] : [];
            }),
          ),
        }),
      );
    }
  }

  // 32. Магнит: наибольшее число полученных ответов на свои сообщения.
  {
    const ranked = [...receivedFromOthers.entries()]
      .map(([rawId, received]) => {
        const own = ctx.byAuthor.get(rawId)?.length ?? 0;
        return {
          rawId,
          received,
          per100: own > 0 ? (received / own) * 100 : 0,
        };
      })
      .filter((x) => x.received > 0)
      .sort((a, b) => b.received - a.received || (a.rawId < b.rawId ? -1 : 1));
    if (ranked.length === 0) {
      out.push(unavailableItem(32, "magnet", GROUP_E, t.reasons.noMagnet));
    } else {
      const top = ranked[0];
      if (top) {
        out.push(
          makeItem({
            num: 32,
            code: "magnet",
            group: GROUP_E,
            available: true,
            value: top.received,
            participantId: ctx.pid(top.rawId),
            context: `Получено ${fmtNum(top.received)} ответов от других — это ${fmtPct(top.received / Math.max(1, totalPeerReplies))} всех межличностных ответов чата`,
            detail: `${t.labels.magnetPer100}: ${fmtDec1(top.per100)}`,
            rows: ranked.slice(0, 20).map((r) => ({
              label: `${t.labels.magnetPer100}: ${fmtDec1(r.per100)}`,
              value: r.received,
              participantId: ctx.pid(r.rawId),
            })),
            guess: makeSeededGuess(
              `${ctx.input.chatId ?? "chat"}|${ctx.input.year}`,
              "magnet",
              "Кто получил больше всех ответов на свои сообщения от других людей?",
              { participantId: ctx.pid(top.rawId) },
              ranked.slice(1).flatMap((r) => {
                const pid = ctx.pid(r.rawId);
                return pid !== undefined ? [{ participantId: pid }] : [];
              }),
            ),
          }),
        );
      }
    }
  }

  // 33. Тихий собеседник (мягкая метрика: большой объём при минимальной доле ответов).
  {
    const strictPool = ctx.authorRawIds.filter(
      (id) => (ctx.byAuthor.get(id)?.length ?? 0) >= ctx.minAuthorMsgs,
    );
    if (strictPool.length === 0) {
      out.push(
        unavailableItem(33, "quietInterlocutor", GROUP_E, t.reasons.fewAuthors),
      );
    } else {
      const poolMedianMsg = medianOrZero(
        strictPool.map((id) => ctx.byAuthor.get(id)?.length ?? 0),
      );
      let candidates = strictPool.filter(
        (id) => (ctx.byAuthor.get(id)?.length ?? 0) >= poolMedianMsg,
      );
      if (candidates.length === 0) candidates = strictPool;
      const scored = candidates
        .map((rawId) => {
          const own = ctx.byAuthor.get(rawId)?.length ?? 0;
          const received = receivedFromOthers.get(rawId) ?? 0;
          return {
            rawId,
            own,
            received,
            per100: own > 0 ? (received / own) * 100 : 0,
          };
        })
        .sort((a, b) => a.per100 - b.per100 || (a.rawId < b.rawId ? -1 : 1));
      const top = scored[0];
      if (top) {
        out.push(
          makeItem({
            num: 33,
            code: "quietInterlocutor",
            group: GROUP_E,
            available: true,
            value: fmtDec1(top.per100),
            participantId: ctx.pid(top.rawId),
            context: `${t.labels.magnetPer100} · ${t.labels.quietNote} · ${t.ctx.minAuthorsThreshold(ctx.minAuthorMsgs)} и объём выше медианы`,
            detail: "Мягкая формулировка: числа без оценки человека.",
            rows: scored.slice(0, 20).map((s) => ({
              label: `${t.labels.magnetPer100} · сообщений ${s.own}, ответов ${s.received}`,
              value: fmtDec1(s.per100),
              participantId: ctx.pid(s.rawId),
            })),
          }),
        );
      }
    }
  }

  // 34. Медиатор / соединитель: уникальные партнёры по ответам в обе стороны + мосты.
  {
    const partners = new Map<
      string,
      { inSet: Set<string>; outSet: Set<string> }
    >();
    const ensure = (id: string) => {
      let p = partners.get(id);
      if (!p) {
        p = { inSet: new Set(), outSet: new Set() };
        partners.set(id, p);
      }
      return p;
    };
    const peerPairs = new Set<string>();
    for (const [from, row] of outEdges) {
      for (const [to] of row) {
        ensure(from).outSet.add(to);
        ensure(to).inSet.add(from);
        peerPairs.add(`${from < to ? `${from}|${to}` : `${to}|${from}`}`);
      }
    }
    const scored = ctx.authorRawIds
      .map((rawId) => {
        const p = partners.get(rawId) ?? {
          inSet: new Set(),
          outSet: new Set(),
        };
        const union = new Set([...p.inSet, ...p.outSet]);
        union.delete(rawId);
        // Bridge count among up to first 60 partners: pairs of his partners who never replied directly.
        const nb = [...union].slice(0, 60);
        let nonLinkedPairs = 0;
        for (let i = 0; i < nb.length; i += 1) {
          for (let j = i + 1; j < nb.length; j += 1) {
            const a = nb[i] ?? "";
            const b = nb[j] ?? "";
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            if (!peerPairs.has(key)) nonLinkedPairs += 1;
          }
        }
        return {
          rawId,
          total: union.size,
          inC: p.inSet.size,
          outC: p.outSet.size,
          bridges: nonLinkedPairs,
        };
      })
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total || b.bridges - a.bridges);
    if (scored.length === 0) {
      out.push(unavailableItem(34, "mediator", GROUP_E, t.reasons.noReplies));
    } else {
      const top = scored[0];
      if (top) {
        out.push(
          makeItem({
            num: 34,
            code: "mediator",
            group: GROUP_E,
            available: true,
            value: top.total,
            participantId: ctx.pid(top.rawId),
            context: `${t.labels.partnersUnique} · ${t.ctx.chatMedianNote(fmtDec1(medianOrZero(scored.map((s) => s.total))))}`,
            detail:
              "Мосты: пары его партнёров без прямых ответов друг другу (по первым 60 партнёрам).",
            rows: scored.slice(0, 20).map((s) => ({
              label: `${t.labels.partnersInOut}: ${s.inC}/${s.outC} · пар без прямой связи ${s.bridges}`,
              value: s.total,
              participantId: ctx.pid(s.rawId),
            })),
          }),
        );
      }
    }
  }

  // Precompute per-message meme sets once for items 35 and 36.
  const memeMap = new Map<string, MemeEntry>();
  const urlMsgCounts = new Map<string, { display: string; count: number }>();
  const tagMsgCounts = new Map<string, number>();
  for (const m of msgs) {
    const { keys, labels } = extractMemeKeysPerMessage(m);
    for (const key of keys) {
      let entry = memeMap.get(key);
      if (!entry) {
        if (memeMap.size >= MAX_MEME_ENTRIES) continue;
        entry = {
          label: labels.get(key) ?? key,
          msgCount: 0,
          firstTs: m.timestampSec,
          firstAuthor: m.authorId,
          byAuthor: new Map<string, number>(),
        };
      }
      entry.msgCount += 1;
      if (m.timestampSec < entry.firstTs) {
        entry.firstTs = m.timestampSec;
        entry.firstAuthor = m.authorId;
      }
      const prevCnt = entry.byAuthor.get(m.authorId);
      if (prevCnt !== undefined) {
        entry.byAuthor.set(m.authorId, prevCnt + 1);
      } else if (entry.byAuthor.size < MAX_MEME_AUTHORS) {
        entry.byAuthor.set(m.authorId, 1);
      }
      if (!memeMap.has(key)) memeMap.set(key, entry);
    }
    const urlsInMsg = new Set<string>();
    for (const u of m.urls ?? []) {
      const clean = u.trim().replace(/\/+$/u, "");
      if (!clean || clean.length > 200) continue;
      urlsInMsg.add(clean);
    }
    for (const u of urlsInMsg) {
      const e = urlMsgCounts.get(u) ?? { display: u.slice(0, 100), count: 0 };
      e.count += 1;
      urlMsgCounts.set(u, e);
    }
    for (const h of new Set(m.hashtags ?? [])) {
      tagMsgCounts.set(h, (tagMsgCounts.get(h) ?? 0) + 1);
    }
  }

  // 35. Первооткрыватель мема и Носитель мема (порог ≥10 сообщений).
  {
    const qualified = [...memeMap.values()].filter((e) => e.msgCount >= 10);
    if (qualified.length === 0) {
      out.push(
        unavailableItem(35, "memeOriginator", GROUP_E, t.reasons.noMemes),
      );
    } else {
      const launched = new Map<string, number>();
      const carried = new Map<string, number>();
      for (const e of qualified) {
        launched.set(e.firstAuthor, (launched.get(e.firstAuthor) ?? 0) + 1);
        for (const [authorId, cnt] of e.byAuthor) {
          carried.set(authorId, (carried.get(authorId) ?? 0) + cnt);
        }
      }
      const originRank = [...launched.entries()].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
      );
      const carrierRank = [...carried.entries()].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
      );
      const origin = originRank[0];
      const carrier = carrierRank[0];
      if (origin && carrier) {
        out.push(
          makeItem({
            num: 35,
            code: "memeOriginator",
            group: GROUP_E,
            available: true,
            value: origin[1],
            participantId: ctx.pid(origin[0]),
            context: `${t.labels.memeOriginLabel} · мемов с порогом ≥10 прошло: ${qualified.length}`,
            detail: t.labels.firstAuthorNote,
            facts: [
              {
                label: t.labels.originatorTitle,
                value: origin[1],
                participantId: ctx.pid(origin[0]),
              },
              {
                label: `${t.labels.carrierTitle} (${t.labels.memeCarrierLabel.toLowerCase()})`,
                value: carrier[1],
                participantId: ctx.pid(carrier[0]),
              },
            ],
            rows: qualified
              .sort((a, b) => b.msgCount - a.msgCount || a.firstTs - b.firstTs)
              .slice(0, 20)
              .map((e) => ({
                label: e.label,
                value: e.msgCount,
              })),
          }),
        );
      }
    }
  }

  // 36. Внутренние шутки (частые биграммы, повторяющиеся ссылки/хештеги).
  {
    const frequentBigrams = [...memeMap.entries()]
      .filter(([k, e]) => k.startsWith("b:") && e.msgCount >= 5)
      .map(([, e]) => ({ label: e.label, count: e.msgCount }))
      .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : 1));
    const repeatedUrls = [...urlMsgCounts.values()]
      .filter((e) => e.count >= 2)
      .sort((a, b) => b.count - a.count || (a.display < b.display ? -1 : 1));
    const repeatedTags = [...tagMsgCounts.entries()]
      .filter(([, c]) => c >= 3)
      .map(([h, c]) => ({ tag: h, count: c }))
      .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1));
    if (
      frequentBigrams.length === 0 &&
      repeatedUrls.length === 0 &&
      repeatedTags.length === 0
    ) {
      out.push(unavailableItem(36, "insideJokes", GROUP_E, t.reasons.noJokes));
    } else {
      const facts: RowSpec[] = [];
      if (repeatedUrls[0]) {
        facts.push({
          label: t.labels.topRepeatedUrl,
          value: `${repeatedUrls[0].display} (${repeatedUrls[0].count})`,
        });
      }
      if (repeatedTags[0]) {
        facts.push({
          label: t.labels.topHashtag,
          value: `#${repeatedTags[0].tag} (${repeatedTags[0].count})`,
        });
      }
      out.push(
        makeItem({
          num: 36,
          code: "insideJokes",
          group: GROUP_E,
          available: true,
          value: frequentBigrams.length,
          context: `${t.labels.bigramLabel} · биграмм с порогом ≥5 сообщений: ${frequentBigrams.length} · повторяющихся ссылок (≥2): ${repeatedUrls.length}`,
          detail: t.labels.bigramLabel,
          facts,
          rows: frequentBigrams.slice(0, 20).map((b) => ({
            label: b.label,
            value: b.count,
          })),
        }),
      );
    }
  }

  // 37. Хранитель ссылок: максимум ссылок и число уникальных доменов по entities.
  {
    const perAuthor = new Map<
      string,
      { links: number; domains: Set<string> }
    >();
    const allDomains = new Set<string>();
    let totalLinks = 0;
    for (const m of msgs) {
      const urls = m.urls ?? [];
      if (urls.length === 0) continue;
      const e = perAuthor.get(m.authorId) ?? {
        links: 0,
        domains: new Set<string>(),
      };
      e.links += urls.length;
      totalLinks += urls.length;
      for (const u of urls) {
        const dom = domainOfUrl(u);
        if (dom) {
          e.domains.add(dom);
          allDomains.add(dom);
        }
      }
      perAuthor.set(m.authorId, e);
    }
    const linkRank = [...perAuthor.entries()]
      .map(([rawId, e]) => ({ rawId, links: e.links, domains: e.domains.size }))
      .filter((x) => x.links > 0)
      .sort((a, b) => b.links - a.links || (a.rawId < b.rawId ? -1 : 1));
    if (totalLinks === 0 || linkRank.length === 0) {
      out.push(unavailableItem(37, "linkKeeper", GROUP_E, t.reasons.noLinks));
    } else {
      const domainChamp = [...linkRank].sort(
        (a, b) => b.domains - a.domains || b.links - a.links,
      )[0];
      const top = linkRank[0];
      if (top && domainChamp) {
        out.push(
          makeItem({
            num: 37,
            code: "linkKeeper",
            group: GROUP_E,
            available: true,
            value: top.links,
            participantId: ctx.pid(top.rawId),
            context: `${t.labels.uniqueDomains} у всего чата: ${allDomains.size} · ${t.labels.uniqueDomains}`,
            detail: t.labels.linksTotal,
            facts: [
              {
                label: t.labels.uniqueDomains,
                value: domainChamp.domains,
                participantId: ctx.pid(domainChamp.rawId),
              },
            ],
            rows: linkRank.slice(0, 20).map((r) => ({
              label: `${t.labels.uniqueDomains}: ${r.domains}`,
              value: r.links,
              participantId: ctx.pid(r.rawId),
            })),
          }),
        );
      }
    }
  }

  // 38. Фазы чата по месяцам (темы/частые слова + активность месяца как этапы истории).
  {
    const activeMonths = ctx.activeMonthIndices;
    if (activeMonths.length === 0) {
      out.push(unavailableItem(38, "chatPhases", GROUP_E, t.reasons.noPhases));
    } else {
      const wordsByMonth = new Map<number, Map<string, number>>();
      for (const m of msgs) {
        const mi = Number(m.day.slice(5, 7)) - 1;
        if (mi < 0 || mi >= 12) continue;
        const map = wordsByMonth.get(mi) ?? new Map<string, number>();
        const seenInMsg = new Set<string>();
        forEachWord(m.text, (raw) => {
          const info = memeCache.get(raw);
          if (info.stop || info.numeric || info.length < 4) return;
          seenInMsg.add(info.norm);
        });
        for (const w of seenInMsg) {
          map.set(w, (map.get(w) ?? 0) + 1);
        }
        wordsByMonth.set(mi, map);
      }
      const rows: RowSpec[] = activeMonths.map((mi) => {
        const map = wordsByMonth.get(mi) ?? new Map<string, number>();
        const topWords = [...map.entries()]
          .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
          .slice(0, 3)
          .map(([w]) => w);
        const name = t.monthNames[mi] ?? "";
        const mk = ctx.monthKeys[mi] ?? "";
        const wordsStr = topWords.length > 0 ? topWords.join(", ") : "—";
        return {
          label: `${name} (${mk}) · ${t.labels.topicsLabel}: ${wordsStr}`.slice(
            0,
            118,
          ),
          value: ctx.monthTotals[mi] ?? 0,
        };
      });
      out.push(
        makeItem({
          num: 38,
          code: "chatPhases",
          group: GROUP_E,
          available: true,
          value: activeMonths.length,
          context: `${t.labels.phasesLabel} · ${t.ctx.monthsCountNote(activeMonths.length)} · самый крупный месяц — ${t.monthNames[ctx.peakMonthIdx] ?? ""}`,
          detail: `${t.labels.phaseMonth}: ${t.labels.topicsLabel} (частые слова месяца без стоп-слов)`,
          rows,
          monthly: ctx.monthKeys.map((mk, i) =>
            toMonthRow(mk, t.monthNames[i] ?? mk, ctx.monthTotals[i] ?? 0),
          ),
        }),
      );
    }
  }

  return out;
}
