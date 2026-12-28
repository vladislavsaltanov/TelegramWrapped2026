# Telegram Wrapped 2026

Сайт (SPA + API для звука, ссылок и опционального серверного NLP): из `result.json` Telegram Desktop строит «итоги года» чата — колоду слайдов с музыкой, PNG и ссылку на 7 дней. Релиз 31.12.2026, заморозка кода 30.12.2026 (сдвинута с 28.12 по #58). Сейчас интерфейс — временная функциональная разметка, выводящая все данные рубрик; механики рубрик (включая скретч-раскрытия) работают, внешнее оформление появится позже отдельной задачей.

## Документы

Приоритет при конфликте сверху вниз: `docs/BUILD_SPEC.md` → `docs/CATEGORIES_SPEC.md` → `docs/YOY_COMPARISON_SPEC.md` → `docs/FINAL_PLAN.md` → `docs/REPORT.md`.

- `AGENTS.md` — правила работы и отчёта.
- `docs/DECISIONS.md` — решения владельца и рабочие договорённости.
- `docs/spikes/` — отчёт L0-спайков и инструкции владельцу по S1–S3.
- `TRACEABILITY.md` — ID критерия → проверка → статус.

## Требования

- Node.js 26 LTS (`engines.node >= 26` в `package.json`, в Dockerfile `node:26.15.1`; локальные проверки в сессии 28.12 запускались также на Node v22.23.4 с предупреждением pnpm по engine — все гейты прошли, целевая версия остаётся 26)
- pnpm 12.30.1 (`packageManager` в `package.json`)
- Python 3.11+ и uv 0.12.5
- `pnpm-workspace.yaml` задаёт `minimumReleaseAge: 4320` (3 дня), `trustPolicy: no-downgrade`, `strictDepBuilds: true`, `blockExoticSubdeps: true` — не ослаблять. Для `tesseract.js` в `allowBuilds` стоит `false`: явно запрещает его рекламный `postinstall` (`opencollective`) — это усиление запрета скриптов, а не ослабление.

## Установка и запуск

```bash
pnpm install --frozen-lockfile
cd server && uv sync --frozen && cd ..
pnpm dev
```

`pnpm dev` поднимает Vite-клиент и FastAPI-сервер локально (по умолчанию `http://127.0.0.1:5173` и `http://127.0.0.1:8000`). Переменные окружения можно положить в `.env` по образцу `.env.example`; `FLAGS_PATH` указывает на файл флагов (образец — `flags.example.json`, сам `flags.json` в git не попадает).

## Команды

| Команда | Что делает |
|---|---|
| `pnpm dev` | клиент и сервер локально |
| `pnpm check` | typecheck, Biome, Vitest, build, гейт initial JS ≤ 150 KB gzip |
| `pnpm test:e2e` | Playwright (нужны установленные браузеры: `pnpm exec playwright install chromium`); перед сборкой автоматически запускает `ocr:assets` |
| `pnpm ocr:assets` | подготовка self-host файлов OCR в `web/public/tesseract` и `web/public/tessdata` (копируются из `node_modules` и скачиваются по SHA-256, в git не попадают) |
| `pnpm fixtures` | синтетические экспорты в `fixtures/synthetic/` |
| `pnpm fixture:100mb` | синтетический экспорт ~100 MiB в `fixtures/synthetic/100mb/` (в git не попадает) |
| `pnpm bench:parse` | замер парсера на 100 MiB (или путь к файлу аргументом; `--passes` — оба прохода) |
| `pnpm bench:browser` | замер в Chromium всей цепочки «файл → готовая колода» (20 и 100 MiB) |
| `pnpm fixtures -- --million` | дополнительно фикстура на 1 млн слов (в git не попадает) |
| `pnpm audit` | аудит зависимостей |
| `cd server && uv run pytest` | тесты сервера |

## Структура

```
web/        Vite + TypeScript + Preact, canvas (PNG, скретч), Web Worker, System 1 клиент (`web/src/nlp/`)
server/     FastAPI: флаги, Deezer-прокси, E2E-ссылки, FIFO-очередь ИИ (`/api/ai/jobs`) с Thymos + MiniLM ONNX
contracts/  TS-типы, JSON Schema, пороги категорий (contracts/config/thresholds.json)
fixtures/   детерминированный генератор синтетических экспортов
docs/       спецификации и отчёты спайков
scripts/    dev, гейт размера, замер 1 млн слов
```

## Приватность и серверные опции

- Базовая статистика, главы, оси психотипа и базовое зеркало считаются на устройстве. Текст чата не покидает устройство без явного согласия пользователя на экране согласия.
- Единственный путь текста на сервер — очередь **`POST /api/ai/jobs`** после локального обезличивания (имена/склонения → `[участник]`, почта, ссылки, телефоны, гео вырезаются локально) и только при включённом флаге `serverNlp` (по умолчанию `false` в `flags.json`). Неочередного `/api/tone` на сервере нет.
- **Строгая FIFO-очередь:** одна задача пользователя выполняется целиком на сервере, не перемешиваясь с чужими; новая задача стартует только при свободном воркере и нагрузке CPU и RAM ниже порога (дефолт 85%, иначе ждёт с причиной `cpu_load`/`ram_load`/`busy`). Тексты живут только в RAM, затираются после микробатчей и при терминальном статусе, не логируются (access-лог `/api` и логи `httpx2` выключены/приглушены) и не пишутся в SQLite.
- **Ключ авторов только у отправителя:** сопоставление автора передаётся как `author` — токен AES-256-GCM с неэкспортируемым `CryptoKey` в памяти вкладки и AAD `batchId:i`; сервер только эхом возвращает токен. Клиент расшифровывает своим ключом и проверяет соответствие локальному автору.
- **Досчёт после перезагрузки и стирание:** пока анализ не закончен, обезличенные оставшиеся окна лежат в IndexedDB (`tgwrapped-nlp`, TTL 7 дней), чтобы после reload досчитать остаток новым ключом без повторного выбора файла. По завершении тексты окон стираются сразу (остаются только агрегаты). «Отменить» и «Удалить данные анализа» запрещают автовозобновление после reload.
- Deezer используется через собственный прокси без ключа; превью не сохраняются ни на сервере, ни в IndexedDB/Cache API. Флаг `soundtrack` выключает поиск и превью на сервере, флаг `links` — ссылки.

### Серверный System 1 NLP локально

1. Скачать веса с проверкой SHA-256 (в `models/`, вне git):
   `python server/scripts/download_system1.py` (нужен `python` из системы или `uv run --no-project python ...` — скрипт использует только stdlib).
2. Воспроизвести/проверить головы kNN: `cd server && uv run python scripts/train_tilt_head.py` (пишет `server/model_heads.json` и печатает метрики на held-out).
3. Включить `"serverNlp": true` в локальном `flags.json` (`FLAGS_PATH` — путь к нему) и перезапустить `pnpm dev`.
4. В Docker builder веса скачиваются автоматически (`server/Dockerfile`), в рантайме сеть для загрузки моделей не нужна. **VPS обязан иметь x86_64 с AVX2** (`quint8_avx2` MiniLM) и ≥2 ГБ свободной RAM для процесса с двумя ONNX-сессиями (RSS замерен ~0,85 ГБ).

## OCR скриншотов треков (локально)

- Движок — `tesseract.js@7.0.0` (`rus` + `eng`), подключён по решению владельца #58. Пакет подгружается динамически (`import("tesseract.js")`) только при нажатии «Распознать текст на устройстве» — в initial JS его нет.
- `node scripts/prepare-ocr-assets.mjs` копирует `worker.min.js` и LSTM WASM-ядра из `node_modules` в `web/public/tesseract/` и скачивает официальные `rus.traineddata`/`eng.traineddata` из `tessdata_fast` (зафиксированный коммит, проверка SHA-256 распакованных данных в `scripts/ocr-assets-manifest.json`) в `web/public/tessdata/*.traineddata.gz`. Обе папки в `.gitignore` и `.dockerignore`. В Docker-сборке скрипт запускается слоем builder до `vite build`. Локально после `pnpm install` выполни `pnpm ocr:assets` (для `test:e2e` это делается автоматически).
- Картинки читаются локально (`FileReader` → память браузера) и **никогда не отправляются в сеть**; IndexedDB-кэш языковых файлов выключен (`cacheMethod: "none"`). CSP не менялась (`wasm-unsafe-eval` и `worker-src 'self' blob:` уже были). Перед любыми поисковыми запросами пользователь видит редактируемый список распознанных строк и сам нажимает «Найти выбранные в Deezer»; в колоду попадает не больше 10 выбранных треков.

## Лицензия и Deezer

Код проекта не покрывает контент Deezer: условия Deezer ограничивают воспроизведение вне виджета и локальные копии; за деплой и соблюдение условий в своей юрисдикции отвечает тот, кто разворачивает проект. Подробности — `docs/BUILD_SPEC.md` §10 и `docs/FINAL_PLAN.md` §9.2.

## Шрифт

Используется self-host Onest (лицензия OFL 1.1, `web/public/fonts/OFL-Onest.txt`), variable subset woff2 с кириллицей, латиницей и пунктуацией — `web/public/fonts/onest-subset.woff2` (25.4 KB). Перед рендером canvas и экспортом PNG вызывается `ensureFontsLoaded()`.

## Модели и спайки

- Веса Thymos отдельно скачиваются `cd server && uv run python scripts/download_thymos.py`, обе модели System 1 вместе — `python server/scripts/download_system1.py` (каталог `models/` в git не попадает).
- Результаты S4 и замера 1 млн слов — `docs/spikes/L0_RESULTS.md`; выбор и замеры System 1 (Thymos + MiniLM, kNN-голова уклона) — `docs/spikes/S5_SYSTEM1_RESULTS.md`.
- Что нужно сделать владельцу для S1–S3 — `docs/spikes/S1-S3_INSTRUCTIONS.md` (S3 нужен также для решения по OCR: критерий ≥10 валидных треков не проверен, OCR не реализован).
