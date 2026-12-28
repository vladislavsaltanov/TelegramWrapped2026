import type { MirrorCard, MirrorHighlight } from "@tgwrapped/contracts";
import { fnv1a32, mulberry32 } from "../shared/seed.ts";
import { axisLabel, formatNumber, formatPercent } from "../ui/deck/format.ts";
import { texts } from "../ui/texts.ts";

export const MIRROR_HIGHLIGHT_POOL: readonly string[] = [
  "superpower",
  "style",
  "emojiVibe",
  "strongestAxis",
  "nightRhythm",
  "replySpeed",
  "manner",
  "initiative",
  "topic",
  "words",
  "focus",
  "fastestReply",
  "twin",
  "became",
] as const;

export interface MirrorHighlightContext {
  resolveName: (participantId: string | null | undefined) => string | null;
}

function durationLabel(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} ${texts.slides.secShort}`;
  const min = Math.floor(total / 60);
  return `${min} ${texts.slides.minShort} ${total % 60} ${texts.slides.secShort}`;
}

function truncateText(value: string, max: number): string {
  return value.length <= max
    ? value
    : `${value.slice(0, Math.max(1, max - 1))}…`;
}

function cleanHighlight(h: MirrorHighlight): MirrorHighlight | null {
  const label = truncateText(h.label.trim(), 100);
  const value = truncateText(h.value.trim(), 200);
  const detail =
    h.detail !== undefined && h.detail.trim() !== ""
      ? truncateText(h.detail.trim(), 200)
      : undefined;
  if (!label || !value) return null;
  return {
    code: h.code,
    label,
    value,
    ...(detail !== undefined ? { detail } : {}),
  };
}

function localValueForKind(
  kind: string,
  card: MirrorCard,
  ctx: MirrorHighlightContext,
): MirrorHighlight | null {
  const fp = card.fingerprint;
  switch (kind) {
    case "superpower":
      if (!card.superpower) return null;
      return {
        code: kind,
        label: texts.slides.superpower,
        value: card.superpower.label,
      };
    case "style":
      return { code: kind, label: "Стиль общения", value: card.type.label };
    case "emojiVibe": {
      const top = fp.topEmoji[0];
      if (!top) return null;
      return {
        code: kind,
        label: "Эмодзи-вайб",
        value: `${top.e} — ${formatNumber(top.c)} раз`,
        detail:
          fp.emojiPer100 >= 20
            ? `Эмодзи частые: ${formatNumber(fp.emojiPer100)} на 100 сообщений`
            : `Эмодзи редкие: ${formatNumber(fp.emojiPer100)} на 100 сообщений`,
      };
    }
    case "strongestAxis": {
      if (card.axes.length === 0) return null;
      let best = card.axes[0];
      for (const a of card.axes) if (best && a.value > best.value) best = a;
      if (!best) return null;
      return {
        code: kind,
        label: "Сильнейшая сторона",
        value: axisLabel(best.code),
        detail: formatPercent(best.value),
      };
    }
    case "nightRhythm":
      return {
        code: kind,
        label: "Ночной ритм",
        value: `${formatPercent(fp.nightShare)} сообщений ночью`,
      };
    case "replySpeed": {
      const v = durationLabel(fp.medianReplySec);
      if (v === null) return null;
      return { code: kind, label: "Скорость ответа", value: v };
    }
    case "manner": {
      const traits: Array<[number, string]> = [
        [fp.capsShare, "капс"],
        [fp.questionShare, "вопросы"],
        [fp.parenthesesShare, "скобочки"],
      ];
      traits.sort((a, b) => b[0] - a[0]);
      const topTrait = traits[0];
      return {
        code: kind,
        label: "Манера письма",
        value: `${formatNumber(fp.medianLength)} ${texts.slides.charsShort} в среднем`,
        ...(topTrait
          ? {
              detail: `Заметнее всего: ${topTrait[1]} (${formatPercent(topTrait[0])})`,
            }
          : {}),
      };
    }
    case "initiative":
      return {
        code: kind,
        label: "Инициатива",
        value: `${formatPercent(fp.initiatedShare)} начатых разговоров`,
      };
    case "topic":
      // Filled by server System 1 topic bank; local fallback is unavailable so
      // seeded selection simply moves to the next local kind (no fake topic).
      return null;
    case "words": {
      const words = card.favoriteWords ?? [];
      if (words.length === 0) return null;
      return {
        code: kind,
        label: texts.slides.favoriteWords,
        value: words
          .slice(0, 3)
          .map((w) => w.w)
          .join(", "),
      };
    }
    case "focus": {
      const axis = card.axes.find((a) => a.code === "focus");
      if (!axis) return null;
      return {
        code: kind,
        label: "Сфокусированность",
        value: formatPercent(axis.value),
      };
    }
    case "fastestReply": {
      if (!card.fastestReplyToId) return null;
      const name = ctx.resolveName(card.fastestReplyToId);
      if (!name) return null;
      return { code: kind, label: "Быстрее всего отвечает", value: name };
    }
    case "twin": {
      if (!card.twinId) return null;
      const name = ctx.resolveName(card.twinId);
      if (!name) return null;
      return { code: kind, label: texts.slides.twin, value: name };
    }
    case "became": {
      if (!card.became) return null;
      const before = Math.round(card.became.before.medianLength ?? 0);
      const after = Math.round(card.became.after.medianLength ?? 0);
      return {
        code: kind,
        label: texts.slides.became,
        value: `${before} → ${after} ${texts.slides.charsShort}`,
      };
    }
    default:
      return null;
  }
}

/** Seeded ordering of the 14 highlight kinds (same kinds for everyone in a chat). */
export function selectMirrorHighlightKinds(seedKey: string): string[] {
  const rng = mulberry32(fnv1a32(`${seedKey}|mirror-highlight-kinds`));
  const list = [...MIRROR_HIGHLIGHT_POOL];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = list[i] ?? "";
    const b = list[j] ?? "";
    list[i] = b;
    list[j] = a;
  }
  return list;
}

/**
 * Builds up to 5 MirrorHighlight items in the chat-seeded pool order, keeping
 * only kinds with a non-empty value for this participant (never empty cards).
 */
export function buildLocalMirrorHighlights(
  card: MirrorCard,
  seedKey: string,
  ctx: MirrorHighlightContext,
): MirrorHighlight[] {
  const order = selectMirrorHighlightKinds(seedKey);
  const out: MirrorHighlight[] = [];
  for (const kind of order) {
    const candidate = localValueForKind(kind, card, ctx);
    if (!candidate) continue;
    const clean = cleanHighlight(candidate);
    if (clean) out.push(clean);
    if (out.length >= 5) break;
  }
  return out;
}
