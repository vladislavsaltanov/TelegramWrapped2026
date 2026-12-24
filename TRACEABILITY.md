# TRACEABILITY

Статусы: `не начато` → `в работе` → `пройдено` / `перенесено владельцем`.
На L0 ни один критерий приёмки слоёв L1–L5 не закрывается; таблица заведена заранее.

## L0 — готовность основы

| Проверка | Как проверяется | Статус |
|---|---|---|
| Чистый clone → `pnpm install --frozen-lockfile && pnpm check` | CI job `web`, локальный прогон | пройдено локально (22.12.2026) |
| `cd server && uv run pytest` | CI job `server`, локальный прогон | пройдено локально (22.12.2026) |
| Гейт initial JS ≤ 150 KB gzip | `scripts/check-size.mjs` в `pnpm check` | пройдено (6.0 KB gzip на заглушке) |
| CI: frozen lockfile, check, pytest, `pnpm audit`, actions по SHA, `permissions: contents: read` | `.github/workflows/ci.yml` | создано; не запускалось на GitHub |

## L1 — ядро (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A1.1 | Фикстуры single, full, split парсятся; неизвестные поля не ломают разбор | Vitest: парсер + `fixtures/synthetic/` | в работе: single/full/text-array в Worker (`web/test/parser.test.ts`); split — нет |
| A1.2 | Файл 100 MiB обрабатывается в Worker, интерфейс отзывчив; замер памяти записан | Playwright/ручной замер | в работе: `scripts/bench-browser.mjs` до появления колоды — 20 MiB: 3.0–3.5 с / peak RSS 0.36–0.45 GB; 100 MiB: 12.6–15.3 с / peak RSS 0.55–0.56 GB; после инициализации колоды (WebGL + аудио-сервис Chromium) final RSS 0.56 GB (20 MiB) / 0.63 GB (100 MiB). Цели: 20 MiB ≤5 с — достигнута, 100 MiB ≤30 с — достигнута, peak ≤500 MB — снята владельцем, принято 0.56 GB (DECISIONS #33); pass2 в браузерной цепочке не используется |
| A1.3 | Формулы метрик покрыты тестами, включая часовые пояса и переход на летнее время | Vitest | в работе: dayKey по TZ; DST и полные формулы — нет |
| A1.4 | Для group, DM, solo строится своя колода; при малой выборке слайд скрыт | Vitest + фикстуры | в работе: пролог для group; DM/solo/скрытие — нет |
| A1.5 | PNG совпадает с экраном; скрытые имена отсутствуют в экспорте | Playwright golden PNG + проверка payload | в работе: PNG 1080×1920 из `renderSlide` на Onest (`e2e/upload.spec.ts`), экспорт с hideNames проверен; скрытые имена в слайдах/чекпоинте — `web/test/verify.wiring.test.ts`; golden PNG — нет |
| A1.6 | Перезагрузка вкладки не теряет посчитанный результат | Playwright | в работе: restore prompt после reload (`e2e/upload.spec.ts`); checkpoint без текста сообщений и без скрытых имён — `web/test/verify.wiring.test.ts` |
| A1.7 | Управление с клавиатуры; текст слайда доступен скринридеру; reduced motion работает | Playwright + ручная проверка | в работе: скрытое DOM-зеркало, клавиатура/тап-зоны/свайпы/пауза (`e2e/upload.spec.ts`); reduced motion — unit-тесты |
| A1.8 | Тесты C1–C10 из CATEGORIES_SPEC зелёные | Vitest | в работе: контентные тесты колоды на topics/spike/night (`web/test/deck.content.test.ts`); полный набор C1–C10 — нет |
| A1.9 | После закрытия вкладки на этапах «статистика» и «треки» всё восстанавливается | Playwright | в работе: «статистика» восстанавливается (`e2e/upload.spec.ts`); «треки» (префетч) не сохраняются по спеке; экран проверки и главы в checkpoint сохраняются |
| A1.10 | Колода проверена на узком телефоне (360 px) и на широком экране | Playwright viewport + ручная проверка | не начато (L1) |

## L2 — саундтрек (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A2.1 | Следующий трек скачан до границы сегмента (тест с замедленной сетью) | Vitest/Playwright | в работе: префетч 1–2 треков и 2 воркера — unit `web/test/soundtrack.controller.test.ts`; e2e поиск/track через mock API (`e2e/upload.spec.ts`); замедленная сеть в браузере — нет |
| A2.2 | Пауза останавливает и звук, и слайды | Playwright | пройдено: unit pause/resume + e2e pause чипа и колоды (`e2e/upload.spec.ts`) |
| A2.3 | Выключение флага останавливает музыку Deezer не позже границы сегмента | Vitest/Playwright | в работе: unit-тест `soundtrack.controller.test.ts`; сервер `soundtrack=false` — pytest; реальный сервер в браузере — нет |
| A2.4 | Ошибка трека не даёт тишины и не ломает колоду | Vitest | пройдено: unit-тесты fallback blob→direct→default и `soundtrack=false` → default |

## L3 — сервер и ссылки (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A3.1 | На сервере только шифротекст; ключ не появляется ни в запросах, ни в логах | pytest + проверка логов | пройдено: `server/tests/test_links.py` (raw ciphertext, hash токена, нет ciphertext/token в логах), `web/test/link.crypto.test.ts`, `web/test/link.client.test.ts` (ключ только в `#fragment`, не в запросах) |
| A3.2 | Через 7 дней запись удаляется (тест с подменой времени) | pytest | пройдено: `test_ttl_expiry_missing_and_expired_are_indistinguishable` |
| A3.3 | Чужой или неверный payload отклоняется без исполнения кода | pytest + Vitest | пройдено: `test_link_id_shape_validation`, `web/test/link.crypto.test.ts` (tamper/wrong key/version/gzip bomb), `web/test/link.client.test.ts` (validateLinkPayload) |
| A3.4 | Превью ссылки показывается в Telegram | ручная проверка | не проверено: статические OG-теги и `web/public/og.png` 1200×630 добавлены, нужна публикация HTTPS и проверка в Telegram |

## L4 — эмоции на сервере (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A4.1 | Без согласия ни один текст не уходит с устройства (проверка по сети) | Playwright network log | перенесено владельцем: L4 отложен (DECISIONS #34), выборка текста не хранится в IndexedDB |
| A4.2 | Тест обезличивания на телефонах, email, ссылках, именах участников | Vitest | перенесено владельцем: L4 отложен (DECISIONS #34) |
| A4.3 | Уникальная метка из сообщения не находится в логах и файлах сервера | pytest canary | перенесено владельцем: L4 отложен (DECISIONS #34) |
| A4.4 | Прерванный анализ продолжается с последнего батча | Vitest/Playwright | перенесено владельцем: L4 отложен (DECISIONS #34) |

## L5 — расширения (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| A5.1 | T1–T13 из YOY_COMPARISON_SPEC зелёные | Vitest | пройдено: `web/test/yoy.test.ts` (T1–T13 + интеграция в `buildDeck`/payload) |
| A5.2 | OCR: картинки не уходят в сеть; перед дорожкой есть экран проверки | Playwright network log + ручная проверка | не начато (отложено: OCR не начинали по решению владельца) |

## Релиз (BUILD_SPEC §9)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| R1 | Матрица: iPhone Safari, Android Chrome, desktop Chrome/Firefox/Safari, Telegram iOS/Android — загрузка, звук, свайпы, PNG, ссылка | ручная проверка на устройствах | не начато |
| R2 | README: локальная обработка и серверные опции, Deezer не покрыт лицензией кода, за деплой отвечает тот, кто разворачивает | README | выполнено в L0 |
| R3 | Все строки TRACEABILITY.md: пройдено или явно перенесено владельцем | эта таблица | не начато |

## Категории (CATEGORIES_SPEC §12)

| ID | Критерий | Проверка | Статус |
|---|---|---|---|
| C1 | Фикстура с двумя сменами тем даёт границы глав там, где заложено (±2 недели) | Vitest на `fixtures/synthetic/topics` | не начато (L1) |
| C2 | Ровный чат даёт равные части, а не случайные главы | Vitest на `fixtures/synthetic/group` | не начато (L1) |
| C3 | Всплеск находится; в ровном чате работает запасной вариант | Vitest на `fixtures/synthetic/spike` | не начато (L1) |
| C4 | «Первый» определяется верно; слово с самого начала периода в загадку не берётся | Vitest | не начато (L1) |
| C5 | Мало данных: загадка заменяется рекордом, пустых карточек нет | Vitest | не начато (L1) |
| C6 | Пауза загадки останавливает музыку и слайды; раскрытие по тапу и по таймеру | Playwright | не начато (L1) |
| C7 | Уклоны на размеченной фикстуре; шутка со словом «работа» не делает разговор рабочим | Vitest | не начато (L1) |
| C8 | Скрытые имена: нет имён в названиях глав, словах, payload и зеркале | Vitest | в работе: scrub слайдов/настроек/чекпоинта и e2e DOM/ARIA/IndexedDB (`web/test/verify.wiring.test.ts`, `e2e/upload.spec.ts`); payload-тесты — `contracts/test/privacy.test.ts` |
| C9 | 1 млн слов обрабатывается в Worker без зависания интерфейса; замер на телефоне записан | Playwright/ручной замер | не начато (L1); серверный замер L0 — `docs/spikes/L0_RESULTS.md` |
| C10 | Участник с <20 сообщениями не получает карточку | Vitest | не начато (L1) |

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

## Редизайн шага 2 (2026-12-24)

| Критерий | Проверка | Статус |
|---|---|---|
| Тёплая палитра, 2 акцента на слайд (соседи различаются), переходы по типу слайда (`zoom/wipe/impact/circle/rise`), reduced motion | `web/test/design.test.ts`, `e2e/redesign.spec.ts`, скриншоты `docs/screenshots/step2-*` | пройдено в headless Chromium 1440×900 и 390×844; другие браузеры и устройства — нет |
| Все 10 слайдов и общий просмотр ссылки на DOM-плеере; PNG из canvas в той же палитре; начальный JS ≤150 KB gzip | `e2e/redesign.spec.ts`, `scripts/check-csp.mjs`, `web/test/render.test.ts`, `pnpm check` | пройдено на синтетике |
| Демо личного чата (DM): 10×30 с, 2 варианта в загадках, pairWords/pairRoles; кнопки демо с фоном | `web/test/demo.deck.test.ts`, `web/test/format.test.ts`, `e2e/redesign.spec.ts` | пройдено |
| Lanyard ленивый, без three.js; fallback на узких экранах / reduced motion | e2e `redesign.spec.ts`, отдельный чанк `Lanyard-*.js`, `pnpm check` | пройдено; нужен ли реальный three.js-Lanyard — вопрос владельцу |
| Карточки только на слайде «Награждение»; без ALL-CAPS киккеров, цветных свечений, сиреневых фонов и «·»-цепочек (анти-ИИ-аудит design-bench/impeccable); DM: сплит баланса, мозаики пары, слова пары | `web/src/ui/deck/SlideDom.tsx`, `web/src/ui/deck/slides.css`, `web/src/ui/theme.ts`, `web/src/styles.css`, `web/src/ui/deck/DeckBackdrop.tsx`, e2e `redesign.spec.ts`, скриншоты `docs/screenshots/step2-*` | пройдено в Chromium desktop/mobile; PNG-рендер переведён на тёплую палитру (`render.test.ts`), реальные устройства — нет |
