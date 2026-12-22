# Telegram Wrapped 2026

Статический сайт: из `result.json` Telegram Desktop строит «итоги года» чата — колоду слайдов с процедурным фоном и музыкой, PNG и ссылку на 7 дней. Релиз 31.12.2026, заморозка кода 28.12.2026.

## Документы

Приоритет при конфликте сверху вниз: `docs/BUILD_SPEC.md` → `docs/CATEGORIES_SPEC.md` → `docs/YOY_COMPARISON_SPEC.md` → `docs/FINAL_PLAN.md` → `docs/REPORT.md`.

- `AGENTS.md` — правила работы и отчёта.
- `docs/DECISIONS.md` — решения владельца и рабочие договорённости.
- `START_PROMPT.md` — пошаговый старт проекта.
- `docs/spikes/` — отчёт L0-спайков и инструкции владельцу по S1–S3.
- `TRACEABILITY.md` — ID критерия → проверка → статус.

## Требования

- Node.js 26 LTS (проверено на v26.13.0)
- pnpm 12.30.1 (`packageManager` в `package.json`)
- Python 3.11+ и uv 0.12.5
- `pnpm-workspace.yaml` задаёт `minimumReleaseAge: 4320` (3 дня), `trustPolicy: no-downgrade`, `strictDepBuilds: true`, `blockExoticSubdeps: true` — не ослаблять.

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
| `pnpm test:e2e` | Playwright (нужны установленные браузеры: `pnpm exec playwright install chromium`) |
| `pnpm fixtures` | синтетические экспорты в `fixtures/synthetic/` |
| `pnpm fixture:100mb` | синтетический экспорт ~100 MiB в `fixtures/synthetic/100mb/` (в git не попадает) |
| `pnpm bench:parse` | замер парсера на 100 MiB (или путь к файлу аргументом; `--passes` — оба прохода) |
| `pnpm bench:browser` | замер в Chromium всей цепочки «файл → готовая колода» (20 и 100 MiB) |
| `pnpm fixtures -- --million` | дополнительно фикстура на 1 млн слов (в git не попадает) |
| `pnpm audit` | аудит зависимостей |
| `cd server && uv run pytest` | тесты сервера |

## Структура

```
web/        Vite + TypeScript + Preact, canvas, WebGL, Web Worker (L1+)
server/     FastAPI: конфиг флагов; дальше Deezer-прокси, ссылки, tone
contracts/  TS-типы, JSON Schema, пороги категорий (contracts/config/thresholds.json)
fixtures/   детерминированный генератор синтетических экспортов
docs/       спецификации и отчёты спайков
scripts/    dev, гейт размера, замер 1 млн слов
```

## Приватность и серверные опции

- Статистика, главы, зеркало, психотип и уклон считаются на устройстве; текст чата не покидает устройство без явного согласия.
- Единственный путь текста на сервер — `POST /api/tone` после обезличивания и только при включённом флаге `serverNlp`.
- Deezer используется через собственный прокси без ключа; превью не сохраняются ни на сервере, ни в IndexedDB/Cache API. Флаг `soundtrack` выключает поиск и превью на сервере, флаг `links` — ссылки.
- Реальные переписки запрещено класть в git, тесты, логи и промпты субагентам. В репозитории только синтетика из `fixtures/`.

## Лицензия и Deezer

Код проекта не покрывает контент Deezer: условия Deezer ограничивают воспроизведение вне виджета и локальные копии; за деплой и соблюдение условий в своей юрисдикции отвечает тот, кто разворачивает проект. Подробности — `docs/BUILD_SPEC.md` §10 и `docs/FINAL_PLAN.md` §1.4.

## Шрифт

Используется self-host Onest (лицензия OFL 1.1, `web/public/fonts/OFL-Onest.txt`), variable subset woff2 с кириллицей, латиницей и пунктуацией — `web/public/fonts/onest-subset.woff2` (25.4 KB). Перед рендером canvas и экспортом PNG вызывается `ensureFontsLoaded()`.

## L0: модели и спайки

- Веса Thymos скачиваются с проверкой SHA-256: `cd server && uv run python scripts/download_thymos.py` (каталог `models/` в git не попадает).
- Результаты S4 и замера 1 млн слов — `docs/spikes/L0_RESULTS.md`.
- Что нужно сделать владельцу для S1–S3 — `docs/spikes/S1-S3_INSTRUCTIONS.md`.
