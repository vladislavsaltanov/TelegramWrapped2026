import type { MirrorCard, MirrorHighlight } from "@tgwrapped/contracts";
import { fnv1a32, mulberry32 } from "../shared/seed.ts";
import {
  axisLabel,
  axisNote,
  formatNumber,
  formatPercent,
} from "../ui/deck/format.ts";
import { texts } from "../ui/texts.ts";

export const MIRROR_HIGHLIGHT_COUNT = 7;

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
        detail: texts.highlights.superpowerDetail,
      };
    case "style":
      return {
        code: kind,
        label: texts.highlights.styleLabel,
        value: card.type.label,
        detail: texts.highlights.styleLocalDetail,
      };
    case "emojiVibe": {
      const top = fp.topEmoji[0];
      if (!top) return null;
      return {
        code: kind,
        label: texts.highlights.emojiVibeLabel,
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
        label: texts.highlights.strongestAxisLabel,
        value: axisLabel(best.code),
        detail: axisNote(best.code),
      };
    }
    case "nightRhythm":
      return {
        code: kind,
        label: texts.highlights.nightRhythmLabel,
        value: `${formatPercent(fp.nightShare)} сообщений ночью`,
        detail: texts.highlights.nightRhythmDetail,
      };
    case "replySpeed": {
      const v = durationLabel(fp.medianReplySec);
      if (v === null) return null;
      return {
        code: kind,
        label: texts.highlights.replySpeedLabel,
        value: v,
        detail: texts.highlights.replySpeedDetail,
      };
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
        label: texts.highlights.mannerLabel,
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
        label: texts.highlights.initiativeLabel,
        value: `${formatPercent(fp.initiatedShare)} начатых разговоров`,
        detail: texts.highlights.initiativeDetail,
      };
    case "topic": {
      // Honest local topic proxy from favorite words (so the slot exists locally
      // and can be upgraded by System 1 topicLabel when NLP consent is given).
      const words = card.favoriteWords ?? [];
      if (words.length === 0) return null;
      return {
        code: kind,
        label: texts.highlights.topicLabel,
        value: words
          .slice(0, 2)
          .map((w) => w.w)
          .join(", "),
        detail: texts.highlights.topicLocalDetail,
      };
    }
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
        detail: texts.highlights.wordsDetail,
      };
    }
    case "focus": {
      const axis = card.axes.find((a) => a.code === "focus");
      if (!axis) return null;
      return {
        code: kind,
        label: texts.highlights.focusLabel,
        value: formatPercent(axis.value),
        detail: texts.highlights.focusLocalDetail,
      };
    }
    case "fastestReply": {
      if (!card.fastestReplyToId) return null;
      const name = ctx.resolveName(card.fastestReplyToId);
      if (!name) return null;
      return {
        code: kind,
        label: texts.highlights.fastestReplyLabel,
        value: name,
        detail: texts.highlights.fastestReplyDetail,
      };
    }
    case "twin": {
      if (!card.twinId) return null;
      const name = ctx.resolveName(card.twinId);
      if (!name) return null;
      return {
        code: kind,
        label: texts.slides.twin,
        value: name,
        detail: texts.highlights.twinDetail,
      };
    }
    case "became": {
      if (!card.became) return null;
      const before = Math.round(card.became.before.medianLength ?? 0);
      const after = Math.round(card.became.after.medianLength ?? 0);
      return {
        code: kind,
        label: texts.slides.became,
        value: `${before} → ${after} ${texts.slides.charsShort}`,
        detail: texts.highlights.becameDetail,
      };
    }
    default:
      return null;
  }
}

/** Seeded ordering of the 14 highlight kinds for a given seed string. */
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
 * Builds up to 7 MirrorHighlight items in the per-person seeded pool order
 * (`${baseSeedKey}|${card.participantId}`), keeping only kinds with a non-empty
 * local value for this participant (never invents empty/fake highlights).
 */
export function buildLocalMirrorHighlights(
  card: MirrorCard,
  baseSeedKey: string,
  ctx: MirrorHighlightContext,
): MirrorHighlight[] {
  const personSeed = `${baseSeedKey}|${card.participantId}`;
  const order = selectMirrorHighlightKinds(personSeed);
  const out: MirrorHighlight[] = [];
  for (const kind of order) {
    const candidate = localValueForKind(kind, card, ctx);
    if (!candidate) continue;
    const clean = cleanHighlight(candidate);
    if (clean) out.push(clean);
    if (out.length >= MIRROR_HIGHLIGHT_COUNT) break;
  }
  return out;
}
