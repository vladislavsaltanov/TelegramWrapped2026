import type { ChatKind } from "@tgwrapped/contracts";

const chatKindLabels: Record<ChatKind, string> = {
  group: "Группа",
  dm: "Переписка вдвоём",
  solo: "Заметки себе",
  channel: "Канал",
};

const chatTypeLabels: Record<string, string> = {
  personal_chat: "личный чат",
  saved_messages: "избранное",
  private_group: "частная группа",
  public_group: "публичная группа",
  private_supergroup: "частная супергруппа",
  public_supergroup: "публичная супергруппа",
  private_channel: "частный канал",
  public_channel: "публичный канал",
  bot_chat: "бот",
};

export function chatKindLabel(kind: ChatKind): string {
  return chatKindLabels[kind];
}

export function chatTypeLabel(type: string | null): string {
  if (type === null || type.length === 0) return "";
  return chatTypeLabels[type] ?? type;
}

export const verifyTexts = {
  kicker: "Проверка",
  title: "Проверьте данные перед сборкой",
  chatNameFallback: "Чат",
  period: {
    label: "Период",
    completeHint: "Календарный год целиком: с 1 января по 31 декабря.",
    incompleteHint: "Год неполный: считаем с 1 января по последнее сообщение.",
  },
  timezone: {
    label: "Часовой пояс",
    hint: "По нему считаются дни и часы. По умолчанию — пояс браузера.",
  },
  me: {
    label: "Кто из вас вы",
    placeholder: "Выберите участника",
    hint: "Ваши сообщения отличаются от сообщений собеседников.",
    requiredHint: "Для экспорта одного чата нужно выбрать, кто из вас вы.",
    participantFallback: "Участник",
  },
  chapters: {
    title: "Главы года",
    hint: "Название главы можно изменить. Пустые и повторяющиеся названия не подойдут.",
    label: "Глава",
    romans: ["I", "II", "III"],
  },
  findings: {
    title: "Шумные находки",
    hint: "Отметьте, что скрыть: скрытое не попадёт в колоду.",
    typoOfYear: "Скрыть опечатку года",
    fingerprint: "Скрыть загадку «Угадай по отпечатку»",
  },
  privacy: {
    title: "Приватность",
    hideNames: "Скрыть имена",
    hideQuotes: "Скрыть цитаты",
    hideDates: "Скрыть точные даты",
    datesHint: "Если скрыть точные даты, останется только месяц.",
  },
  confirm: "Подтвердить и продолжить",
  validation: {
    timezone: "Выберите корректный часовой пояс (IANA).",
    meRequired: "Выберите, кто из вас вы.",
    meUnknown: "Выберите участника из списка.",
    chapterEmpty: "Название главы не может быть пустым.",
    chapterDuplicate: "Названия глав не должны повторяться.",
  },
} as const;

export function chapterLabel(index: number): string {
  const roman = verifyTexts.chapters.romans[index];
  return `${verifyTexts.chapters.label} ${roman ?? index + 1}`;
}
