export type Rng = () => number;

export interface TextEntity {
  type: string;
  text: string;
  [key: string]: unknown;
}

export type TgText = string | TextEntity[];

export interface TgMessage {
  id: number;
  type: "message" | "service";
  date: string;
  date_unixtime: string;
  from?: string;
  from_id?: string;
  text: TgText;
  text_entities: TextEntity[];
  [key: string]: unknown;
}

export interface TgChat {
  name: string;
  type: string;
  id: number;
  messages: TgMessage[];
  [key: string]: unknown;
}

export interface TgFullExport {
  personal_information: {
    user_id: number;
    first_name: string;
    last_name: string;
    phone: string;
  };
  chats: { list: TgChat[] };
  left_chats: { list: TgChat[] };
}

export interface SplitFile {
  name: string;
  chat: TgChat;
}

export interface FixtureSet {
  group: TgChat;
  dm: TgChat;
  solo: TgChat;
  channel: TgChat;
  topics: TgChat;
  spike: TgChat;
  night: TgChat;
  twoYears: TgChat;
  textArray: TgChat;
  full: TgFullExport;
  split: SplitFile[];
}

interface Participant {
  id: string;
  name: string;
}

const ANNA: Participant = { id: "user1001", name: "Аня" };
const BORIS: Participant = { id: "user1002", name: "Борис" };
const VERA: Participant = { id: "user1003", name: "Вера" };
const GOSHA: Participant = { id: "user1004", name: "Гоша" };
const GROUP_PEOPLE: readonly Participant[] = [ANNA, BORIS, VERA, GOSHA];
const CHANNEL_AUTHOR: Participant = {
  id: "channel2001",
  name: "Синтетический канал",
};

const COMMON_WORDS = [
  "привет",
  "как дела",
  "норм",
  "понял",
  "согласен",
  "сегодня",
  "завтра",
  "вечером",
  "кофе",
  "иду",
  "давай",
  "смешно",
  "ага",
  "точно",
  "хорошо",
  "обсудим",
] as const;
const WORK_WORDS = [
  "созвон",
  "задача",
  "дедлайн",
  "отчет",
  "проект",
  "документ",
  "клиент",
  "план",
  "встреча",
  "правка",
] as const;
const GAME_WORDS = [
  "катка",
  "рейд",
  "босс",
  "сервер",
  "патч",
  "билд",
  "тиммейт",
  "лобби",
  "стрим",
  "клан",
] as const;
const STUDY_WORDS = [
  "пара",
  "лаба",
  "зачет",
  "препод",
  "сессия",
  "конспект",
  "лекция",
  "семинар",
  "курсовая",
  "экзамен",
] as const;
const NIGHT_WORDS = [
  "не сплю",
  "поздно",
  "ночь",
  "завтра рано",
  "еще чуть-чуть",
  "тихо",
  "звезды",
  "сон",
] as const;
const SPIKE_WORDS = [
  "срочно",
  "смотрите",
  "что происходит",
  "обсуждаем",
  "пишите",
  "это важно",
  "сейчас",
  "все тут",
] as const;
const EMOJI = ["🔥", "😂", "👍", "🙂", "🎉", "😅", "❤️", "🤔"] as const;

const YEAR = 2026;

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) {
    throw new Error("Cannot pick from an empty list");
  }
  return item;
}

function exportDate(ms: number): { date: string; date_unixtime: string } {
  const iso = new Date(ms).toISOString();
  return {
    date: iso.slice(0, 19),
    date_unixtime: String(Math.floor(ms / 1000)),
  };
}

function utcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  return Date.UTC(year, month - 1, day, hour, minute, 0);
}

function dateParts(dayOfYear: number): { month: number; dayOfMonth: number } {
  const date = new Date(utcMs(YEAR, 1, 1, 0, 0) + (dayOfYear - 1) * 86_400_000);
  return { month: date.getUTCMonth() + 1, dayOfMonth: date.getUTCDate() };
}

function makeText(
  rng: Rng,
  plain: string,
  arrayMode: boolean,
): { text: TgText; text_entities: TextEntity[] } {
  if (!arrayMode) {
    return { text: plain, text_entities: [{ type: "plain", text: plain }] };
  }
  const roll = rng();
  let entities: TextEntity[];
  if (roll < 0.25) {
    entities = [{ type: "plain", text: plain }];
  } else if (roll < 0.55) {
    const cut = Math.max(1, Math.floor(plain.length / 2));
    const head = plain.slice(0, cut);
    const tail = plain.slice(cut);
    entities = [{ type: "bold", text: head }];
    if (tail.length > 0) {
      entities.push({ type: "plain", text: tail });
    }
  } else if (roll < 0.8) {
    entities = [{ type: "italic", text: plain }];
  } else {
    const link = "https://example.com/";
    entities = [
      { type: "plain", text: `${plain} ` },
      { type: "link", text: link },
    ];
  }
  return { text: entities, text_entities: entities };
}

function sentence(
  rng: Rng,
  pool: readonly string[],
  extraPool?: readonly string[],
): string {
  const words: string[] = [];
  const poolSize = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < poolSize; i += 1) {
    words.push(pick(rng, pool));
  }
  if (extraPool) {
    words.push(pick(rng, extraPool));
  }
  if (rng() < 0.2) {
    words.push(pick(rng, EMOJI));
  }
  return words.join(" ");
}

interface MessageInput {
  id: number;
  ms: number;
  author?: Participant;
  text: string;
  arrayMode?: boolean;
  replyTo?: number;
  extras?: Record<string, unknown>;
}

function syntheticExtras(id: number, ms: number): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  if (id % 13 === 0) {
    extras.media_type = "voice_message";
    extras.duration_seconds = String(5 + ((id * 7) % 55));
  }
  if (id % 11 === 0) {
    extras.reactions = [
      {
        type: "emoji",
        count: 1 + (id % 4),
        emoji: EMOJI[id % EMOJI.length] ?? "🔥",
        recent: [],
      },
    ];
  }
  if (id % 7 === 0) {
    const edited = exportDate(ms + 120_000);
    extras.edited = edited.date;
    extras.edited_unixtime = edited.date_unixtime;
  }
  return extras;
}

function makeMessage(input: MessageInput): TgMessage {
  const { date, date_unixtime } = exportDate(input.ms);
  const formatted = makeText(
    createRng(input.id * 7919),
    input.text,
    input.arrayMode === true,
  );
  const message: TgMessage = {
    id: input.id,
    type: "message",
    date,
    date_unixtime,
    text: formatted.text,
    text_entities: formatted.text_entities,
    ...syntheticExtras(input.id, input.ms),
  };
  if (input.author) {
    message.from = input.author.name;
    message.from_id = input.author.id;
  }
  if (input.replyTo !== undefined) {
    message.reply_to_message_id = input.replyTo;
  }
  if (input.extras) {
    Object.assign(message, input.extras);
  }
  return message;
}

function makeService(
  id: number,
  ms: number,
  actor: Participant,
  action: string,
): TgMessage {
  const { date, date_unixtime } = exportDate(ms);
  return {
    id,
    type: "service",
    date,
    date_unixtime,
    actor: actor.name,
    actor_id: actor.id,
    action,
    text: "",
    text_entities: [],
  };
}

function buildGroup(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  let nextId = 1;
  messages.push(
    makeService(nextId, utcMs(YEAR, 1, 1, 9, 0), ANNA, "create_group"),
  );
  nextId += 1;
  let previousId: number | undefined;
  for (let day = 1; day <= 365; day += 1) {
    const roll = rng();
    const count = roll < 0.35 ? 1 : roll < 0.8 ? 2 : 3;
    for (let k = 0; k < count; k += 1) {
      const ms = utcMs(YEAR, 1, 1, 0, 0) + (day - 1) * 86_400_000;
      const hour =
        rng() < 0.05 ? Math.floor(rng() * 3) : 9 + Math.floor(rng() * 14);
      const minute = Math.floor(rng() * 60);
      const ts = ms + hour * 3_600_000 + minute * 60_000;
      const author = pick(rng, GROUP_PEOPLE);
      const isMedia = nextId === 40;
      const extras: Record<string, unknown> = {};
      if (nextId % 17 === 0) {
        extras.future_field = { nested: [nextId, "unknown"] };
      }
      if (nextId % 23 === 0) {
        extras.reactions = [
          {
            type: "emoji",
            count: 1 + (nextId % 3),
            emoji: pick(rng, EMOJI),
            recent: [],
          },
        ];
      }
      if (isMedia) {
        extras.photo = "photos/photo_1.jpg";
        extras.media_type = "photo";
      }
      const text = isMedia
        ? ""
        : sentence(rng, COMMON_WORDS, rng() < 0.5 ? WORK_WORDS : undefined);
      const input: MessageInput = {
        id: nextId,
        ms: ts,
        author,
        text,
        extras,
      };
      if (rng() < 0.25 && previousId !== undefined) {
        input.replyTo = previousId;
      }
      const message = makeMessage(input);
      messages.push(message);
      previousId = nextId;
      nextId += 1;
    }
  }
  return {
    name: "Синтетическая группа",
    type: "private_supergroup",
    id: 1000000001,
    messages,
  };
}

function buildDm(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  let nextId = 1;
  let previousId: number | undefined;
  const people = [ANNA, BORIS] as const;
  for (let i = 0; i < 300; i += 1) {
    const dayOffset = Math.floor((i * 364) / 299);
    const base = utcMs(YEAR, 1, 1, 0, 0) + dayOffset * 86_400_000;
    const hour =
      rng() < 0.15 ? Math.floor(rng() * 5) : 8 + Math.floor(rng() * 15);
    const ts = base + hour * 3_600_000 + Math.floor(rng() * 60) * 60_000;
    const author = people[i % 2] ?? ANNA;
    const pool =
      rng() < 0.25 ? NIGHT_WORDS : rng() < 0.5 ? WORK_WORDS : COMMON_WORDS;
    const input: MessageInput = {
      id: nextId,
      ms: ts,
      author,
      text: sentence(rng, pool, COMMON_WORDS),
    };
    if (i > 0 && i % 3 !== 0 && previousId !== undefined) {
      input.replyTo = previousId;
    }
    messages.push(makeMessage(input));
    previousId = nextId;
    nextId += 1;
  }
  return {
    name: "Аня и Борис",
    type: "personal_chat",
    id: 1000000002,
    messages,
  };
}

function buildSolo(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  for (let i = 0; i < 120; i += 1) {
    const dayOffset = Math.floor((i * 364) / 119);
    const base = utcMs(YEAR, 1, 1, 0, 0) + dayOffset * 86_400_000;
    const ts =
      base +
      (8 + Math.floor(rng() * 14)) * 3_600_000 +
      Math.floor(rng() * 60) * 60_000;
    messages.push(
      makeMessage({
        id: i + 1,
        ms: ts,
        author: ANNA,
        text: sentence(
          rng,
          rng() < 0.4 ? WORK_WORDS : COMMON_WORDS,
          STUDY_WORDS,
        ),
      }),
    );
  }
  return {
    name: "Saved Messages",
    type: "saved_messages",
    id: 1000000003,
    messages,
  };
}

function buildChannel(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  for (let i = 0; i < 80; i += 1) {
    const dayOffset = Math.floor((i * 364) / 79);
    const base = utcMs(YEAR, 1, 1, 0, 0) + dayOffset * 86_400_000;
    const ts =
      base +
      (10 + Math.floor(rng() * 10)) * 3_600_000 +
      Math.floor(rng() * 60) * 60_000;
    messages.push(
      makeMessage({
        id: i + 1,
        ms: ts,
        author: CHANNEL_AUTHOR,
        text: sentence(rng, WORK_WORDS, COMMON_WORDS),
      }),
    );
  }
  return {
    name: "Синтетический канал",
    type: "public_channel",
    id: 1000000004,
    messages,
  };
}

function buildTopics(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  let nextId = 1;
  messages.push(
    makeService(nextId, utcMs(YEAR, 1, 1, 8, 0), ANNA, "create_group"),
  );
  nextId += 1;
  for (let day = 1; day <= 365; day += 1) {
    const { month } = dateParts(day);
    const pool =
      month <= 4 ? WORK_WORDS : month <= 8 ? GAME_WORDS : STUDY_WORDS;
    for (let k = 0; k < 2; k += 1) {
      const base = utcMs(YEAR, 1, 1, 0, 0) + (day - 1) * 86_400_000;
      const hour = 9 + Math.floor(rng() * 13);
      const ts = base + hour * 3_600_000 + Math.floor(rng() * 60) * 60_000;
      messages.push(
        makeMessage({
          id: nextId,
          ms: ts,
          author: pick(rng, GROUP_PEOPLE),
          text: sentence(rng, pool, COMMON_WORDS),
        }),
      );
      nextId += 1;
    }
  }
  return {
    name: "Синтетика: три темы",
    type: "private_supergroup",
    id: 1000000005,
    messages,
  };
}

function buildSpike(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  let nextId = 1;
  for (let day = 1; day <= 365; day += 1) {
    const { month, dayOfMonth } = dateParts(day);
    const isSpikeDay = month === 3 && dayOfMonth === 14;
    const base = utcMs(YEAR, 1, 1, 0, 0) + (day - 1) * 86_400_000;
    if (isSpikeDay) {
      for (let k = 0; k < 80; k += 1) {
        const hour = 10 + Math.floor(k / 8);
        const minute = (k % 8) * 7;
        const ts = base + hour * 3_600_000 + minute * 60_000;
        messages.push(
          makeMessage({
            id: nextId,
            ms: ts,
            author: pick(rng, GROUP_PEOPLE),
            text: sentence(rng, SPIKE_WORDS, COMMON_WORDS),
          }),
        );
        nextId += 1;
      }
      continue;
    }
    if (rng() < 0.9) {
      const ts =
        base +
        (9 + Math.floor(rng() * 13)) * 3_600_000 +
        Math.floor(rng() * 60) * 60_000;
      messages.push(
        makeMessage({
          id: nextId,
          ms: ts,
          author: pick(rng, GROUP_PEOPLE),
          text: sentence(rng, COMMON_WORDS, WORK_WORDS),
        }),
      );
      nextId += 1;
    }
  }
  return {
    name: "Синтетика: всплеск",
    type: "private_supergroup",
    id: 1000000006,
    messages,
  };
}

function buildNight(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  let nextId = 1;
  for (let i = 0; i < 20; i += 1) {
    const dayOfYear = 10 + i * 17;
    const base = utcMs(YEAR, 1, 1, 0, 0) + (dayOfYear - 1) * 86_400_000;
    for (let k = 0; k < 3; k += 1) {
      const hour = Math.floor(rng() * 5);
      const minute = Math.floor(rng() * 60);
      messages.push(
        makeMessage({
          id: nextId,
          ms: base + hour * 3_600_000 + minute * 60_000,
          author: pick(rng, GROUP_PEOPLE),
          text: sentence(rng, NIGHT_WORDS, COMMON_WORDS),
        }),
      );
      nextId += 1;
    }
  }
  for (let i = 0; i < 40; i += 1) {
    const dayOfYear = 5 + i * 9;
    const base = utcMs(YEAR, 1, 1, 0, 0) + (dayOfYear - 1) * 86_400_000;
    const ts =
      base +
      (10 + Math.floor(rng() * 10)) * 3_600_000 +
      Math.floor(rng() * 60) * 60_000;
    messages.push(
      makeMessage({
        id: nextId,
        ms: ts,
        author: pick(rng, GROUP_PEOPLE),
        text: sentence(rng, COMMON_WORDS, WORK_WORDS),
      }),
    );
    nextId += 1;
  }
  return {
    name: "Синтетика: ночь",
    type: "private_supergroup",
    id: 1000000007,
    messages,
  };
}

function buildTwoYears(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  let nextId = 1;
  for (const year of [2025, 2026]) {
    for (let i = 0; i < 350; i += 1) {
      const dayOffset = Math.floor((i * 364) / 349);
      const base = utcMs(year, 1, 1, 0, 0) + dayOffset * 86_400_000;
      const ts =
        base +
        (9 + Math.floor(rng() * 13)) * 3_600_000 +
        Math.floor(rng() * 60) * 60_000;
      const pool =
        rng() < 0.5 ? WORK_WORDS : rng() < 0.5 ? GAME_WORDS : COMMON_WORDS;
      messages.push(
        makeMessage({
          id: nextId,
          ms: ts,
          author: pick(rng, GROUP_PEOPLE),
          text: sentence(rng, pool, COMMON_WORDS),
        }),
      );
      nextId += 1;
    }
  }
  return {
    name: "Синтетика: два года",
    type: "private_supergroup",
    id: 1000000008,
    messages,
  };
}

function buildTextArray(rng: Rng): TgChat {
  const messages: TgMessage[] = [];
  for (let i = 0; i < 120; i += 1) {
    const dayOffset = Math.floor((i * 364) / 119);
    const base = utcMs(YEAR, 1, 1, 0, 0) + dayOffset * 86_400_000;
    const ts =
      base +
      (9 + Math.floor(rng() * 13)) * 3_600_000 +
      Math.floor(rng() * 60) * 60_000;
    messages.push(
      makeMessage({
        id: i + 1,
        ms: ts,
        author: pick(rng, GROUP_PEOPLE),
        text: sentence(
          rng,
          rng() < 0.5 ? GAME_WORDS : COMMON_WORDS,
          WORK_WORDS,
        ),
        arrayMode: true,
      }),
    );
  }
  return {
    name: "Синтетика: массив текста",
    type: "private_supergroup",
    id: 1000000009,
    messages,
  };
}

function buildMillionWordsChat(seed: number): TgChat {
  const rng = createRng(seed);
  const vocabulary: string[] = [];
  for (let i = 0; i < 20_000; i += 1) {
    vocabulary.push(`слово${i}`);
  }
  const people = [ANNA, BORIS] as const;
  const messages: TgMessage[] = [];
  const base = utcMs(YEAR, 1, 1, 0, 0);
  for (let i = 0; i < 10_000; i += 1) {
    const words: string[] = [];
    for (let w = 0; w < 100; w += 1) {
      words.push(pick(rng, vocabulary));
    }
    const text = words.join(" ");
    const { date, date_unixtime } = exportDate(base + i * 60_000);
    const author = people[i % 2] ?? ANNA;
    messages.push({
      id: i + 1,
      type: "message",
      date,
      date_unixtime,
      from: author.name,
      from_id: author.id,
      text,
      text_entities: [{ type: "plain", text }],
    });
  }
  return {
    name: "Синтетика: миллион слов",
    type: "private_supergroup",
    id: 1000000010,
    messages,
  };
}

export function generateFixtures(seed = 20261222): FixtureSet {
  const group = buildGroup(createRng(seed + 1));
  const dm = buildDm(createRng(seed + 2));
  const solo = buildSolo(createRng(seed + 3));
  const channel = buildChannel(createRng(seed + 4));
  const topics = buildTopics(createRng(seed + 5));
  const spike = buildSpike(createRng(seed + 6));
  const night = buildNight(createRng(seed + 7));
  const twoYears = buildTwoYears(createRng(seed + 8));
  const textArray = buildTextArray(createRng(seed + 9));
  const mid = Math.floor(dm.messages.length / 2);
  const split: SplitFile[] = [
    {
      name: "messages.json",
      chat: { ...dm, messages: dm.messages.slice(0, mid) },
    },
    {
      name: "messages2.json",
      chat: { ...dm, messages: dm.messages.slice(mid) },
    },
  ];
  const full: TgFullExport = {
    personal_information: {
      user_id: 1001,
      first_name: "Аня",
      last_name: "Синтетическая",
      phone: "+79000000000",
    },
    chats: { list: [group, dm] },
    left_chats: { list: [] },
  };
  return {
    group,
    dm,
    solo,
    channel,
    topics,
    spike,
    night,
    twoYears,
    textArray,
    full,
    split,
  };
}

export function generateMillionWordsFixture(seed = 20261222): TgChat {
  return buildMillionWordsChat(seed);
}
