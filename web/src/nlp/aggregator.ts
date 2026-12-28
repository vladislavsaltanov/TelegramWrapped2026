import type {
  Deck,
  EmotionsData,
  MirrorHighlight,
  TiltCode,
  TiltSummary,
} from "@tgwrapped/contracts";
import { texts } from "../ui/texts.ts";

export interface NlpScoredItem {
  i: number;
  participantId: string;
  scores: Record<string, number>;
  /** Local emoji tag for emoji-context windows (not from server). */
  emoji?: string;
}

export interface NlpPersonAggregate {
  emotions?: EmotionsData;
  styleLabel?: string;
  styleDetail?: string;
  topicLabel?: string;
  mannerLabel?: string;
  mannerDetail?: string;
  focusPercent?: number;
  focusDetail?: string;
  emojiVibe?: MirrorHighlight;
}

export interface NlpAggregate {
  sampleSize: number;
  tilt: TiltSummary;
  mood: EmotionsData;
  persons: Record<string, NlpPersonAggregate>;
}

const EMOTION_RU: Record<string, string> = {
  admiration: "Восхищение",
  amusement: "Юмор и смех",
  anger: "Злость",
  annoyance: "Раздражение",
  approval: "Одобрение",
  caring: "Забота",
  confusion: "Растерянность",
  curiosity: "Любопытство",
  desire: "Желание",
  disappointment: "Разочарование",
  disapproval: "Неодобрение",
  disgust: "Отвращение",
  embarrassment: "Неловкость",
  excitement: "Восторг",
  fear: "Тревога",
  gratitude: "Благодарность",
  grief: "Скорбь",
  joy: "Радость",
  love: "Любовь",
  nervousness: "Нервозность",
  optimism: "Оптимизм",
  pride: "Гордость",
  realization: "Осознание",
  relief: "Облегчение",
  remorse: "Сожаление",
  sadness: "Грусть",
  surprise: "Удивление",
  neutral: "Спокойный тон",
};

export const TILT_CODES: readonly TiltCode[] = [
  "work",
  "study",
  "friendly",
  "gaming",
  "smalltalk",
];

const TILT_RU: Record<TiltCode, string> = {
  work: "Работа и дела",
  study: "Учёба",
  friendly: "Дружеское общение",
  gaming: "Игры",
  smalltalk: "Повседневная болтовня",
};

const MANNER_CODES: readonly string[] = Object.keys(texts.nlpMannerLabels);

const STYLE_RU: Record<string, string> = {
  warm_supporter: "Тёплая поддержка",
  witty_joker: "Шутки и ирония",
  dry_planner: "Планы и организация",
  deep_philosopher: "Размышления и смыслы",
  anxious_venter: "Эмоциональная разгрузка",
  energetic_driver: "Заводила и движ",
  storyteller: "Рассказчик историй",
  laconic_replier: "Лаконичные ответы",
};

const TOPIC_RU: Record<string, string> = {
  travel: "Поездки и дорога",
  food: "Еда и рестораны",
  work_career: "Работа и карьера",
  games: "Игры",
  movies_series: "Фильмы и сериалы",
  music: "Музыка",
  relationships: "Отношения и чувства",
  tech: "Техника и технологии",
  health_sport: "Спорт и здоровье",
  money_shopping: "Покупки и деньги",
};

const TOPIC_CODES: readonly string[] = Object.keys(TOPIC_RU);

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Gratitude is common politeness («спасибо»); weight it down in mood/vibe means (#61). */
export const GRATITUDE_WEIGHT = 0.5;
const EMOTION_WEIGHTS: Readonly<Record<string, number>> = {
  gratitude: GRATITUDE_WEIGHT,
};

function meanScores(
  items: readonly NlpScoredItem[],
  prefix: string,
  keys: readonly string[],
  weights?: Readonly<Record<string, number>>,
): Record<string, number> {
  const sums: Record<string, number> = {};
  for (const key of keys) sums[key] = 0;
  const n = items.length;
  if (n === 0) return sums;
  for (const item of items) {
    for (const key of keys) {
      const raw = item.scores[`${prefix}${key}`];
      if (typeof raw === "number" && Number.isFinite(raw)) {
        sums[key] = (sums[key] ?? 0) + Math.max(0, Math.min(1, raw));
      }
    }
  }
  for (const key of keys) {
    sums[key] = round(((sums[key] ?? 0) / n) * (weights?.[key] ?? 1), 4);
  }
  return sums;
}

function topKeys(
  means: Record<string, number>,
  count: number,
  excludeNeutral = false,
): Array<{ key: string; value: number }> {
  const entries = Object.entries(means)
    .filter(([key]) => !excludeNeutral || key !== "neutral")
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : 1));
  return entries.slice(0, count);
}

function buildMood(
  items: readonly NlpScoredItem[],
  topN: number,
): EmotionsData | undefined {
  const allKeys = Object.keys(EMOTION_RU);
  if (items.length === 0) return undefined;
  const means = meanScores(items, "emo:", allKeys, EMOTION_WEIGHTS);
  let top = topKeys(means, topN, true).filter((entry) => entry.value >= 0.05);
  if (top.length === 0) top = topKeys(means, 1, false);
  return {
    sampleSize: items.length,
    note: texts.highlights.moodNote(items.length),
    labels: top.map((entry) => ({
      label: (EMOTION_RU[entry.key] ?? entry.key).slice(0, 64),
      value: Math.max(0, Math.min(1, round(entry.value, 3))),
    })),
  };
}

export function aggregateNlpResults(
  items: readonly NlpScoredItem[],
): NlpAggregate {
  const conversational = items.filter((item) => item.emoji === undefined);
  const chatWindows = conversational.length > 0 ? conversational : items;

  const tiltMeans = meanScores(chatWindows, "tilt:", TILT_CODES) as Record<
    TiltCode,
    number
  >;
  let bestCode: TiltCode = "smalltalk";
  for (const code of TILT_CODES) {
    if ((tiltMeans[code] ?? 0) > (tiltMeans[bestCode] ?? 0)) bestCode = code;
  }
  const shares: Partial<Record<TiltCode, number>> = {};
  for (const code of TILT_CODES) shares[code] = tiltMeans[code] ?? 0;

  const topicMeans = meanScores(chatWindows, "topic:", Object.keys(TOPIC_RU));
  const topTopics = topKeys(topicMeans, 2).map((t) => TOPIC_RU[t.key] ?? t.key);

  const tilt: TiltSummary = {
    code: bestCode,
    label: TILT_RU[bestCode],
    share: Math.max(0, Math.min(1, tiltMeans[bestCode] ?? 0)),
    shares,
    signs: topTopics.length > 0 ? [`Темы: ${topTopics.join(", ")}`] : [],
    confidenceNote: `Оценка System 1 на сервере по выборке из ${chatWindows.length} окон (с согласия пользователя)`,
  };
  const mood = buildMood(chatWindows, 5) ?? {
    sampleSize: chatWindows.length,
    note: `по выборке из ${chatWindows.length}`,
    labels: [{ label: "Спокойный тон", value: 0.5 }],
  };

  const personIds = new Set<string>();
  for (const item of items) personIds.add(item.participantId);
  const persons: Record<string, NlpPersonAggregate> = {};

  for (const pid of personIds) {
    const allOfPerson = items.filter((item) => item.participantId === pid);
    const convOfPerson = allOfPerson.filter((item) => item.emoji === undefined);
    const windowItems = convOfPerson.length > 0 ? convOfPerson : allOfPerson;
    const personAgg: NlpPersonAggregate = {};

    const emo = buildMood(windowItems, 3);
    if (emo) personAgg.emotions = emo;

    const styleMeans = meanScores(windowItems, "style:", Object.keys(STYLE_RU));
    const topStyle = topKeys(styleMeans, 1)[0];
    const styleLabel = topStyle ? STYLE_RU[topStyle.key] : undefined;
    if (topStyle && styleLabel) {
      personAgg.styleLabel = styleLabel;
      personAgg.styleDetail = texts.highlights.styleNlpDetail;
    }

    const personTopicMeans = meanScores(
      windowItems,
      "topic:",
      Object.keys(TOPIC_RU),
    );
    const topTopic = topKeys(personTopicMeans, 1)[0];
    const topicLabel = topTopic ? TOPIC_RU[topTopic.key] : undefined;
    if (topTopic && topicLabel) {
      personAgg.topicLabel = topicLabel;
    }

    // Manner of writing (form of speech) from MiniLM manner:* kNN head.
    const mannerMeans = meanScores(windowItems, "manner:", MANNER_CODES);
    const hasMannerScores = windowItems.some((it) =>
      MANNER_CODES.some((c) => typeof it.scores[`manner:${c}`] === "number"),
    );
    const topManner = topKeys(mannerMeans, 1)[0];
    const mannerLabelMap: Readonly<Record<string, string>> =
      texts.nlpMannerLabels;
    const mannerLabel = topManner ? mannerLabelMap[topManner.key] : undefined;
    if (hasMannerScores && topManner && mannerLabel) {
      personAgg.mannerLabel = mannerLabel;
      personAgg.mannerDetail = texts.highlights.mannerNlpDetail(
        windowItems.length,
      );
    }

    // Semantic topic focus: share of conversational windows where the person's
    // modal topic (top-1 MiniLM topic) is the window's top-1 topic.
    const topicWindowItems = windowItems.filter((it) =>
      TOPIC_CODES.some((c) => typeof it.scores[`topic:${c}`] === "number"),
    );
    if (topicWindowItems.length > 0) {
      const perWindowTop: string[] = [];
      for (const it of topicWindowItems) {
        let bestKey = TOPIC_CODES[0] ?? "";
        let bestVal = Number.NEGATIVE_INFINITY;
        for (const code of TOPIC_CODES) {
          const v = it.scores[`topic:${code}`];
          const val = typeof v === "number" && Number.isFinite(v) ? v : 0;
          if (val > bestVal || (val === bestVal && code < bestKey)) {
            bestVal = val;
            bestKey = code;
          }
        }
        perWindowTop.push(bestKey);
      }
      const freq = new Map<string, number>();
      for (const key of perWindowTop) freq.set(key, (freq.get(key) ?? 0) + 1);
      let modalCount = 0;
      for (const count of freq.values())
        modalCount = Math.max(modalCount, count);
      personAgg.focusPercent = Math.max(
        0,
        Math.min(1, modalCount / topicWindowItems.length),
      );
      personAgg.focusDetail = texts.highlights.focusNlpDetail;
    }

    // Emoji vibe from this person's own emoji-context windows.
    const byEmoji = new Map<string, NlpScoredItem[]>();
    for (const item of allOfPerson) {
      if (!item.emoji) continue;
      const bucket = byEmoji.get(item.emoji) ?? [];
      bucket.push(item);
      byEmoji.set(item.emoji, bucket);
    }
    let bestEmoji: { emoji: string; list: NlpScoredItem[] } | null = null;
    for (const [emoji, list] of byEmoji) {
      if (!bestEmoji || list.length > bestEmoji.list.length) {
        bestEmoji = { emoji, list };
      }
    }
    if (bestEmoji && bestEmoji.list.length > 0) {
      const means = meanScores(
        bestEmoji.list,
        "emo:",
        Object.keys(EMOTION_RU),
        EMOTION_WEIGHTS,
      );
      const topEmo = topKeys(means, 1, true)[0] ?? topKeys(means, 1, false)[0];
      if (topEmo) {
        const emotionLabel = EMOTION_RU[topEmo.key] ?? topEmo.key;
        personAgg.emojiVibe = {
          code: "emojiVibe",
          label: "Эмодзи-вайб",
          value: `${bestEmoji.emoji} — ${emotionLabel}`.slice(0, 200),
          detail: texts.highlights.emojiVibeNlpDetail.slice(0, 200),
        };
      }
    }

    persons[pid] = personAgg;
  }

  return {
    sampleSize: items.length,
    tilt,
    mood,
    persons,
  };
}

/** Pure immutable merge of NLP aggregates into a Deck (keeps seeded highlight slots). */
export function applyNlpToDeck(deck: Deck, agg: NlpAggregate): Deck {
  const segments = deck.segments.map((segment) => ({
    ...segment,
    slides: segment.slides.map((slide) => {
      if (slide.kind === "words") {
        return {
          ...slide,
          data: {
            ...slide.data,
            tilt: agg.tilt,
            mood: agg.mood,
          },
        };
      }
      if (slide.kind === "mirror") {
        const cards = slide.data.cards.map((card) => {
          const person = agg.persons[card.participantId];
          if (!person) return card;
          const highlights = card.highlights
            ? card.highlights.map((h) => {
                if (h.code === "style" && person.styleLabel) {
                  return {
                    ...h,
                    value: person.styleLabel.slice(0, 200),
                    detail: (
                      person.styleDetail ?? texts.highlights.styleNlpDetail
                    ).slice(0, 200),
                  };
                }
                if (h.code === "topic" && person.topicLabel) {
                  return {
                    ...h,
                    value: person.topicLabel.slice(0, 200),
                    detail: texts.highlights.topicNlpDetail.slice(0, 200),
                  };
                }
                if (h.code === "manner" && person.mannerLabel) {
                  return {
                    ...h,
                    value: person.mannerLabel.slice(0, 200),
                    detail: (
                      person.mannerDetail ?? texts.highlights.mannerLabel
                    ).slice(0, 200),
                  };
                }
                if (h.code === "focus" && person.focusPercent !== undefined) {
                  return {
                    ...h,
                    value: `${Math.round(person.focusPercent * 100)}%`,
                    detail: (
                      person.focusDetail ?? texts.highlights.focusLabel
                    ).slice(0, 200),
                  };
                }
                if (h.code === "emojiVibe" && person.emojiVibe) {
                  return person.emojiVibe;
                }
                return h;
              })
            : undefined;
          return {
            ...card,
            ...(person.emotions ? { emotions: person.emotions } : {}),
            ...(highlights !== undefined ? { highlights } : {}),
          };
        });
        return {
          ...slide,
          data: {
            ...slide.data,
            cards,
            ...(agg.mood ? { emotions: agg.mood } : {}),
          },
        };
      }
      return slide;
    }),
  }));
  return { ...deck, segments };
}
