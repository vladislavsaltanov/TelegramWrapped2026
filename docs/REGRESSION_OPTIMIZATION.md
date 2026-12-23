# Регрессия оптимизации: сверка колоды `0a0545f` → `fc2a3c4`

Дата: 2026-12-23. Ветка: `main`. Рабочее дерево не коммитилось; сверка шла в отдельных
detached worktree в `C:\Users\vlads\AppData\Local\Temp\opencode` (удалены после прогона).

## 1. Фикстуры

`fixtures/src/generate.ts` теперь детерминированно добавляет в `makeMessage`:

- `media_type: "voice_message"` и `duration_seconds` (строка) при `id % 13 === 0`;
- `reactions: [{ type: "emoji", count, emoji, recent: [] }]` при `id % 11 === 0`;
- `edited` и `edited_unixtime` (`ms + 120_000`) при `id % 7 === 0`.

Новых вызовов `rng()` нет: значения зависят только от `id` и `ms`. Существующие
`rng()`-ветки группы (реакции на `nextId % 23 === 0`, фото на `id === 40`) сохранены и
перекрывают общие extras при совпадении. Проверено сравнением со старыми файлами:
во всех 12 сгенерированных файлах все старые поля совпали байт-в-байт; добавились
только новые поля. Повторная генерация в отдельный каталог дала идентичные хэши.

Покрытие после регенерации (`node fixtures/src/cli.mjs`):

| файл | reactions | voice + duration | edited |
|---|---:|---:|---:|
| group | 89 | 53 | 98 |
| dm | 27 | 23 | 42 |
| solo | 10 | 9 | 17 |
| channel | 7 | 6 | 11 |
| topics | 66 | 56 | 104 |
| spike | 36 | 30 | 56 |
| night | 9 | 7 | 14 |
| twoYears | 63 | 53 | 100 |
| textArray | 10 | 9 | 17 |
| full | 116 | 76 | 140 |
| split/messages.json | 13 | 11 | 21 |
| split/messages2.json | 14 | 12 | 21 |

Также обновлены `fixtures/synthetic/**/result.json` (включая `full` и `split`).
В `fixtures/test/generate.test.ts` добавлен тест на наличие reactions, voice и edited
во всех чатах. `fixture:100mb`/bench-фикстуры не перегенерировались.

## 2. Методика сверки колоды

- «До»: `0a0545f` (последний коммит перед `660c79f`). «После»: `fc2a3c4` (HEAD).
  Между ними: `660c79f` perf(analysis), `2e4c32c` wire verification/soundtrack + speed up
  analysis, `ff08c59` server, `fc2a3c4` soundtrack.
- Оба коммита вынесены в detached worktree; в оба положены одни и те же новые
  фикстуры из `fixtures/synthetic`; `web/node_modules` подключён junction к основному
  репозиторию (контракты и зависимости между коммитами не менялись).
- Node v26.13.0: для каждого случая `TelegramStreamParser({ tz, onMessageRecord })`
  читает `JSON.stringify(fixture)` чанками по 64 KiB → `parser.end()` →
  `buildDeckAnalysis(summary, records)` → `buildDeck(summary, privacy, analysis)`
  (одинаковый вызов по умолчанию для обоих коммитов; `chapters`/`period`/`meId`
  не передавались, т.к. в `0a0545f` их нет).
- Результат (summary, records до мутации, analysis, deck, slides) сериализован
  каноническим JSON с сортировкой ключей и сравнен глубоким diff.
- Матрица: 33 пары — 9 single-chat фикстур (`group`, `dm`, `solo`, `channel`, `topics`,
  `spike`, `night`, `twoYears`, `textArray`) в UTC; те же 9 в `Asia/Vladivostok`;
  7 фикстур с `hideNames=true` в UTC; `group`/`dm`/`solo`/`topics` с `hideNames=true`
  в `Asia/Vladivostok`; `group`/`dm` с `hideDates=true` (в т.ч. вместе с `hideNames`).
  `full`, `split`, `million` не сравнивались.
- `summary` и `recordsBefore` идентичны во всех 33 случаях.

## 3. Результаты: 26/33 колод идентичны, 7 отличаются

Идентичны 26 случаев, в том числе все UTC-фикстуры кроме `twoYears` с `hideNames=false`,
`dm`/`solo`/`channel`/`topics`/`night`/`textArray`, `group`/`dm` с `hideDates`,
`hideNames=true` для `group`/`dm`/`topics` (UTC и Владивосток). Для `hideNames=true`
у `night`/`spike`/`twoYears` отличия только там, где сработал новый scrub имени чата
(см. ниже).

| случай | что изменилось в deck | причина |
|---|---|---|
| `twoYears` UTC `hideNames=false` | на `s03` вместо `record` появилась `riddle` `crownWord` («дела»); в `s09` `cards[].favoriteWords` (счётчики/слова) | новый `scanStory` считает слова только за выбранный год (`isInPeriod`); старый `buildCrownWordRiddle` учитывал и 2025, где первое «дела» 2025-01-08 давало отрицательный возраст от 2026-01-01 → `null`. Старый `mirror.favoriteWords` считал слова по всем сообщениям, новый берёт `favoriteWords` из годового scan |
| `twoYears` `Asia/Vladivostok` `hideNames=false` | то же + другой порядок `options` в `nightOwl` | тот же годовой фильтр; плюс появившийся `crownWord` потребил вызовы общего seeded `rng` до `nightOwl`, сдвинув shuffle его вариантов (победитель тот же) |
| `group` `Asia/Vladivostok` `hideNames=false` | `crownWord`: `totalCount` 39→38, `repeatCount` 38→37, `reveal` | новый scan отфильтровал сообщение с локальным днём `2027-01-01` («вечером завтра документ 👍»); старый `crownWord` не фильтровал по периоду |
| `spike` `Asia/Vladivostok` `hideNames=false` | `crownWord`: `totalCount` 63→62, `repeatCount` 62→61, `reveal` | тот же фильтр: отброшено «давай обсудим правка» с локальным днём `2027-01-01` |
| `spike` UTC `hideNames=true` | заголовок `spikeDay`: «Всплеск года» → «года» | намеренно: `hiddenNames` теперь включает `summary.chat.name` («Синтетика: всплеск»), scrub удаляет «Всплеск» |
| `night` UTC `hideNames=true` | `topWords` в `words`/`chapter` без слова «ночь» (сдвиг массива) | намеренно: имя чата «Синтетика: ночь» теперь в scrub; слово «ночь» вычищается |
| `twoYears` UTC `hideNames=true` | заголовки/подписи без «год/года» + `favoriteWords` | намеренный scrub имени чата («Синтетика: два года») + годовой фильтр `favoriteWords` |

### Намеренные изменения, не меняющие deck

- `skipUnused` в `buildDeckAnalysis`: в `analysis.riddles` `fingerprint` стал `null`,
  а `reviver`/`replyFromPast` и раньше были `null` на фикстурах. На deck не влияет:
  колода использует только `crownWord`/`nightOwl`; во всех 27 случаях, где analysis
  отличался только этим (и float-эпсилоном), deck идентичен.
- `favoriteWords` после замены `Map` на array-аккумулятор: на однолетних фикстурах
  (все, кроме `twoYears`) значения и порядок слов совпали; расхождение `twoYears` —
  следствие годового фильтра, а не аккумулятора.
- Мелкие float-расхождения `analysis.chapters.boundaries[].score/wordShift` порядка
  `1e-16` (`topics`, `spike` UTC/Владивосток) — на выбранные границы/слайды не влияют.

### Итог по оптимизации

Для однолетних чатов в UTC (включая `group`, `dm`, `solo`, `topics`, `spike`, `night`,
`textArray`) deck не изменился. Реальные изменения deck относительно `0a0545f` дают:
1. намеренный scrub имени чата при `hideNames`;
2. годовая фильтрация нового общего `scanStory` (коммит `2e4c32c`) — меняет `crownWord`
   на многолетнем `twoYears`, `favoriteWords` в зеркале и (из-за общего `rng`) порядок
   вариантов `nightOwl`, а также счётчики `crownWord` у сообщений, попавших в соседний
   локальный год (`Asia/Vladivostok`, 2027-01-01).

Пункт 2 — поведенческое изменение, а не только рефакторинг: нужно решить, считать ли
его ожидаемым (анализ строго за выбранный период 2026) или регрессией старого
поведения `crownWord`/`favoriteWords`. Код оптимизации в рамках проверки не менялся.

## 4. Изменения ожиданий в старых тестах (`0a0545f..HEAD`)

- `web/test/verify.test.ts` — единственный старый web-тест с изменёнными ожиданиями
  (`+2/-39`): удалены проверки `defaultHiddenFindings`/`setFindingHidden`/`toggleFinding`
  и `settings.hiddenFindings` (шумные находки убраны с экрана проверки в `2e4c32c`);
  в тесте `togglePrivacy` переключатель `hideQuotes` заменён на `hideNames`.
- `e2e/upload.spec.ts` — только добавления (`+198/-0`): новые e2e на смену TZ с
  пересборкой колоды, `hideNames` (DOM/ARIA/IndexedDB после reload), саундтрек; старые
  ассерты не тронуты.
- Новые файлы: `web/test/soundtrack.{api,assets,controller,synth,ui}.test.ts`,
  `web/test/verify.wiring.test.ts`.
- Сервер: `server/tests/test_api.py` (`+225/-5`, лимиты/прокси/ссылки),
  `server/tests/test_deezer.py` (`+1/-1`, добавлен 21-значный id в список невалидных).
- Тесты `parser`, `stats`, `deck`, `deck.content`, `people.*`, `story.*`,
  `fixtures/test/generate.test.ts` в диапазоне коммитов не менялись; наш новый тест
  в `fixtures/test/generate.test.ts` добавлен уже в рабочем дереве.

## 5. Тесты после изменения фикстур

Запуск (vitest, без e2e/build):

```
pnpm exec vitest run fixtures/test/generate.test.ts \
  web/test/parser.test.ts web/test/stats.test.ts web/test/deck.content.test.ts \
  web/test/deck.test.ts web/test/verify.test.ts web/test/people.mirror.test.ts \
  web/test/people.riddles.test.ts web/test/story.chapters.test.ts \
  web/test/story.spike.test.ts web/test/story.lifecycle.test.ts
```

Результат: 11 файлов, 98 тестов — все прошли. Существующие ожидания из-за новых полей
фикстур менять не потребовалось. (В рабочем дереве параллельно есть незакоммиченные
правки других задач; на момент прогона указанные файлы проходили.)

## 6. Остаточный риск и ограничения

- Проверялась колода, а не полный e2e/сборка; `full`/`split`/`million` и опции
  `chapters`/`period`/`meId` (их нет в `0a0545f`) отдельно не сравнивались.
- Новые поля `voice_message`/`reactions`/`edited` меняют входные данные зеркала
  (`voiceShare`) в обеих версиях; это ожидаемое расширение фикстур, не регрессия.
- Расхождения из раздела 3 по `twoYears` и TZ-границе — известное поведенческое
  отличие нового скана; до решения по нему любые эталоны/тесты на многолетние чаты и
  TZ-границы могут расходиться со старым выводом.
