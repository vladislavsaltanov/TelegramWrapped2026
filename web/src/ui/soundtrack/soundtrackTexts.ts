export type TrackPickerError = "failed" | "rate_limited";
export type PrefetchStatus = "idle" | "loading" | "ready";

export const soundtrackTexts = {
  picker: {
    title: "Любимые треки",
    hint: "До 10 треков станут саундтреком обзора. Остальные сегменты заполнит фоновая музыка.",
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
    add: "Выбрать",
    added: "Выбран",
    remove: "Убрать",
    removeLabel: (track: string): string => `Убрать трек: ${track}`,
    defaultOnly: "Треки не выбраны — играет фоновая музыка.",
    fallbackNote: "Остальные сегменты заполнит фоновая музыка.",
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
