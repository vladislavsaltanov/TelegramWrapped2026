export interface ExportStep {
  id: string;
  title: string;
  body: string;
}

export const EXPORT_STEPS: readonly ExportStep[] = [
  {
    id: "open-export",
    title: "Откройте чат в Telegram Desktop",
    body: "Нажмите три точки в шапке чата и выберите «Экспорт истории чата».",
  },
  {
    id: "choose-json",
    title: "Выберите формат JSON",
    body: "Оставьте формат JSON и нужные типы данных, затем нажмите «Экспорт». Telegram сохранит файл result.json.",
  },
  {
    id: "upload-file",
    title: "Загрузите result.json",
    body: "Нажмите «Сделать свой» и выберите result.json. Файл обрабатывается на устройстве и никуда не отправляется.",
  },
];

export const SAVED_MESSAGES_HINT =
  "Файл result.json можно переслать себе в «Избранное» и загрузить с телефона: откройте сайт в браузере телефона и выберите файл из «Избранного».";
