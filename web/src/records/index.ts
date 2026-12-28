import type { RecordsLibrary, RecordsLibraryItem } from "@tgwrapped/contracts";

export type { RecordsBuildInput } from "./common.ts";

import { fnv1a32, mulberry32 } from "../shared/seed.ts";
import { texts } from "../ui/texts.ts";
import {
  createYearContext,
  fmtPct,
  makeItem,
  type RecordsBuildInput,
  toMonthRow,
} from "./common.ts";
import { buildConversationRecords } from "./conversationRecords.ts";
import { buildDmReactionsMilestonesRecords } from "./dmReactionsMilestones.ts";
import { buildMediaRecords } from "./mediaRecords.ts";
import { buildNetworkRecords } from "./networkRecords.ts";
import { buildTextStyleRecords } from "./textStyleRecords.ts";
import { buildTimeActivityRecords } from "./timeActivity.ts";

export const FEATURED_RECORDS_COUNT = 20;

export function buildRecordsLibrary(input: RecordsBuildInput): RecordsLibrary {
  const ctx = createYearContext(input);
  const t = texts.recordsLibrary;
  const first43: RecordsLibraryItem[] = [
    ...buildTimeActivityRecords(ctx),
    ...buildMediaRecords(ctx),
    ...buildTextStyleRecords(ctx),
    ...buildConversationRecords(ctx),
    ...buildNetworkRecords(ctx),
    ...buildDmReactionsMilestonesRecords(ctx),
  ].sort((a, b) => a.num - b.num);

  // 44. Угадайка перед reveal — карточки с guess реально снабжены угадайкой; пауза в UI.
  const withGuess = first43.filter((i) => i.available && i.guess !== undefined);
  const item44 = makeItem({
    num: 44,
    code: "guessBeforeReveal",
    group: "G",
    available: withGuess.length > 0,
    value: withGuess.length > 0 ? withGuess.length : "—",
    context: t.ui.navPausedNote,
    detail: t.ui.revealedBadge,
    reason: withGuess.length === 0 ? t.reasons.noMessages : undefined,
    rows: withGuess.slice(0, 20).map((i) => ({
      label: i.title,
      value: i.num,
    })),
  });

  // 45. Полные Receipts: топ-20 и помесячно под рекордами.
  const availSoFar = [...first43, item44].filter((i) => i.available);
  const withRows = availSoFar.filter((i) => (i.rows?.length ?? 0) > 0);
  const withMonthly = availSoFar.filter((i) => (i.monthly?.length ?? 0) > 0);
  const monthlyTotals = ctx.monthKeys.map((mk, i) =>
    toMonthRow(mk, t.monthNames[i] ?? mk, ctx.monthTotals[i] ?? 0),
  );
  const item45 = makeItem({
    num: 45,
    code: "receiptsLibrary",
    group: "G",
    available: withRows.length > 0 || withMonthly.length > 0,
    value: withRows.length > 0 ? withRows.length : "—",
    context: t.ctx.receiptNote,
    detail: `${t.ui.monthlyTitle}: ${withMonthly.length} · ${t.ui.topTitle(20)}: ${withRows.length}`,
    reason:
      withRows.length === 0 && withMonthly.length === 0
        ? t.reasons.noMessages
        : undefined,
    rows: withRows.slice(0, 20).map((i) => ({
      label: i.title,
      value: i.rows?.length ?? 0,
    })),
    monthly: monthlyTotals,
  });

  // 46. Контекст каждого большого числа — реальная доля покрытия среди доступных рекордов.
  const availBefore46 = [...first43, item44, item45].filter((i) => i.available);
  const withContext = availBefore46.filter(
    (i) => i.context !== undefined && i.context.trim() !== "",
  );
  const item46 = makeItem({
    num: 46,
    code: "bigNumberContext",
    group: "G",
    available: availBefore46.length > 0,
    value:
      availBefore46.length > 0
        ? fmtPct(withContext.length / availBefore46.length)
        : "—",
    context:
      availBefore46.length > 0 ? t.labels.contextCoverageDetail : undefined,
    detail: `${t.labels.contextCoverageLabel}: ${withContext.length} из ${availBefore46.length}`,
    reason: availBefore46.length === 0 ? t.reasons.noMessages : undefined,
    rows: withContext.slice(0, 20).map((i) => ({
      label: i.title,
      value: i.context ?? "",
    })),
  });

  const items = [...first43, item44, item45, item46].sort(
    (a, b) => a.num - b.num,
  );
  const totalAvailable = items.filter((i) => i.available).length;

  // Deterministic per-chat+year seeded 20 chosen ONLY from available items.
  const seedKey = `${input.chatId ?? "chat"}|${input.year}|records-20`;
  const rng = mulberry32(fnv1a32(seedKey));
  const pool = items.filter((i) => i.available).map((i) => i.num);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = pool[i] as number;
    const b = pool[j] as number;
    pool[i] = b;
    pool[j] = a;
  }
  const featuredNums = pool
    .slice(0, FEATURED_RECORDS_COUNT)
    .sort((a, b) => a - b);

  return { totalAvailable, featuredNums, items };
}
