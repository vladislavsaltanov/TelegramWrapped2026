export type TrackPickerError = "failed" | "rate_limited";
export type PrefetchStatus = "idle" | "loading" | "ready";

const VERSION_LABELS: ReadonlyArray<[RegExp, string]> = [
  [/instrumental/, "инструментал"],
  [/\blive\b|концерт/, "лайв"],
  [/remix/, "ремикс"],
  [/acoustic/, "акустика"],
  [/karaoke/, "караоке"],
  [/radio\s*edit|\bedit\b/, "радиоверсия"],
  [/extended/, "расширенная версия"],
  [/sped\s*up/, "ускоренная"],
  [/slowed/, "замедленная"],
  [/remaster/, "ремастер"],
  [/demo/, "демо"],
  [/cover/, "кавер"],
  [/\bmix\b/, "микс"],
];

/** Human-readable Russian label for a Deezer title_version ("Live", ...). */
export function trackVersionLabel(version: string | undefined | null): string {
  const raw = (version ?? "").trim();
  if (raw === "") return "";
  const lower = raw.toLowerCase();
  for (const [pattern, label] of VERSION_LABELS) {
    if (pattern.test(lower)) return label;
  }
  return raw.slice(0, 40);
}

export const soundtrackTexts = {
  picker: {
    title: "Любимые треки",
    hint: "Выберите от 5 до 10 треков — они в случайном порядке зазвучат на всех слайдах. Если треков меньше десяти, некоторые повторятся.",
    searchLabel: "Поиск треков",
    searchPlaceholder: "Название или исполнитель",
    searching: "Ищем…",
    empty: "Ничего не нашлось.",
    error: "Не удалось загрузить треки. Попробуйте ещё раз.",
    rateLimited: "Слишком много запросов. Попробуйте чуть позже.",
    resultsLabel: "Результаты поиска",
    selectedLabel: "Выбранные треки",
    selectedCount: (count: number, max: number): string =>
      `Выбрано ${count} из ${max}`,
    limitReached: (max: number): string =>
      `Можно выбрать не больше ${max} треков.`,
    minNotReached: (min: number, count: number): string =>
      `Выберите минимум ${min} треков (сейчас ${count}) или уберите выбранные, чтобы оставить фоновую музыку.`,
    add: "Выбрать",
    added: "Выбран",
    remove: "Убрать",
    removeLabel: (track: string): string => `Убрать трек: ${track}`,
    defaultOnly: "Треки не выбраны — играет фоновая музыка.",
    fallbackNote:
      "Треки повторятся в случайном порядке и зазвучат на всех слайдах.",
    preparing: "Готовим треки…",
    ready: "Готово",
    trackLine: (artist: string, title: string): string =>
      `${artist} — ${title}`,
  },
  chip: {
    region: "Сейчас играет",
    defaultTrack: "Фоновая музыка",
    trackLine: (artist: string, title: string): string =>
      `${artist} — ${title}`,
    progress: "Прогресс трека",
    pause: "Пауза",
    resume: "Продолжить",
    next: "Следующий трек",
    mute: "Выключить звук",
    unmute: "Включить звук",
    unavailable: "Музыка недоступна",
  },
} as const;
