export const linkTexts = {
  brand: "Telegram Wrapped 2026",
  loading: "Открываем ссылку…",
  invalid: "Ссылка недействительна или истекла.",
  network:
    "Не удалось открыть ссылку. Проверьте соединение и попробуйте ещё раз.",
  previous: "Предыдущий слайд",
  next: "Следующий слайд",
  navLabel: "Навигация по слайдам",
  counter: (position: number, total: number): string =>
    `Слайд ${position} из ${total}`,
  canvasLabel: "Слайд итогов года",
  empty: "В ссылке нет слайдов.",
} as const;
