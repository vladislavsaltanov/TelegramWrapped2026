# TRACEABILITY

Статусы: `не начато` → `в работе` → `пройдено` / `перенесено владельцем`.
Запись `пройдено локально` означает, что указанный тест/скрипт реально запускался и прошёл на машине разработчика; это не заменяет проверку на физических устройствах, целевом VPS и проде, если она требуется критерием. «Перенесено владельцем» ставится только при явных словах владельца (DECISIONS).

Последняя сверка прогонов: **2026-12-28** (локальная машина Windows, Node v22.23.4 с предупреждением `engines >=26`, Python 3.11 / uv, Chromium headless Playwright):
- `pnpm run check` → exit 0: typecheck (`contracts`, `fixtures`, `web`), Biome (226 файлов, 0 ошибок), Vitest **434/434 passed** (45 файлов; после удаления тестов удалённых модулей, правок тестов старого оформления и 2 тестов на сбой очистки IndexedDB), `vite build`, гейт размера **84.3 KB gzip** (лимит 150 KB).
- `pnpm run test:release` → 1/1 passed (гейт отсутствия заглушек в релизе).
- `cd server && uv run pytest -q` → **97 passed** (включая реальные ONNX Thymos + MiniLM и end-to-end задачу через очередь). Примечание: тест с реальными весами использует контролируемый `load_monitor`, чтобы не зависеть от фоновой нагрузки RAM самой машины разработчика (при RAM хоста >85% реальный гейт штатно держит задачу в очереди — это проверено отдельными тестами гейта).
- `pnpm run test:e2e` → **25/25 passed** в Chromium (5 workers).
- `node scripts/check-csp.mjs` → **3/3 PASS** (demo deck, upload+preview+PNG, share link+viewer) с настоящей CSP из `Caddyfile`; прогон с `pipefail`, exit code 0.

## L0 — готовность основы

| Проверка | Как проверяется | Статус |
|---|---|---|
| Чистый clone → `pnpm install --frozen-lockfile && pnpm check` | CI job `web`, локальный прогон | `pnpm check` пройден локально 28.12.2026 после чистки (434 unit, 84.3 KB gzip); чистый `git clone` + `--frozen-lockfile` в этой сессии не запускался, CI на GitHub на момент коммита не запускался (workflow срабатывает на `main` и PR) |
| `cd server && uv run pytest` | CI job `server`, локальный прогон | пройдено локально 28.12.2026 после чистки: **97 passed** |
| Гейт initial JS ≤ 150 KB gzip | `scripts/check-size.mjs` в `pnpm check` | пройдено после чистки: **84.3 KB gzip** (266.3 KB raw по check-size / 272.65 kB по выводу Vite; лимит соблюдён с запасом ~65.7 KB) |
| CI: frozen lockfile, check, pytest, `pnpm audit`, actions по SHA, `permissions: contents: read` | `.github/workflows/ci.yml` | создано; не запускалось на GitHub |

## L1 — ядро (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A1.1 | Фикстуры single, full, split парсятся; неизвестные поля не ломают разбор | Vitest: парсер + `fixtures/synthetic/` | пройдено локально: `web/test/parser.test.ts` (single chunk-by-chunk, full-account с выбором чата, text-array и неизвестные поля), `web/test/parserSplit.test.ts` (`messages.json` + `messages2.json` одним чатом, async part iterables), e2e full-account выбор чата в `e2e/upload.spec.ts` |
| A1.2 | Файл 100 MiB обрабатывается в Worker, интерфейс отзывчив; замер памяти записан | Playwright/ручной замер | в работе: повторный замер текущей сборки выполнен 28.12 через `pnpm bench:browser` (headless Chromium на Windows, синтетика, весь путь от `setInputFiles` через экран проверки до колоды `1 / 10`): **20 MiB** (20 971 645 байт) — **6 615 мс**, peak RSS дерева процессов Chromium **480.1 МБ** (JS-heap вкладки 13.9 МБ), ошибок страницы 0; **100 MiB** (104 857 952 байта) — **29 022 мс**, peak RSS **642.1 МБ** (финальный RSS 637.2 МБ; до новых текстовых механик было 12.6–15.3 с / 0.55–0.56 ГБ, принято владельцем 0.63 ГБ — #33), JS-heap вкладки 14.2 МБ, ошибок страницы 0. Честное отступление от BUILD_SPEC: `parseWorker` удерживает массив разобранных `MessageRecord[]` в памяти Worker на время анализа (зафиксировано в BUILD_SPEC §5 L1). На физическом телефоне 100 MiB не замерялся |
| A1.3 | Формулы метрик покрыты тестами, включая часовые пояса и переход на летнее время | Vitest | пройдено локально: `web/test/stats.test.ts` (12 тестов: годовые суммы, DM, два года, DST `Europe/Berlin`, смещение 45 мин, сессии строго >3 ч, переход сессии через границу года, самый длинный перерыв/стрик, медиана/p90 ответа с капом, топ слов, графемные эмодзи, массивы текста) |
| A1.4 | Для group, DM, solo строится своя колода; при малой выборке слайд скрыт | Vitest + фикстуры | пройдено локально: `web/test/deck.test.ts` (group, DM, solo без загадок о людях, channel без зеркала/загадок, `hideNames`), `web/test/deck.content.test.ts`, пороги `people.riddles.test.ts` (`returns null below…`) и `people.mirror.test.ts`; при нехватке загадок слот заменяется рекордом (`mechanics.new.test.ts`) |
| A1.5 | PNG совпадает с экраном; скрытые имена отсутствуют в экспорте | Playwright golden PNG + проверка payload | в работе: PNG 1080×1920 скачивается в Chromium (`e2e/upload.spec.ts`), все виды слайдов рендерятся в `renderSlide` без ошибок (`web/test/render.test.ts`), экспортируются реальные данные слайда (включая раскрытые скретч-значения, по #51) и `hideNames` не содержит имён (`verify.wiring.test.ts`, `schema.conformance.test.ts`, `link.client.test.ts`). Попиксельного совпадения с DOM-разметкой нет: `renderSlide` имеет собственную canvas-вёрстку на нейтральной основе (зафиксировано в DECISIONS #54); golden-PNG сравнения нет |
| A1.6 | Перезагрузка вкладки не теряет посчитанный результат | Playwright | пройдено локально: `e2e/upload.spec.ts` (restore prompt «Продолжить» после reload открывает колоду `.deck-counter 1 / 10`), `web/test/verify.wiring.test.ts` (чекпоинт без текста сообщений и скрытых имён); для серверного NLP — `e2e/nlp.spec.ts` (досчёт после reload из локального чекпоинта) |
| A1.7 | Управление с клавиатуры; текст слайда доступен скринридеру; reduced motion работает | Playwright + ручная проверка | в работе: клавиатура/тап/свайп/пауза и нативный range громкости без перехвата стрелок колодой проверены в Chromium (`e2e/upload.spec.ts`, `e2e/shell.spec.ts`); скрытое DOM-зеркало `.stage > p.sr-only` рендерится в `DeckPlayer`; reduced-motion unit-тесты навигации и мгновенное раскрытие скретча. Ручная проверка реальным скринридером (VoiceOver/TalkBack/NVDA) не проводилась |
| A1.8 | Тесты C1–C10 из CATEGORIES_SPEC зелёные | Vitest | в работе: C1, C2, C3, C4, C5, C8, C10 зелёные в Vitest; C6 зелёный в Chromium e2e и unit навигации; C7 (ручная разметка реальных разговоров) и C9 (замер 1 млн слов в Worker и на телефоне в этой сборке) открыты — см. таблицу C1–C10 ниже |
| A1.9 | После закрытия вкладки на этапах «статистика» и «треки» всё восстанавливается | Playwright | в работе: после reload восстанавливаются колода/статистика, экран проверки и главы (`e2e/upload.spec.ts`, `web/test/verify.wiring.test.ts`, `restore.store.test.ts`); отдельный e2e на восстановление уже выбранных пользователем треков на этапе треков не написан (префетч по спеке качается заново) |
| A1.10 | Колода проверена на узком телефоне (360 px) и на широком экране | Playwright viewport + ручная проверка | пройдено в Playwright Chromium (360× и 390× px: нет горизонтального переполнения ни на старте, ни на колоде — `e2e/shell.spec.ts`; desktop fit слайда в viewport — `e2e/deck-visibility.spec.ts`); ручная проверка на физическом телефоне не выполнялась |

## L2 — саундтрек (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A2.1 | Следующий трек скачан до границы сегмента (тест с замедленной сетью) | Vitest/Playwright | в работе: префетч с 2 воркерами и на 1–2 сегмента вперёд — unit `web/test/soundtrack.controller.test.ts`; e2e поиск/track/префетч через mock API в `e2e/upload.spec.ts` и живой `check-csp.mjs` (share viewer играет трек); браузерный тест с искусственно замедленной сетью (CDP throttling) не написан |
| A2.2 | Пауза останавливает и звук, и слайды | Playwright | пройдено локально: unit `navigation.test.ts`/`soundtrack.controller.test.ts` (`isFrozen`) + e2e пауза чипа и колоды (`e2e/upload.spec.ts`) |
| A2.3 | Выключение флага останавливает музыку Deezer не позже границы сегмента | Vitest/Playwright | в работе: unit-тест `soundtrack.controller.test.ts` (`soundtrack=false` → default, без вызовов Deezer и при смене флага на 503); сервер `soundtrack=false` — pytest `test_soundtrack_flag_off_returns_503_without_restart`; браузерный тест с живым сервером при переключении `soundtrack` с true на false во время воспроизведения отдельно не прогонялся |
| A2.4 | Ошибка трека не даёт тишины и не ломает колоду | Vitest | пройдено локально: unit-тесты fallback blob→direct→default, null preview/404/ошибки сети (`soundtrack.controller.test.ts`), `soundtrack=false` → default |

## L3 — сервер и ссылки (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A3.1 | На сервере только шифротекст; ключ не появляется ни в запросах, ни в логах | pytest + проверка логов | пройдено локально: `server/tests/test_links.py` (raw ciphertext, hash токена удаления, нет ciphertext/token в логах), `web/test/link.crypto.test.ts`, `web/test/link.client.test.ts` (ключ только в `#fragment`); свежий прогон pytest 97 passed |
| A3.2 | Через 7 дней запись удаляется (тест с подменой времени) | pytest | пройдено локально: `test_ttl_expiry_missing_and_expired_are_indistinguishable`, `test_ttl_expiry_persists_and_row_is_purged` |
| A3.3 | Чужой или неверный payload отклоняется без исполнения кода | pytest + Vitest | пройдено локально: `test_link_id_shape_validation`, `web/test/link.crypto.test.ts` (tamper/wrong key/version/gzip bomb), `web/test/link.client.test.ts` (`validateLinkPayload`), `web/test/schema.conformance.test.ts` (`link-payload.schema.json` и клиентский валидатор), CSP XSS-проверки `check-csp.mjs` |
| A3.4 | Превью ссылки показывается в Telegram | ручная проверка | не проверено: статические OG-теги и `web/public/og.png` 1200×630 есть; прод намеренно не поднят (владелец: «прод недоступен, потому что проект не закончен», DECISIONS #54), поэтому HTTPS-публикация и проверка превью внутри Telegram не выполнялись |

## L4 — эмоции и System 1 NLP на сервере (BUILD_SPEC §9; реализовано по #50–#51 вместо отложенного #34)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A4.1 | Без согласия ни один текст не уходит с устройства (проверка по сети) | Playwright network log | пройдено локально (ранее было перенесено в #34, теперь реализовано по приказу владельца #50): `e2e/nlp.spec.ts` 4/4 в Chromium — 0 запросов к `/api/ai/jobs` за 500 мс после открытия колоды до клика согласия; 0 запросов и нет плашки при `serverNlp: false`; 0 повторных отправок после «Отменить» + reload; `token` задачи передаётся только заголовком `X-Job-Token`, ни разу в URL. На проде не проверено (прод не поднят, `serverNlp` по умолчанию false) |
| A4.2 | Тест обезличивания на телефонах, email, ссылках, именах участников | Vitest | пройдено локально: `web/test/nlp.test.ts` (телефоны, email, URL, геокоординаты → `[координаты]`, `@упоминания`, имена и падежи вроде «Мише» → `[участник]`; эмоциональные слова и эмодзи сохраняются); `e2e/nlp.spec.ts` проверяет в перехваченном теле POST отсутствие имён («Вера», «Аня», «Борис», «Гоша», название чата) и что у элемента только ключи `author`, `i`, `text` |
| A4.3 | Уникальная метка из сообщения не находится в логах и файлах сервера | pytest canary | пройдено локально: `server/tests/test_ai_queue.py` (`test_canary_absent_from_logs_and_disk_on_happy_path`, `test_inference_error_marks_job_error_and_wipes_texts` — canary нет ни в `caplog`, ни на диске, ни в сообщениях ошибок/NDJSON); `uvicorn.access` выключен, логгеры `httpx2`/`httpcore2` приглушены, задачи только в RAM, `items` и тексты микробатчей затираются. Проверено и на AES-авторах: перестановка/подмена `author` между `i` в `web/test/nlp.test.ts` отбрасывается клиентом и не приписывается чужому человеку |
| A4.4 | Прерванный анализ продолжается с последнего батча | Vitest/Playwright | пройдено локально (с уточнением гранулярности — досчёт идёт по проверенным окнам `i`, что строже «последнего батча»): `web/test/nlp.test.ts` (отмена/обрыв и reload с новым сессионным ключом досчитывают только оставшиеся окна), `e2e/nlp.spec.ts` (первый поток обрывается на `k` результатах без `done`; после reload отправляется ровно `firstCount - k` оставшихся элементов, финал — «Готово по выборке»). Отличие от старой модели батчей: на сервере вся выборка — одна FIFO-задача, поэтому после обрыва клиент ставит новую задачу только на остаток окон (в общую очередь), а не продолжает старый серверный job |

Дополнительные проверки L4/очереди/крипто (выполнены, не входили в исходные 4 строки):
- Строгая FIFO без перемешивания, гейт CPU и RAM отдельно, `reason` busy/cpu_load/ram_load, TTL ожидания и результата, лимиты 1/IP, очередь ≤20, 30/мин, тело ≤512 КБ, `extra="forbid"` (`name`/`authorId` → 422), 404-неотличимость чужого id/токена, `serverNlp` → 503 на всех 4 маршрутах, реконнект `?after=N` — `server/tests/test_ai_queue.py` (26 тестов, зелёные в составе 97).
- Криптография сессии: `CryptoKey` AES-256-GCM `extractable: false`, разные IV на элемент, AAD `batchId:i` отвергает перестановку между батчами/запусками, чужой ключ и подмена байта не расшифровываются — `web/test/nlp.test.ts`.
- Схемы провода: тело запроса, ответ создания и статус объекта реального клиента (`runner.ts` + HTTP `queueClient.ts`) и живые HTTP-ответы FastAPI проверены по `contracts/schemas/api-ai-job-*.schema.json` — `web/test/schema.conformance.test.ts` и `server/tests/test_security_hardening.py` (в т.ч. все NDJSON `status`-события).
- Ревью безопасности отдельным субагентом с чистым контекстом (требование AGENTS.md) выполнено 28.12 дважды: (1) критических/высоких проблем не найдено; найденные 2 Medium (CSRF simple POST на `/api/ai/jobs` и `/api/w` со сжиганием лимитов и `ip_busy`; авто-возобновление отправки после явного Cancel + reload) и 1 Low (fail-open подстановка `0%` при ошибке датчика нагрузки) исправлены и покрыты тестами (`test_security_hardening.py`, `e2e/nlp.spec.ts` тест 4). (2) Повторное ревью отдельным агентом с чистым контекстом после всех правок перед пушем в GitHub (статический разбор + прогон `test_ai_queue.py`/`test_security_hardening.py` (30 passed), `nlp.test.ts` и read-only TestClient-проб на спуфинг `X-Forwarded-For`/`X-Forwarded-Host` и 413): вердикт **CLEAN TO PUSH** (0 Critical/High/Medium); единственный Low (молчаливый fallback в память при ошибке `done`-записи/`delete` в IndexedDB и сохранение маркера согласия при `done`) тоже исправлен — tombstone-перезапись с `pending: []`/`results: []`, очистка `sessionStorage` маркера при `done`/`cancelled` и 2 новых unit-теста на инжекцию сбоев плюс проверка в `e2e/nlp.spec.ts`.

## L5 — расширения (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A5.1 | T1–T13 из YOY_COMPARISON_SPEC зелёные | Vitest | пройдено локально: `web/test/yoy.test.ts` (T1–T13 + интеграция в `buildDeck`/payload) |
| A5.2 | OCR: картинки не уходят в сеть; перед дорожкой есть экран проверки | Playwright network log + ручная проверка | не начато (не блокируется молча): гейт BUILD_SPEC §5 L5 «OCR только если S3 даёт стабильно ≥10 валидных треков» не подтверждён — скриншотов библиотеки владельца для S3 нет; новая npm-зависимость `tesseract.js` отдельно не согласована по правилу AGENTS.md. Зафиксировано в DECISIONS #54; фиктивных треков из OCR нет |

## Релиз (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| R1 | Матрица: iPhone Safari, Android Chrome, desktop Chrome/Firefox/Safari, Telegram iOS/Android — загрузка, звук, свайпы, PNG, ссылка | ручная проверка на устройствах | не проверено на матрице: локально прогнан только Chromium desktop (1440×900 и др.) и эмулированные viewport 360/390 px в Playwright. Реальные iPhone Safari, Android Chrome на телефоне, desktop Firefox/Safari, встроенные WebView Telegram iOS/Android не проверялись |
| R2 | README: локальная обработка и серверные опции, Deezer не покрыт лицензией кода, за деплой отвечает тот, кто разворачивает | README | выполнено: `README.md` обновлён 28.12.2026 (локальные расчёты, согласие и единственный путь `POST /api/ai/jobs`, AES-ключ авторов в сессии, очередь и стирание текстов, флаги `soundtrack`/`links`/`serverNlp`, раздел лицензии Deezer и ответственности деплоя, команды скачивания весов и требование AVX2) |
| R3 | Все строки TRACEABILITY.md: пройдено или явно перенесено владельцем | эта таблица | не закрыто: на 28.12 осознанно остаются открытыми `A1.2` (повторный замер 100 MiB и отступление по `MessageRecord[]`), `A1.5` (попиксельное совпадение PNG/DOM), `A1.7` (ручной скринридер), `A1.8`/`C7`/`C9` (реальная разметка уклона и замер 1 млн слов на телефоне), `A1.9`, `A2.1`, `A2.3`, `A3.4` (OG в Telegram на проде), `A5.2` (OCR гейт S3), `R1` (устройства). Статусы «перенесено владельцем» без прямой формулировки переноса от владельца в этой сессии не ставились |

## Категории (CATEGORIES_SPEC §12)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| C1 | Фикстура с двумя сменами тем даёт границы глав там, где заложено (±2 недели) | Vitest на `fixtures/synthetic/topics` | пройдено локально: `web/test/story.chapters.test.ts` (`C1: finds May and September boundaries in the topics fixture (±2 weeks)`), `deck.content.test.ts` (topics) |
| C2 | Ровный чат даёт равные части, а не случайные главы | Vitest на `fixtures/synthetic/group` | пройдено локально: `web/test/story.chapters.test.ts` (`C2: an even chat falls back to equal parts with neutral names`, fallback <6 мес, исключение имён) |
| C3 | Всплеск находится; в ровном чате работает запасной вариант | Vitest на `fixtures/synthetic/spike` | пройдено локально: `web/test/story.spike.test.ts` (`finds 2026-03-14 in the spike fixture with participants and unusual words`, `C3: falls back to the loudest day in an even chat`, пороги ≥50 и ≥3×, второй всплеск ≥30 дней) |
| C4 | «Первый» определяется верно; слово с самого начала периода в загадку не берётся | Vitest | пройдено локально: `web/test/people.riddles.test.ts` (`finds the crown word, ignores words first used in the first 14 days`, `respects count, author and 14-day boundary thresholds`); склейка `smartMergeCanons` к «первому сказал» не применяется (CATEGORIES_SPEC §4) |
| C5 | Мало данных: загадка заменяется рекордом, пустых карточек нет | Vitest | пройдено локально: `mechanics.new.test.ts` (`picks 3 distinct kinds from 5 and never invents missing ones`, `uses record fallbacks when hideNames=true or analysis is null (no fake riddles)`), `deck.test.ts`, `people.riddles.test.ts` (null при нехватке порогов) — строк и кодов `placeholder` нет |
| C6 | Пауза загадки останавливает музыку и слайды; раскрытие по тапу и по таймеру | Playwright | пройдено локально: `e2e/shell.spec.ts` (раскрытие кнопкой, выбором варианта с вердиктом и реальным таймером 15 с в Chromium); `mechanics.new.test.ts` (таймер 15 с отдельно на каждый под-слайд-загадку `(index, subIndex)`, один перескок `tick` не пропускает паузу загадки), unit `isFrozen`/`isRiddlePaused` (пауза музыки и слайдов) и `navigation.test.ts`. Пауза скретч-картой музыку не глушит (по #51); скретч проверен реальными движениями pointer в `e2e/shell.spec.ts` |
| C7 | Уклоны на размеченной фикстуре; шутка со словом «работа» не делает разговор рабочим | Vitest | в работе: локальный baseline зелёный в `web/test/people.tilt.test.ts` (шутка со словом «работа» не делает разговор рабочим, minScore/minLead, 5 классов); System 1 kNN-голова на офлайн-наборах даёт 6/6 ловушек C7, 13/15 spike held-out и 15/15 независимых доп. фраз (`server/scripts/train_tilt_head.py`, DECISIONS #51); но ручная разметка 40–50 реальных разговоров и ~100 окон владельца (BUILD_SPEC §11) не сделана — реальный сленг чата не проверен |
| C8 | Скрытые имена: нет имён в названиях глав, словах, payload и зеркале | Vitest | пройдено локально: `web/test/verify.wiring.test.ts`, `e2e/upload.spec.ts` (DOM, ARIA-зеркало, IndexedDB-чекпоинт после reload), `contracts/test/privacy.test.ts`, `share.newFields.test.ts` (имена внутри `highlights` вырезаются), `schema.conformance.test.ts` (`buildDeck` и `buildLinkPayload` с `hideNames: true` валидны по JSON Schema и `validateLinkPayload`, `highlights`/`monthlyTop`/`pairWords`/`mood` проверены), `yoy.test.ts` T13 |
| C9 | 1 млн слов обрабатывается в Worker без зависания интерфейса; замер на телефоне записан | Playwright/ручной замер | в работе: unit-тесты кэша уникальных слов, потолка редких слов (`typoMaxRareWords`) и аварийного выхода по лимиту времени зелёные (`web/test/text.typo.test.ts`), для `smartMergeCanons` тоже есть тест лимита времени (`mechanics.new.test.ts`); серверный замер 1 млн слов записан в `docs/spikes/L0_RESULTS.md`. Прогон `pnpm bench:words` / 1 млн слов в браузерном Worker в текущей сборке и замер на физическом телефоне в этой сессии не выполнялись |
| C10 | Участник с <20 сообщениями не получает карточку | Vitest | пройдено локально: `web/test/people.mirror.test.ts` (`skips participants with fewer than 20 messages (C10) and caps favorite words at 5`), `deck.schema.json` + тесты зеркала |

## Сравнение с прошлым годом (YOY_COMPARISON_SPEC §6)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| T1 | Полный 2025 и полный 2026: сравнение целых лет, без «по состоянию на» | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T2 | 2025 полный, 2026 до 21.12: окно 01-01..12-21, подпись «по состоянию на 21 декабря» | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T3 | Чат создан в 2026: все слайды сравнения скрыты | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T4 | Чат начат 12.03.2025, экспорт 21.12.2026: окно «с 12 марта», короткое окно скрыто | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T5 | Сообщения в 2025 только после 01.09: сноска R3, без «стали писать больше» | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T6 | 2025 = 0 сообщений, 2026 > 0: «новое», нет «%», нет NaN | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T7 | Меньше `MIN_MSGS_WINDOW` в одном окне: слайд скрыт | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T8 | Переход на летнее время: часы активности совпадают с эталоном `Intl` | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T9 | Группа: 5 постоянных, 3 пришли, 4 ушли: сравнение только по постоянным, пометка о смене состава | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T10 | Високосный 2024 против 2025: 29 февраля исключён из обоих окон | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T11 | Изменение в пределах `NOISE_BAND`: «примерно так же», без стрелок | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T12 | Все строки слайдов: ни одного запрещённого слова | Vitest | пройдено (`web/test/yoy.test.ts`) |
| T13 | Режим «скрыть имена»: в payload нет имён и слов-имён, в слайдах «Person N» | Vitest | пройдено (`web/test/yoy.test.ts`) |

## Текущие механики #49–#54 (27–28.12.2026)

| Критерий / механика | Проверка | Статус |
|---|---|---|
| Канонизация ChatMap + триграммная склейка (`canonWord`, `smartMergeCanons`), вето 25×, tech/digits, лимит времени, dominant surface на экране | `web/test/mechanics.new.test.ts`, `story.*.test.ts` (названия глав на фикстурах сохранились) | пройдено локально (Vitest 460/460) |
| Топ слов по месяцам без повторов между месяцами; месяцы с <3 собственными словами скрыты | `mechanics.new.test.ts` (`deduplicates words across months by highest relative share and hides months with <3 words`), `schema.conformance.test.ts` | пройдено локально |
| 3 загадки из 5 на сид экспорта, детерминизм и различие между чатами, раскладка 2+1 (`s03`/`s18`, `s06`/`s19`), честные рекорды при нехватке, `solo`/`channel` без загадок | `mechanics.new.test.ts`, `deck.content.test.ts`, `deck.test.ts` | пройдено локально |
| Скретч-раскрытие главного слова (`s08:topWord`) и топ-1 автора (`s20`); раскрытое значение в PNG; скретч не останавливает музыку/таймер слайда | `mechanics.new.test.ts` (`ScratchRevealView`), `e2e/shell.spec.ts` (реальное стирание pointer-ом на canvas и кнопка открытия), `render.test.ts`, `check-csp.mjs` PNG | пройдено локально в Chromium |
| Зеркало: пул 14 видов, 5 видов на сид чата общим набором видов, локальные непустые значения + NLP-обновление `style`/`topic`/`emojiVibe` в тех же слотах, валидность схемы и scrub при `hideNames` | `web/test/nlp.test.ts`, `mechanics.new.test.ts`, `schema.conformance.test.ts` (`applyNlpToDeck` поверх `buildDeck` валиден по `deck.schema.json` при всех тумблерах `hideNames`/`hideDates`) | пройдено локально (unit) |
| Explore: оглавление под-слайдов, переход `goTo` по `(index, subIndex)` с clamp и паузой загадки, `resumeAutoplay` без прыжка слайда и с сохранением паузы загадки | `web/test/schema.conformance.test.ts` (3 теста навигации) | пройдено локально |
| `s21` опечатка года + чекбокс `#verify-hide-typo` на экране проверки | `web/test/schema.conformance.test.ts` (`s21` есть/скрыт и валиден по схеме), `verify.test.ts` (дефолтный `VerifiedSettings` неизменен) | пройдено локально (unit; отдельного клика по `#verify-hide-typo` в Playwright нет) |
| Функциональная разметка (#52, #57): DOM-разметка всех 8 типов слайдов и всех полей рубрик без визуального оформления, PNG на нейтральном canvas; `hideNames`, навигация, звук, PNG, ссылки работают | `e2e/smoke.spec.ts`, `e2e/shell.spec.ts`, `e2e/deck-visibility.spec.ts`, `e2e/upload.spec.ts` (25/25), `mechanics.new.test.ts` (все поля `SlideDom`), `pnpm run test:release` (нет заглушек), `check-csp.mjs` (3/3) | пройдено локально в Chromium; внешнее оформление — следующая отдельная задача владельца |
| Серверная сборка Docker (`server/Dockerfile` с весами и `model_heads.json`, root `Dockerfile` Caddy) | статическая сверка путей манифестов (`thymos/`, `system1/`), `model_heads.json`, `.dockerignore`, `MODELS_DIR` и UID 10001 (чтение весов) | не запускалось: Docker CLI 29.6.1 установлен, но Docker Desktop daemon не запущен (`docker info` падает с отсутствием pipe); собирать/запускать Docker daemon без просьбы владельца не стали |
