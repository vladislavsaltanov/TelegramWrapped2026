# Внутренние интерфейсы L1

Источник истины: `web/src/shared/pipeline.ts` (оркестратор). Потоки импортируют типы оттуда и не копируют их.

## Запись сообщения

`MessageRecord` — один `msg_ok` (service/unsupported исключены):

- `id`, `timestampSec` (из `date_unixtime`), `day` (локальный `YYYY-MM-DD` в `meta.tz`);
- `authorId` (`from_id`, fallback `name:<from>`, `"unknown"`), `authorName`;
- `text` (строка или склейка массива/entities), `replyToId`, `edited`, `editedSec`;
- `mediaType`, `voiceDurationSec`, `reactions` (`null`, если поля нет — «недоступно», не ноль), `hasPhoto`, `forwardedFromId`.

## Два прохода

- **Проход 1:** парсер вызывает `Pass1Sink(message)` на каждое сообщение (потоково, без накопления сообщений) и возвращает `Pass1Result { meta: ChatMeta, aggregates: Aggregates }` (`contracts/src/aggregates.ts`, агрегаты по годам).
- **Проход 2:** `pass2(query: Pass2Query, sink: Pass2Sink)` перечитывает файл и отдаёт только совпавшие `Pass2Record` (`MessageRecord & { matchedStems }`). Фильтры: `days`, `messageIds`, `replyToIds`, `stems`, `limit`.
- Категории (B, C) строят свои накопления из `Pass1Result` и потока `MessageRecord`/`Pass2Record`; парсер не знает про главы/загадки.

## Текст

Единственный источник нормализации и стемминга — `web/src/text/index.ts` (владелец — поток B). Обязательные экспорты:

```ts
export function normalizeWord(raw: string): string; // lowercase, ё→е, схлопывание растянутых букв
export function tokenizeWords(text: string): string[]; // слова как написаны, фильтр words_in
export function stemWord(normalized: string, lang?: "ru" | "en"): string;
export function analyzeText(text: string, opts?: { stem?: boolean }): string[];
export function isStopWord(normalized: string): boolean;
```

A и C импортируют только эти функции; копии нормализации/стемминга запрещены.

## Владельцы и очерёдность (волна 1 → волна 2)

Волна 1 (уже в работе): A — `web/src/parser/**`, `web/src/stats/**`; B — `web/src/text/**`, `web/src/categories/story/**`; C — `web/src/categories/people/**`, `web/src/share/**`; D — `web/src/render/**`, `web/src/ui/texts.ts`.

| Область | Каталоги | Владелец | Очерёдность |
|---|---|---|---|
| Сборка колоды 10 сегментов | `web/src/deck/**`, `web/test/deck*.test.ts` | Поток B (после story) | 1-я после волны 1 |
| Фон (raw WebGL 3–4 формулы, деградация) | `web/src/background/**`, `web/test/background*.test.ts` | новый поток E | 1-я после волны 1 (параллельно B) |
| Восстановление (IndexedDB, 7 дней) | `web/src/state/**`, `web/src/ui/restore/**` | Поток A (после parser/stats) | 1-я после волны 1 (параллельно B/E) |
| Экран проверки (чат/период/TZ/«кто вы», переименование глав) | `web/src/ui/verify/**` | Поток C (после people/share) | 2-я волна |
| Навигация (свайпы, тап-зоны, клавиатура, пауза, explore) | `web/src/ui/navigation/**` | Поток D (после render) | 2-я волна |
| Демо и инструкция (демо-колода, 3 шага, «открой на компьютере») | `web/src/demo/**`, `web/src/ui/demo/**` | новый поток F | 2-я волна |

Интеграция `web/src/main.tsx`, `contracts/`, golden PNG, шрифты и слияния в `main` — оркестратор. Одновременно не больше 4 потоков; `contracts/` меняет только оркестратор.
