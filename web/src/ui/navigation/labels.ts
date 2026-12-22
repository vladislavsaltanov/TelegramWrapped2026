export const navigationTexts = {
  region: "Колода итогов года",
  carouselRole: "карусель",
  slideRole: "слайд",
  slideOf: (position: number, total: number, title?: string | null): string =>
    `Слайд ${position} из ${total}${title ? `: ${title}` : ""}`,
  previous: "Предыдущий слайд",
  next: "Следующий слайд",
  pause: "Пауза",
  resume: "Продолжить",
  toc: "Оглавление",
  explore: "Свободный просмотр",
  exit: "Выйти из колоды",
  paused: "Пауза",
  playing: "Автопоказ",
  finished: "Колода завершена",
  riddlePaused: "Загадка: слайды и музыка на паузе",
  riddleRevealIn: (sec: number): string => `Ответ откроется через ${sec} с`,
  progress: "Прогресс сегмента",
  progressValue: (elapsedSec: number, totalSec: number): string =>
    `${elapsedSec} с из ${totalSec} с`,
  keyboardHint:
    "Стрелки — слайды, пробел — пауза, Home и End — начало и конец, Escape — свободный просмотр или выход.",
} as const;
