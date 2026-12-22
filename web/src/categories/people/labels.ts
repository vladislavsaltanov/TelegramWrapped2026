import type {
  PsychotypeCode,
  SuperpowerCode,
  TiltCode,
} from "@tgwrapped/contracts";

export const TILT_CODES: readonly TiltCode[] = [
  "work",
  "study",
  "friendly",
  "gaming",
  "smalltalk",
];

export const tiltLabels: Record<TiltCode, string> = {
  work: "Рабочий",
  study: "Учебный",
  friendly: "Дружеский",
  gaming: "Игровой",
  smalltalk: "Просто болтовня",
};

export const superpowerLabels: Record<SuperpowerCode, string> = {
  initiator: "Зажигалка",
  fastReply: "Молния",
  longMessages: "Летописец",
  emoji: "Эмодзи-художник",
  night: "Ночной дозор",
  voice: "Голос чата",
  questions: "Почемучка",
  universal: "Универсал",
};

export const psychotypeLabels: Record<PsychotypeCode, string> = {
  instigator: "Заводила",
  companion: "Собеседник",
  owl: "Сова",
  archivist: "Архивариус",
  memeologist: "Мемолог",
  silenceKeeper: "Хранитель тишины",
};

export const CONDITIONAL_TYPE_SUFFIX = " · условный тип";

export const TILT_CONFIDENCE_NOTE = "на глаз алгоритма";

export const safeRecordLabels: Record<string, string> = {
  crownWord: "Нулевой пациент",
  nightOwl: "Ночной дозор",
  reviver: "Воскреситель",
  replyFromPast: "Ответ из прошлого",
  fingerprint: "Отпечаток",
};

export const peopleTexts = {
  crownCaption: "в этой истории чата",
  crownQuestion: (word: string) => `Кто первым сказал «${word}»?`,
  crownReveal: (name: string, word: string, day: string, repeats: number) =>
    `«${word}» первым(ой) сказал(а) ${name} ${day}. Потом это слово повторили ${repeats} раз(а). В этой истории чата.`,
  nightQuestion: "Кто был здесь в 3 ночи?",
  nightReveal: (name: string, nights: number, messages: number) =>
    `${name} — ${nights} ночей и ${messages} сообщений с полуночи до пяти утра.`,
  reviverQuestion: "Кто возвращал чат к жизни после суток тишины?",
  reviverReveal: (name: string, count: number) =>
    `${name}: ${count} возвращений к жизни после суток тишины — и ответ в течение часа.`,
  replyFromPastQuestion: (days: number) =>
    `Кто ответил на сообщение спустя ${days} дней?`,
  replyFromPastReveal: (
    replyName: string,
    originalName: string,
    days: number,
  ) =>
    `Спустя ${days} дней ${replyName} ответил(а) на сообщение ${originalName}. Без текста — только факт.`,
  replyFromPastUnknownAuthor: "кого-то из прошлого",
  fingerprintQuestion: (
    emoji: string,
    length: number,
    punctuationPct: number,
    peakHour: string,
  ) =>
    `Угадай по отпечатку: ${emoji}; длина ${length}; пунктуация ${punctuationPct}%; пик в ${peakHour}.`,
  fingerprintReveal: (
    name: string,
    emoji: string,
    length: number,
    punctuationPct: number,
    peakHour: string,
  ) =>
    `Это ${name}: ${emoji}, средняя длина ${length} символов, пунктуация в ${punctuationPct}% сообщений, пик в ${peakHour}.`,
  noEmoji: "без эмодзи",
  universalRole: "Универсал",
  companionRole: "Собеседник",
} as const;
