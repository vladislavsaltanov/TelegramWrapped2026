# Deep Research: веб-аналог Spotify Wrapped для JSON-экспорта чата Telegram

Дата исследования: **2026-12-13**. Язык: русский, технические термины и названия API — на английском.
Код приложения не пишется: архитектура, формулы, псевдокод.

> **Метод и инструменты (честно).** Exa отдельным MCP-инструментом в этом окружении не нашёлся: поиск по каталогу инструментов (`namespace:"exa"`) во всех сессиях вернул 0 релевантных инструментов. Использованы `websearch` + `webfetch` первоисточников, живые пробы API (Deezer) и Context7 через Code Mode (`resolve-library-id` → `query-docs`): Transformers.js, ONNX Runtime, stream-json/`@streamparser/json`, PixiJS, Three.js, BullMQ, Vite, deezer-python (официального Deezer в Context7 нет), html-to-image/html2canvas. Браузерные инструменты (`tools.browser.*`) в сессиях агентов не были присоединены — браузерная проверка заменена webfetch-пробами, это ограничение зафиксировано там, где влияет на выводы.
>
> **Предупреждение о числах.** Всё, что не измерено источниками, помечено «оценка под нагрузочный тест» или «не подтверждено». Придуманные числа не выдаются за факты.

---

## 1. Executive summary: рекомендуемый MVP в 7 тезисах

1. **Локальное ядро — всегда, сервер — опция.** Детерминированная статистика по экспорту считается в браузере (Web Worker, потоковый парсер), мгновенно и без отправки файла куда-либо. Серверный NLP — только явный opt-in поверх готовой локальной колоды: пока джоб ждёт в очереди, пользователь уже видит Wrapped.
2. **Один canvas-рендер слайда — единственный источник правды.** Слайд рисуется функцией `renderSlide(ctx, data, assets, t)` в координатах 1080×1920; live-preview — тот же canvas, уменьшенный CSS; экспорт PNG — тот же рендер в offscreen с фиксированным `t`. DOM-screenshot (html-to-image/html2canvas) — только fallback, не основной путь: у него теряются WebGL, падают на `oklch`, ломаются на чужих картинках без CORS.
3. **Фон — raw WebGL одним fullscreen-шейдером** (value-noise FBM + domain warp), seed и палитра — из данных чата (хэш чата/пользователя, активность по часам), с лестницей деградации: animated WebGL → статичный кадр того же шейдера → CSS-градиенты той же палитры. PixiJS/Three.js/p5 одной плоскости не нужны (61–396 KB gzip против 0).
4. **Адаптив — одна колода, два режима просмотра.** Мобильный 9:16 (свайпы, тап-зоны) и десктопная широкая сцена (клавиатура, колесо, сетка-обзор) — одни компоненты слайдов, перекомпоновка через container queries; позиция слайда живёт в JS-индексе и не теряется при rotate/resize. Канонический экспорт — всегда 1080×1920; отдельный 1920×1080 в MVP не делаем (это режим просмотра, а не экспорта).
5. **NLP «System 1» — гибрид без тяжёлой LLM.** Классика (TF-IDF/log-odds, char n-grams, эмодзи-лексикон, эвристический language ID) работает локально и объясняет каждый слайд. Маленькие ONNX-модели (sentiment/emotions/embeddings) — опциональное обогащение по сэмплу из ~500–1000 сообщений, с честной маркировкой «по выборке» и деградацией до лексикона. Готовых RU-моделей с ONNX почти нет — это работа на этапе реализации, а не «подключил и поехало» (см. §5).
6. **Сервер спроектирован под неизтекание, а не под маркетинг.** Виртуальная очередь без файла: клиент сначала спрашивает слот метаданными, файл уходит только когда слот активен; воркер получает зашифрованный staging на минуты, парсит потоково в память, сразу после парсинга уничтожает сырой файл и ключ, хранит только aggregates-JSON с TTL и per-job ключами. Очередь деградирует в честный 429 + Retry-After **до** загрузки, а не в падение. Полная честность: root-оператор plain-VPS в момент обработки видит plaintext — это остаточный риск, а не «полностью безопасно» (см. §9).
7. **🔴 Блокер до разработки: Deezer.** Технически интеграция готова (прокси, CDN-обложки с CORS `*`, поле `preview` с TTL ~900 c — проверено вживую 2026-12-13), но свежие **Deezer Terms of Use от 2026-10-27** запрещают то, что буквально делает фича «свои треки в топ на слайдах»: комбинацию с визуальным контентом, аудио вне Widget, отдельную базу/локальные копии контента, коммерческое использование без одобрения. **До первого дня разработки нужно решение владельца продукта**: запрашивать одобрение Deezer и/или выпускать MVP в metadata-only режиме (поиск + ссылка на deezer.com, без своего `<audio>` и без обложек в PNG). Это не отменяет стек Deezer, но определяет форму фичи. Детали — §7.

---

## 2. Spotify Wrapped 2026 по слайдам + соответствие слайдам Telegram-чата

### 2.1 Статус 2026: опубликован; порядок слайдов не подтверждён

Wrapped 2026 **опубликован 2026-12-02** (первоисточники Spotify newsroom, доступ 2026-12-13). Период данных: **1 Jan – 15 Nov 2026**; eligibility: ≥30 уникальных треков >30 сек вне Private Mode + ≥5 артистов. В 2025 с Wrapped взаимодействовали >300 млн человек (заявление Spotify).

**Важная оговорка:** Spotify не публикует канонический пронумерованный порядок слайдов внутри приложения. Публикуется группировка «What's new» / «Your favorites, refreshed» в анонсе. Имена файлов media kit намекают на нумерацию эпизодов, но полной официальной последовательности нет. Поэтому ниже порядок — **как в анонсе**, а не выдуманная in-app очерёдность. Точный порядок: *не подтверждено*; проверка — только ручной проход собственного Wrapped в приложении.

**What's new (2026):** Intro Track (первая песня года); **Sound Status** — 1 из 6 «отношений с музыкой» по возвратам, скипам, новым артистам, сейвам, пересечению жанров/языков (иллюстрации Karan Singh, 18+); **Top Playlists**; **Listening Place** — атмосфера/локация (25 вариантов, реальные фото команды Spotify); **Your Year as a Book** — название книги по темам года; **Top Artist Trading Cards** (первое прослушивание, самый прослушанный трек, Listening Power 1–1000, перцентиль среди слушателей артиста); **Audio Twin** — анонимный мэтч со слушателем из другой страны (18+); **Time Machine** — эволюция вкуса по прошлым годам.

**Your favorites, refreshed (2026):** Listening Age 2.0 (угадай изменение → reveal); Top 5 Genres (тап по жанру = «его звук»); Top Song Journey (top-3: число прослушиваний, когда открыл); Top Album Crate; Audiobooks Summary (число аудиокниг и страниц); **Wrapped Party** (2-й год; больше не требует синхронности — старт с готовыми, у остальных 24 часа; поп-квиз, reveal Listening Age, superlatives с charms).

**Listening Receipts — не слайд, а оверлей детализации** (главная новинка методологии 2026): в stories топов иконка → топ до 20 позиций + month-by-month breakdown. Методологии: Top Songs — по стримам; Podcasts — по минутам (≥60 мин, ≥3 эпизодов); Albums — стримы × равномерность по трекам; Playlists — стримы именно со страницы плейлиста.

**Финал и шеринг:** Wrapped Party доступен в конце опыта, на Home и в Wrapped hub; после Party — share card (минуты группы, superlatives, Listening Ages). Support: stories можно шарить, копировать ссылку, скачивать картинки; персональный плейлист Your Top Songs 2026.

Вывод-анализ (не факт Spotify): нарративная дуга 2026 = «rewind открытия → идентичность (Status/Age/Place) → доказательства цифрами (Receipts) → социальное зеркало (Twin/Party) → shareable артефакты».

### 2.2 Эволюция 2023–2025 (кратко)

- **2023:** Me in 2023 (1 из 12 listening-персонажей; полный список имён в текстовом извлечении официальной страницы дублируется — *не подтверждено*, на него не полагаться), Sound Town (>1300 мест), Top 5 Genres-«сэндвич» (высота слоёв = объём), Top 5 Artists (месяц пика), Artist Messages (видео), Wrapped feed на Home, первый браузерный доступ (spotify.com/wrapped), DJ ведёт опыт (только первая неделя), Blend.
- **2024:** Your Music Evolution (до 3 фаз года), Top Artist Reimagined (Longest Listening Streak, Top Listeners-перцентиль), Music Videos Playlist (Premium), Artist/Podcaster Clips, AI-слой (Wrapped AI Podcast на NotebookLM, AI DJ, AI Playlist), шеринг с индикацией top-100/20/5, интеграция TikTok.
- **2025:** классика (Minutes Listened — реальное время, не длина контента при 1.5x/2x; Top Songs/Artists/Genres/Podcasts) + Listening Age (гипотеза reminiscence bump: банда релизов, где слушал больше сверстников, → возраст 16–21 в те годы), Top Song Quiz, Top Albums (≥70% треков), Top Artist Sprint (позиции по месяцам), Fan Leaderboard, Clubs (1 из 6 по дескрипторам), Listening Archive (AI-сводки до 5 особых дней), первый Wrapped Party. **UX-прецедент 2025:** контроль скорости и возврат к конкретным моментам без перезапуска — для нас это оглавление глав/месяцев.
- Сквозной тренд: стабильное ядро «Minutes + Top-5», каждый год добавляется метафора идентичности, социальное растёт (скриншоты → Blend → TikTok → живой Party → асинхронный за 24 ч Party + Audio Twin), 2026 добавляет прозрачность методологии (Receipts). AI-пик — 2024–2025; отсутствие AI в анонсах 2026 — это отсутствие в анонсе, а не доказанное отсутствие в продукте.

### 2.3 Дизайн-язык

- **Шрифт:** текущий официальный — **Spotify Mix** (bespoke variable sans, Dinamo Typefaces, анонсирован 2024-05-22, заменил Circular). Роллаут начался с Latin-based scripts + Vietnamese — **кириллица первично Spotify не заявлена**. Вторичные инспекторы web-плеера (сен–окт 2026) видят семейства `SpotifyMixUI-Cyrl` / `SpotifyMixUITitle-Cyrl` и наследие `CircularSp-Cyrl` — это вторичные замеры, не анонс. Проверка: open.spotify.com в русской локали, DevTools `CSS.getPlatformFontsForNode` по кириллическим узлам. Spotify Mix проприетарный, публичной лицензии не найдено → нужен аналог.
- **Кириллические аналоги (свободные, OFL):** **Unbounded** (display, Latin+Cyrillic) для коротких заголовков/цифр + **Manrope** (geo/neo-grotesque, cyrillic subsets) или **Onest** (variable, Cyrillic) для текста. Нюанс: Type.Today (2024) критикует качество кириллицы Manrope и Inter — проверять на своих строках; Inter как основной кириллический дисплей не рекомендуем.
- **Палитры:** hex в первичных текстах не публикуется (*не подтверждено*; проверка — сэмплить media kit). 2026: bespoke-система от «глобуса» и топографических карт, fluid organic shapes; 2025: «reduced color palette», чёрно-белый мир + выборочные акценты, градиенты/текстуры «chaos and clarity»; 2024: dynamic high-energy, technicolor, мотив гиперлупов из цифр 2 и 4.
- **Формы/движение:** 2026 — *впервые* часть визуалов отвечает на аудио (формы движутся в BPM трека, пульсируют на даунбите — дизайн-директор Ellen Pai); 2025 — layered texture, analog+digital, scribbles/doodles/stickers, DIY mixtape. Слово «grain» официальным термином *не подтверждено*; duotone как названная техника в первичных источниках не встретилась.

### 2.4 Таблица соответствия: Wrapped → Telegram-чат

Аналоги ниже — проектные предложения. Принцип: у чата нет каталога и «стримов», поэтому прослушивания заменяются сообщениями, реакциями, реплаями, форвардами, медиа и временными метками; чужие тексты — только с opt-in/обезличиванием.

| Wrapped | Telegram-аналог | Обоснование |
|---|---|---|
| Intro Track (2026) | Первое сообщение периода | Тот же rewind-якорь |
| Minutes Listened | Объём: сообщений, слов, активных дней | В TG нет «времени прослушивания» |
| Sound Status (2026) | Chat Status участника: 6 статусов по паттернам участия | «How you listen» → «how you participate» |
| Listening Age 2.0 | Chat Age: угадать «годовой возраст» по сленгу/стикерам/реакциям | Сохраняет guess→reveal |
| Top 5 Genres | Top-5 тем чата (кластеры по словам/хештегам) | Жанр = категория контента |
| Top Song Journey (2026) | Тред года: первое появление → пик реакций → затухание | Единица, которую реально «реплейсят» |
| Top Artist Trading Cards (2026) | Trading Cards top-5 участников + «Chat Power» 1–1000 | Компактный shareable артефакт |
| Top Albums / Crate | Crate медиа: топ фото/видео/голосовых по реакциям | «Альбом целиком» ≈ медиагруппа целиком |
| Top Playlists (2026) | Часто пересматриваемые подборки: закрепы, ссылки, плейлисты треков | Честный аналог без выдумывания каталога |
| Top Podcasts/Audiobooks | Голосовые по суммарной длительности; нет данных — слайд опускается | Не выдумывать аудио-каталог |
| Listening Place (2026) | «Место чата»: атмосфера по часу/темам/эмодзи | Vibe по дескрипторам |
| Your Year as a Book (2026) | Год чата как книга: название + главы по месяцам | Суммировать год одной метафорой |
| Audio Twin (2026) | Chat Twin (opt-in обеих сторон) | Discovery-механика; без opt-in не делать |
| Time Machine (2026) | Год-к-году: участники, лексика, ритуалы | Эволюция вкуса → эволюция чата |
| Music Evolution / Clubs | Фазы чата по месяцам / роль участника | Фазы по дескрипторам и поведению |
| Clips | Opt-in голосовые/видеокружки от активных участников | Человеческое сообщение вместо статистики |
| Fan Leaderboard | Ранг внутри чата (только данный чат) | Глобальной популяции одного чата нет |
| Listening Receipts (2026) | Receipts-оверлей: top-20 + помесячная разбивка под каждым топом | Прозрачность «почему он в топе» |
| Wrapped Party (2025→2026) | Party в Telegram асинхронно за 24 ч: квиз «угадай автора», reveal Chat Age, superlatives | Spotify уже ушёл от синхронности; Telegram это умеет нативно |
| Sharing/Finale | PNG share-cards + финальная сводная карточка, переключатель приватности на карточку | Эволюция Spotify: скриншоты → встроенные cards → скачивание картинок |

Навигационный вывод из 2025: контроль скорости и переход к конкретным историям без перезапуска (меню глав) — в TG-версии оглавление месяцев/историй.

---

## 3. Схема Telegram JSON: поле → смысл → метрика → краевые случаи

Источник истины — не только официальная схема, но и dev-код сериализации Telegram Desktop (`export_output_json.cpp`): **официальная схема ≠ dev-код**. Ниже — минимально обязательный набор для MVP + optional pass-through. Полные таблицы полей (включая service-действия и редкие поля: poll, game, invoice, giveaway, passport) — в исходных заметках исследования B; здесь ключевые для Wrapped.

### 3.1 Конверт и чат

| Поле | Смысл | Метрика | Краевые случаи |
|---|---|---|---|
| Корень: full export — `chats.list[]`; single-chat — объект Chat в корне | При single-chat `result.json` — один Chat, не Result-обёртка | Единая точка входа: нормализовать оба в `(chat, messages)` | Стриминговый path зависит от варианта; вход также может быть папкой split-файлов (`messages.json`, `messages2.json`…) — паттерн prior art brrssm |
| `left_chats.list[]` | Чаты, которые пользователь покинул/забанен | Сегмент «left», не смешивать с активными | Тот же Chat shape |
| `personal_information.user_id` | ID владельца экспорта (в коде пишется bare number) | «Свои» сообщения: `from_id == "user"+user_id` | В single-chat может отсутствовать → «me» угадывать по частому `from_id` — *не подтверждено* как надёжный метод; проверка на сэмплах |
| `chat.id` (Integer, >32 бит) | ID чата | Ключ группировки | В JS надёжнее string-ключ (Number безопасен только до 2^53−1) |
| `chat.name` | Имя на момент экспорта | Подписи | Не ключ (переименование) |
| `chat.type` | enum: `saved_messages, replies, personal_chat, bot_chat, private_group, private_supergroup, public_supergroup, private_channel, public_channel` | Сегментация личные/группы/каналы/боты/Saved | `replies` — технический чат |
| `chat.messages[]` | Массив сообщений | Основной поток | В public group/channel — только сообщения самого запрашивающего |

### 3.2 Сообщение (core)

| Поле | Смысл | Метрика | Краевые случаи |
|---|---|---|---|
| `id` | ID внутри чата | Join ответов, дедупликация | Уникален только в паре с chat |
| `type` | `message` / `service`; в dev-коде также `unsupported` (`{id,type}`) | Фильтр: service вне текстовых метрик | `unsupported` парсер обязан пропускать, не падать |
| `action` (service) | Действие (join/pin/call/…) | Событийные метрики | Список action в dev-коде шире официальной схемы; неизвестные игнорировать |
| `date` (ISO8601 **без TZ**) / `date_unixtime` (String, unix sec) | Время сообщения; код пишет `QDateTime::fromSecsSinceEpoch(...).toString(Qt::ISODate)` без offset | **Метрики времени строить по `date_unixtime`** | `date` — локальное время машины экспортера; парсинг как UTC даст сдвиг |
| `from` / `from_id` (`user<N>`/`channel<N>`/`chat<N>`) | Имя на момент экспорта / стабильный ID | Leaderboard по `from_id`; доля своих | `from` может быть `null`; группировать только по `from_id`, `from` — display-fallback. **Определять «себя» по `from_id`, не по имени** |
| `edited` / `edited_unixtime` | Последнее редактирование | Доля отредактированных | Поле только если `edited != 0` |
| `reply_to_message_id` | ID, на который отвечают (тот же чат) | Reply-count, latency | Цель может отсутствовать (удалена/вне окна). В dev есть `reply_to_peer_id` для кросс-чат — в официальной схеме нет, поддерживать optional |
| `text` | String **или** массив строк+MessageEntity; plain-entities развёрнуты в строки; пустой → `""` | Длина, слова | **Нельзя предполагать string** — первый formatted ломает наивный парсер |
| `text_entities` | Всегда массив MessageEntity; пустой текст → `[]` | Единый путь извлечения текста | В официальной таблице только `type`+`text`, код добавляет поля по типу (§3.3) |
| `author` | Подпись автора поста в канале с signatures | Leaderboard подписанных авторов — отдельно от `from_id=channel…` | Не путать с user ID |
| `forwarded_from` (имя) / `forwarded_from_id` | Исходный отправитель форварда | Счётчик форварднутых | Исторически только имя (тёзки, может быть `null`); `forwarded_from_id` только с 2025-11-24 в dev |
| `via_bot` | Username бота (в коде с `@`) | Доля bot-assisted | Нормализовать префикс |
| `photo` / `file` / `thumbnail` (relative paths) | Медиа | Счётчики фото/документов | Путь может заменяться предупреждением при лимите/фильтрах экспорта; медиа может не входить в экспорт |
| `media_type` | `sticker, video_message, voice_message, animation, video_file, audio_file` | Разбивка медиа; стикеры отдельно | У фото `media_type` нет (только `photo`); у стикеров нет `mime_type` |
| `mime_type`, `duration_seconds`, `width`, `height`, `performer`, `title` | Метаданные медиа | Суммарные длительности voice/video; audio-лидерборды | `width/height` по схеме String, код пишет number — **принимать string\|number**; то же для `date_unixtime` |
| `reactions[]` — **в официальной схеме отсутствует**; есть в коде с 2024-09-30 (PR #28252) | `{type: emoji\|custom_emoji\|paid\|empty, count, emoji?, document_id?, recent?:[{from,from_id,date}]}` | Полученные реакции, top-emoji | Попадание в stable-релизы *не подтверждено* (проверка: смотреть тег нужной версии файла). `count` у recent-only может быть 0; в каналах обычно только count. Старые экспорты без поля → метрика unavailable, не 0 |
| `contact_information{…,phone_number}`, `location_information{latitude,longitude}`, `place_name`, `address` | Контакт / гео | Только счётчики шарингов | Телефоны и координаты в публичный Wrapped **не светить** |
| `poll{question,closed("true"/"false" String),total_voters,answers[]}` | Опрос | Создано опросов | `closed/chosen` — строки, не boolean |

### 3.3 MessageEntity

Типы по схеме: `unknown, mention, hashtag, bot_command, link, email, bold, italic, code, pre, plain, text_link, mention_name, phone, cashtag, underline, strikethrough, blockquote, bank_card, spoiler, custom_emoji` (+ dev-only `ton_address`). Доп. поля по типу из кода (в схеме не документированы): `mention_name.user_id`, `custom_emoji.document_id`, `pre.language`, `text_link.href`, `blockquote.collapsed`.
**Текст сообщения = конкатенация `text`-частей `text_entities`** (или элементов смешанного массива `text`).

### 3.4 Service-сообщения

Исключать из текстовых/отправительских метрик; `actor/actor_id` не считать автором текста. Поля: `members[]` (только имена — стабильно к user_id не линковать), `title/new_title`, `inviter`, `message_id` (pin), `duration_seconds/discard_reason` (звонки — минуты), `amount/currency` (платежи), `period` (TTL чата), giveaway-семейство, `photo` в service (edit_group_photo и т.п. — не фото-сообщение юзера). Dev-only additions (conference_call, todo_*, suggested_post_*, send_star_gift, …) — парсер обязан игнорировать неизвестные `action`.

### 3.5 Changelog формата 2023–2026 (по коммитам tdesktop dev; попадание в stable *не подтверждено*)

2023-06-16 stories; 2023-12-06 inline markup reply; 2024-04-12 `file_name` всегда; 2024-05-30 collapsible blockquotes; 2024-08-29 giveaway; **2024-09-30 reactions**; 2024-12-04 media spoiler; 2025-02-08 media sizes; **2025-11-24 `forwarded_from_id`**; 2026-07-10 rich messages (рекурсивная структура; текст оттуда не достаётся без отдельного ридера — помечать unsupported-text); 2026-09-23 TON entities; 2026-10-28 фиксы JSON-эскейпов (control chars, U+2028/29 — старые экспорты могут содержать невалидные места; стриминговый парсер не должен падать на всём файле из-за одного сообщения).

Dev-only media-поля: `photo_file_size/file_size/thumbnail_file_size/file_name/sticker_emoji/media_spoiler:true/contact_vcard_file_size/inline_bot_buttons/rich_message{…}`.

### 3.6 Краевые случаи (сводно)

- **Боты:** бот-отправитель — обычный `from_id=user<N>`; inline-бот — `via_bot`. Не исключать молча — помечать сегментом. Надёжного флага «это бот» в экспорте нет.
- **Анонимные админы:** поля `sender_via_chat` в Desktop-экспорте **нет** (поиск по dev-коду — 0). Пост «от имени чата» имеет `from_id` = сам чат (`channel<N>`/`chat<N>`), неотличим от сообщений канала. Группировать как chat-sender, личность не восстанавливать. Что попадёт в `author` для anonymous admin — *не подтверждено*; проверка: экспорт супергруппы с анонимным админом.
- **Каналы:** посты — `from_id=channel<N>`; в public channel/group экспорт содержит только свои сообщения запрашивающего.
- **Пустой text / медиа без текста:** метрики текста по `text_entities`, медиа — по `photo/file/media_type`; не падать.
- **Edited/forwarded:** см. таблицу; `forwarded_from` исторически без ID.
- **Время:** верить только `date_unixtime` (string → int). Бакетинг по месяцам/часам — в выбранной TZ пользователя (дефолт — TZ устройства; жёсткий UTC+3 как у TGWRDSKTP не повторять молча).

### 3.7 Стриминговый парсинг больших файлов

| Подход | Смысл | Память / статус |
|---|---|---|
| Наивный `JSON.parse(await file.text())` | Весь файл целиком | ~4× размера документа; 500 MB — OOM в большинстве вкладок Chrome. Не подходит |
| **`@streamparser/json` + `-whatwg`** | `file.stream().pipeThrough(new JSONParser({paths, keepStack:false}))`; в Worker — произвольный источник чанков | **`keepStack:false` обязателен** (иначе удерживаются эмиченные siblings — память растёт). npm v0.0.26 (2026-08-21), ~3.7M weekly. Для вложенного path `chats.list.*.messages.*` — *не подтверждено*, проверка фикстурой + замер RSS |
| `stream-json` (parser+pick+streamArray) | Node-паттерн, «file far bigger than RAM is fine» при потоковом потреблении | Дизайн — Node streams; браузерная работа *не подтверждена* (валидация бандлингом в Worker) |
| Ручной трекер скобок + `TextDecoder({stream:true})` | Полный контроль путей, чанки 4–8 MB слайсами в Worker | Нулевые зависимости; нужен fuzz на фикстурах |
| `clarinet` (SAX) | Объект сообщения собирать вручную | npm v0.12.6 (2023-08-24) — поддержка вялая |

Паттерн Worker: парсинг только в Web Worker; агрегаты батчами (100–500 записей) в main thread; `ArrayBuffer` transferable, не клонировать строку целиком. Агрегирующая память растёт как O(уникальных отправителей + чатов + ключей), а не O(файла), только если не накапливать сами сообщения.

Лимиты (осторожно): Chrome desktop — фиксированного опубликованного лимита heap не найдено (вторично 2–4 GB, *не подтверждено* как жёсткий). Safari iOS: WebKit-процесс под «soft» лимитом ~1.5 GB, выше — jetsam-kill с перезагрузкой страницы, исключение не бросается (WebKit bug 277848). Сервер: Cloudflare Workers 128 MB/isolate и CPU-лимит — буферизация тела целиком гарантированно убьёт воркер; Vercel Functions RAM/duration по тарифу; классический Node — по `--max-old-space-size`/RAM.

---

## 4. Каталог слайдов: формулы, входы, визуализация

### 4.0 Общие определения (применяются везде)

```
Период P        = выбранный интервал (MVP: весь экспорт выбранного чата;
                  если данные >13 месяцев — опциональный фильтр по году, дефолт: год с max сообщений.
                  Заголовки явно указывают период: «за всё время» / «в 2026 году»)
TZ              = TZ устройства пользователя (можно переключить); все бакеты — в ней
text(m)         = concat(e.text for e in m.text_entities)  # или элементы массива m.text
words_in(text)  = токены: lowercase, ё→е (опция), regex [letter|digit]{2,} по Unicode;
                  entity-типы link/text_link/phone/email из подсчёта слов исключаются
msg_ok(m)       = m.type == "message"   # service/unsupported исключены из всех текстовых метрик
me_id           = "user" + personal_information.user_id  # или угаданный частый from_id (single-chat)
display(from_id)= последнее встреченное m.from для этого from_id; fallback "Человек N" при маскировании
```

Минимальные пороги (анти-стыд и анти-шум): слайд/метрика по пользователю показывается при ≥20 его сообщений в периоде (паттерн prior art brrssm); при малой выборке участника слайд про него подавляется, а не показывает мусор.

### 4.1 Таблица каталога

| # | Слайд | Формула (ядро) | Входы | Мобильная 9:16 | Десктоп wide | Экспорт |
|---|---|---|---|---|---|---|
| 1 | Обложка | chat.name (или masked), P, total_messages | chat, messages | Гигантское число сообщений по центру | Число + мини-статистика вокруг | PNG ✓ |
| 2 | Intro Track: первое сообщение | argmin date_unixtime в P | messages | Дата + автор; текст — только opt-in quote | То же + контекст (день недели) | PNG ✓ (текст — по тумблеру) |
| 3 | Объём года | Σmsg, Σwords, Σchars, active_days, Σmedia | text, media_type | 4 крупных числа | Числа + спарклайн по месяцам | ✓ |
| 4 | Динамика по месяцам | bucket по YYYY-MM в TZ → count[msg\|words] | date_unixtime | Вертикальные бары | Бары + подписи + пик-месяц | ✓ |
| 5 | Хронотип / тепловая карта | матрица 7×24 count; night_share = msg[0..5]/total; peak_hour = argmax по часам | date_unixtime | Тепловая сетка 24×7 компактно | Полная сетка + ось часов | ✓ |
| 6 | Стрики и активные дни | active_days = #{даты с ≥1 msg}; longest_streak = max серия подряд календарных дней | даты в TZ | «Самый длинный стрик: N дней» + календарь месяца пика | Календарная сетка года | ✓ |
| 7 | Топ собеседников | group by from_id: count, share%; сортировка desc | from_id, from | Топ-5 барами | Топ-5 + остальные сворачиваемая таблица | ✓ |
| 8 | Trading Cards (top-5) | per user: first_msg, active_days, Σreactions_received, longest_msg, Chat Power (см. 4.2) | всё выше + reactions | Карточка одного за раз (свайп между топ-5) | Все 5 карточек сеткой | ✓ каждая карточка |
| 9 | Ответы и скорость | replied_to_count[target]; median_reply_latency; initiated_share | reply_to_message_id (+peer), date | «Чаще всего отвечали тебе: X (N)», медиана ответа | + распределение latency бакетами | ✓ |
| 10 | Самое длинное сообщение | argmax len(text) в символах (и отдельно в словах) | text | Длина + автор/дата; текст opt-in | То же | ✓ |
| 11 | Топ слов и фразы | freq(words) без стоп-слов; log-odds per user; bigrams freq≥5 | text_entities | Топ-10 слов «облаком»/списком | Топ-20 + per-user «коронные слова» | ✓ |
| 12 | Эмодзи и стикеры | grapheme-частоты (Extended_Pictographic); custom_emoji по document_id; sticker count | text, entities, media_type | Топ-эмодзи гигантскими глифами | Топ-10 + per-user | ✓ |
| 13 | Микс медиа | counts по photo/file/media_type; Σduration voice/video | media-поля | Донат | Донат + длительности | ✓ |
| 14 | Реакции | Σreactions.count по emoji; per-author Σreceived; avg на сообщение | reactions[] | Топ-эмодзи реакций | Таблица + paid/custom отдельно | ✓ (нет поля → unavailable) |
| 15 | Суперлативы | ранняя пташка / сова / самый редактируемый / самый длинный стрик / первый... каждый с порогом ≥20 msg | производные | Один суперлатив на экран | Сетка всех суперлативов | ✓ |
| 16 | Темы по времени (NLP-опция) | TF-IDF top-3 слов месяца vs глобал; hashtags/mentions из entities | text | Слово месяца крупным шрифтом | Таймлайн слов по месяцам | ✓ |
| 17 | Эмоциональный профиль (NLP-опция) | доли sentiment на сэмпле + размер сэмпла в подписи | сэмпл сообщений | Полосы долей, без ложной точности | То же + Receipts по месяцам | ✓ с пометкой о сэмпле |
| 18 | Свои треки в топе (Deezer) | ручные слоты пользователя (не статистика) | Deezer meta (§7) | Слоты с обложками* | Слоты сеткой* | ✓* (* — юридический гейт §7) |
| 19 | Финал / Receipts | сводка периода + мес. разбивки ключевых счётчиков + Share Preview | агрегаты | Финальная карточка | Финальная карточка + оглавление для пересмотра | ✓ |

### 4.2 Точные формулы и краевые случаи (ключевые слайды)

**Объём и слова.** `total_words = Σ len(words_in(text(m)))` по msg_ok. Слова из link/phone/email-entities исключаются (иначе URL-корни и телефоны попадут в «топ слов»). Числа-токены (`2026`) — опция конфига, по умолчанию исключать чисто числовые.

**Активные дни и стрики.** Даты — календарные дни в TZ из `date_unixtime`. Стрик чата: максимальная серия подряд идущих дней с ≥1 msg_ok за день. Стрик пользователя — аналогично по его сообщениям. Пропуск дня из-за TZ-границы на стыке — ожидаемое поведение, документировать в UI («дни по вашему часовому поясу»).

**Хронотип.** `heatmap[weekday][hour]`. `peak_cell = argmax`, `peak_hour = argmax по сумме по дням`, `night_share = Σ[0..5] / total`, `morning_share = Σ[6..11] / total` и т.д. Хронотип-подпись («сова») — только если доля ≥ порога (предложение: night_share ≥ 0.35) и total ≥ 100; иначе нейтральная подпись без ярлыка.

**Топ собеседников.** Группировка строго по `from_id`. Chat-senders (`channel<N>`/`chat<N>`) — отдельной строкой «Канал/чат как автор», не смешивать с людьми. Display-имя — последнее `from`; при маскировании — «Человек N» (нумерация стабильна внутри экспорта). Боты не выделяются надёжно (флага нет) — в UI не обещать «без ботов».

**Trading Cards / Chat Power.** Скоуп Spotify: первое событие, самый «прослушиваемый» объект, число дней, сила 1–1000, перцентиль внутри популяции. Наш аналог (формула — проектная, калибруется на фикстурах):
```
msg_share_norm   = user_msgs / max_msgs
days_norm        = user_active_days / max_active_days
ChatPower        = round(1000 * (0.65*msg_share_norm + 0.35*days_norm))   # 1..1000, top1 получит близко к 1000 только если лидирует в обеих
percentile       = % участников чата с меньшим числом сообщений, чем у этого
```
Receipts-оверлей карточки: messages count, active days, Σreactions_received, longest message (chars), first message date. Ранжирование топа — по числу сообщений (прозрачно, как Top Songs по стримам).

**Ответы.** Join внутри чата по `reply_to_message_id → id`; если есть `reply_to_peer_id` (dev) — join по `(peer_id, message_id)`. Цель вне экспорта → сообщение считается «ответом в никуда»: в latency не участвует, в счётчик отвеченных — с пометкой необработанных.
```
replied_to_count[X]   = #{m: author(target(m)) == X}
latency(m)            = m.date_unixtime - target(m).date_unixtime   # только если author(m) != author(target)
median_latency(user)  = median(latency) по валидным, 0 <= latency <= 24h (предложение капа; ответы старше суток — отдельная корзина «позже»)
initiated_share(user) = #{m автора: reply_to отсутствует} / #{все его msg_ok}
```
Оговорка: в групповых чатах `reply_to` — слабый сигнал «диалога», `initiated_share` называть «доля сообщений не в ответе», а не «начал диалоги». Медиана при <10 валидных latency не показывается.

**Топ слов и фразы (русская морфология без лемматизатора).** Токенизация как в §4.0 + стоп-лист RU/EN (~150–250 служебных слов, версионируется в коде) + мин. длина 3 (предложение). Лемматизацию в MVP не делаем: её роль играют (а) char n-grams 3–5 для группировки форм, (б) log-odds вместо сырой частоты для персональных списков:
```
distinctive(user, word) = log( (c_uw + α) / (N_u + αV) ) - log( (c_w - c_uw + α) / (N - N_u + αV) )   # log-odds с prior α
показывать при c_uw >= 5 и N_u >= 50 сообщений
```
Устойчивые фразы: word bigrams (и trigrams где частотны), freq ≥ 5 в периоде, стоп-фразы («я не знаю» и т.п.) — стоп-лист биграмм опцией. Хештеги/упоминания — из entities отдельно, не из токенов текста.

**Эмодзи и стикеры.** Графемы: `Intl.Segmenter` (granularity:'grapheme') + проверка Extended_Pictographic, либо regex с `RGI_Emoji`. ZWJ-последовательности и модификаторы кожи — одна графема = один голос. Custom emoji: entity `custom_emoji` с `document_id` (в экспорте нет байтов стикера — счётчики, без картинок). Стикеры: `media_type == "sticker"` (+ dev-поле `sticker_emoji` если есть). Emoji Sentiment Ranking как окраска — только слабый сигнал (данные 2015, новые значения 💀=«смешно» не покрыты).

**Микс медиа.** Группы: photo, sticker, voice_message (Σ `duration_seconds`), video_message/video_file (Σ duration), animation, audio_file (Σ duration; `performer/title` для «что слушали файлами» — счётчики, не каталог), document (`file` без media_type). Поля могут отсутствовать при настройках экспорта — показывать «не вошло в экспорт», а не нули.

**Реакции.** `Σ count` по `reactions[].emoji` (тип emoji); custom/paid — отдельно. Per-author received — сумма по его сообщениям. `recent[]` если есть — per-person топы (осторожно: `count` может быть 0 при recent-only). Нет поля reactions в экспорте → слайд «недоступно в этом экспорте».

**Самое длинное / первое / последнее.** Argmax/argmin по `date_unixtime` и `len(text)`. Текст цитаты — только при включённом тумблере «цитаты» в Share Preview (дефолт — выключен, см. §12): уникальная цитата гуглится и идентифицирует людей.

**Суперлативы** (каждый с порогом и одним предложением определения в Receipts): самая ранняя активность (минимальный медианный час при ≥20 msg), ночной (max night_share), самый редактируемый (доля msg с `edited`), самый длинный стрик, чаще всех отвечает первым (min median latency при ≥10 валидных), автор самого длинного сообщения, король медиа (max media_share). Форвардер как суперлатив **не** делать по `forwarded_from`-имени (нестабильно) — только счётчик «получено форвардов» без персон, либо по `forwarded_from_id` где есть.

**Receipts-оверлей (как у Spotify 2026).** Под каждым топом: до 20 позиций + помесячная разбивка счётчика. Это честность методологии и одновременно экран «почему именно так».

---

## 5. NLP «System 1»: сравнение, гибрид, где исполняется

### 5.1 Что такое «System 1 like laya» — трактовки

Термин не принимать на веру; источник термина в брифе не раскрыт. Правдоподобные трактовки: **(A)** Kahneman System 1 vs System 2 — дешёвый быстрый слой против редкого тяжёлого LLM: главная рабочая трактовка; **(B)** опечатка/транслит «light/layer» — «лёгкий слой» поверх счётчиков; **(C)** внутреннее кодовое имя — извне непроверяемо, в коде именовать нейтрально (`system1 = CheapEnrichment`). Архитектурно разницы нет: везде нужен fast-path без LLM на каждое сообщение.

### 5.2 Classic layer (всегда, детерминированно, локально, 0 MB download)

Токены и char n-grams 3–5 (компенсация RU-морфологии/сленга без лемматизатора), word n-grams 1–2 (короткие фразы), TF-IDF/log-odds против **корпуса этого же экспорта** (а не внешнего словаря — «твои коронные слова» объяснимы), emoji-слой (Emoji Sentiment Ranking 1.0: 751 emoji, score −1…+1, CC BY-SA 4.0, данные 2015 — использовать только как слабый сигнал), RU sentiment-лексикон RuSentiLex 2017 (16 057 единиц; **лицензия CC BY-NC-SA — non-commercial блокер** для коммерческого продукта: нужен свой cleaned lexicon или разрешение; RusEmoLex 2025 — 1 024 единицы), эвристический language ID (доля кириллицы/латиницы + stopword-профили RU/EN + доля транслита) — для коротких чат-сообщений дешевле и надёжнее нейро-LID. Свойства: O(n), работает в Worker локально, каждый слайд объясним.

### 5.3 ML-кандидаты (Context7 + карточки HF, доступ 2026-12-13)

Context7-подтверждено: Transformers.js `pipeline(task, model, {dtype:'q8'|'q4', device:'webgpu'})`, модель обязана иметь ONNX в `onnx/`; ONNX Runtime Web: нативный WebGPU EP `onnxruntime-web/webgpu`, JSEP deprecated; WASM-multithreading без `crossOriginIsolated` (COOP/COEP) фолбэкается в 1 поток. Браузерный cache-механизм целевой сборки в выдаче Context7 не подтверждён — проверить при интеграции.

| Модель | Задача | Размер (source) | Лицензия | RU | Скорость |
|---|---|---|---|---|---|
| `Xenova/distilbert-base-multilingual-cased-sentiments-student` | sentiment 3-class, ONNX int8 готов | ~136 MB int8 + tokenizer 2.9 MB | Apache-2.0 (оригинал) | RU в fine-tune **не заявлен** (en/ar/de/es/fr/ja/zh/id/hi/it/ms/pt), zero-shot *не подтверждено* | *Не подтверждено* для RU/chat |
| `Xenova/bert-base-multilingual-uncased-sentiment` (nlptown) | sentiment 1–5 stars, ONNX int8 готов | ~168 MB int8 | MIT | Языки карточки en/nl/de/fr/it/es — **RU нет** | *Не подтверждено* |
| `cardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual` | sentiment tweets | fp32 1.11 GB, ONNX в репо **нет** — конвертация | **Не указана** в API | Fine-tune 8 языков без RU | *Не подтверждено* |
| `sismetanin/xlm_roberta_base-ru-sentiment-rusentiment` | **RU sentiment** (RuSentiment) | fp32 1.11 GB, ONNX **нет** | **Не указана** в карточке | Единственный настоящий RU-trained; XLM-R-Base RuSentiment weighted F1 74.26 (таблица 2021 в карточке) | *Не подтверждено*; конвертация в int8 — своя работа |
| `tabularisai/multilingual-sentiment-analysis` | sentiment, RU заявлен | 541 MB safetensors, ONNX нет | **CC-BY-NC-4.0 — блокер** | Synthetic training data | *Не подтверждено* |
| `Horizon-Labs/multilingual-sentiment-small` | sentiment 3-class | quantized ONNX 268 MB + tokenizer 34 MB | Apache-2.0 | Очень новый (created 2026-09-30); RU-разреза валидации *не подтверждено*; ModernBERT в браузере — smoke-test | *Не подтверждено* |
| `Xenova/multilingual-e5-small` | embeddings (темы/кластеры) | int8 118 MB + tokenizer 17 MB | MIT | 94 языка incl. ru — темы, не sentiment | См. прокси ниже |
| `onnx-community/xlm-roberta-base-language-detection-ONNX` | LID 20 языков | int8 279 MB | MIT | RU F1 0.997 на своём тесте — но 279 MB ради LID дорого vs эвристика §5.2 | *Не подтверждено* |
| `seara/rubert-tiny2-…-ru-go-emotions` | RU emotions 28 labels | fp32 117 MB, 29M params; ONNX нет | MIT | Trained on translated GoEmotions; macro-F1 0.33 (сравнение fyaronskiy) — самый слабый, зато меньше всех | *Не подтверждено* |
| `fyaronskiy/deberta-v1-base-russian-go-emotions` | RU emotions 28 labels | 499 MB safetensors | MIT | macro-F1 0.48 self-reported; ONNX/int8 заявлены, размер не проверен | *Не подтверждено* |
| `proxy3d/multi-motions-28` | EN/RU emotions 28 labels | 1.11 GB | MIT (тег) | CEDR RU 0.53 / SemEval-2025 RU 0.63 self-reported; downloads=29 — риск adoption | *Не подтверждено* |

**Скорость — честно не подтверждено** для RU/chat-кандидатов на слабом железе. Прокси (другие модели, только порядок величин): LocalMode Bench — BGE Small EN Android Adreno 650: embed-single 135 ms WASM / 110 ms WebGPU, batch32 13/s vs 9/s; Adreno 830: 45/19 ms. SitePoint (2026-02-25): M2 один MiniLM-эмбеддинг WASM 8–12 ms vs WebGPU 15–25 ms (overhead на малых моделях при batch=1). WebGPU-покрытие на март 2026 ≈85% (HF docs/caniuse) — всегда нужен WASM-фолбэк.
**Как мерить (план):** сэмпл 500–1000 сообщений стратифицированно, cap 64–128 токенов, cold-load отдельно от warm median/p95, batch 1 vs 32, WASM-int8 vs WebGPU-fp16, профили Android 4 GB RAM и ноутбук без GPU, с учётом прогрева/троттлинга.

### 5.4 Где исполняется: браузер vs сервер

| Слой | Приватность | Скорость/размер | Стоимость | Вердикт |
|---|---|---|---|---|
| Classic stats | Полная (локально) | O(n), 0 MB | ~0 | **Всегда в браузере/Worker** |
| Browser ONNX (int8 118–279 MB) | Полная после download; первый download = трафик + Cache-квота может выкинуть модель из стораджа | Сильно зависит от девайса/batch; нет WebGPU у ~15% | 0 серверного, платит юзер батареей/трафиком | Только opt-in обогащение, не дефолт |
| Server ONNX с батчингом | Тексты уходят на сервер — нужен явный consent + политика (см. §9 и Telegram Content Licensing в §12) | Предсказуемо; один раз конвертировать RU-модели без ONNX | CPU-воркер на каждый Wrapped; батч + кэш по хэшу текста режут цену | Если продукт уже серверный — дешевле браузера; privacy-first по умолчанию нельзя |

### 5.5 Гибридный пайплайн и деградация

1. **Всегда (browser, deterministic):** счётчики, TF-IDF/char-ngrams, emoji, часы, latency — все фактические слайды строятся без ML.
2. **Опционально (opt-in кнопка «добавить тональность/эмоции»):** сэмпл сообщений стратифицированно (полярные по лексикону ± случайные ± длинные; бюджет — предложение под замер: до ~500–1000 сообщений, batch 16–32, seq cap 64–128 токенов). Инференс в Web Worker, не в main thread.
3. **Агрегация на сэмпле:** доли/скоры только с пометкой «по выборке из N сообщений». Ни один ML-слайд не претендует на точность по всему чату.
4. **Degradation ladder:** нет WebGPU → WASM int8 → (только с consent) server ONNX → только лексикон → только статистика, ML-слайд скрывается, а не ломает Wrapped. Ошибки download/quota/timeout → пропуск слайда, прогресс и отмена у пользователя.

**Честные ограничения:** ирония и сленг («классно, конечно», мат в позитивном контексте, 💀/🙏 переосмысления) классификаторы на reviews/tweets систематически миспредсказывают; короткие фатические («ага», «норм», «лол») без контекста треда не классифицируются осмысленно — в сэмпл не брать или помечать neutral/low-conf; code-switching/транслит ломает кириллические лексиконы и RU-only модели; multilingual zero-shot без RU-fine-tune — перенос, не гарантия; emotion-модели на translated GoEmotions (Reddit EN→мы RU) — доменный сдвиг к Telegram-сленгу не валидирован. Показывать top-3 скора как «сигналы», не диагнозы.

---

## 6. Процедурные фоны и адаптивная спецификация

### 6.1 Сравнение генеративных техник (2026)

| Техника | Bundle gzip (sourced) | Слабый mobile GPU | Детерминированность/экспорт | A11y |
|---|---|---|---|---|
| CSS gradients (layered) | 0 KB | Самая дешёвая по построению (compositor, без per-pixel GL) — числового бенчмарка не найдено, *не подтверждено* | Полная при фикс. stops; для экспорта — статичный кадр | Легко уважает reduced-motion; scrim тем же градиентом |
| SVG feTurbulence | 0 KB | Анимированные baseFrequency/seed пере-растеризовывают фильтр каждый кадр — *не подтверждено*, нужен бенчмарк | Атрибуты заданы MDN-спецификацией, пиксельная идентичность между движками не гарантирована — golden-тест | Декор aria-hidden; анимацию отключать |
| Canvas 2D | 0 KB | Per-pixel `ImageData` на полном экране — *не подтверждено*, замер цикла 1080×1920 | Детерминирована при seeded PRNG; AA/шрифты могут отличаться между браузерами | Текст не в canvas: DOM поверх |
| **Raw WebGL (fullscreen triangle, FBM/domain warp/voronoi)** | **0 KB внешних**; размер своего шейдера измерить в прод-билде | Стоимость ∝ пиксели × вызовы × октавы. Относительная нагрузка (Garden Eight, не GPU-замер): value noise 5, gradient 10, cellular F1 23, fBm×5 25, domain warp 75 | Детерминирована при фикс. uniforms (`u_time` заморозить), UV от `min(w,h)`; возможны мелкие различия `mediump` между GPU | Фон под DOM-текстом; при reduced-motion — статичный кадр |
| PixiJS (одна плоскость) | 61 KB gzip минимальный импорт … 166–285 KB gzip приложение (источники расходятся по составу билда) | Для одного шейдера скорость определяет шейдер, не библиотека | Нужен `preserveDrawingBuffer` для toDataURL (default false) или синхронный захват | Как raw WebGL |
| Three.js (одна плоскость) | ~190 KB gzip (BundleCheck, 0.187.0); минимальная сцена 118–125 KB | Как raw WebGL | `preserveDrawingBuffer` default false — снимать синхронно | Как raw WebGL |
| p5.js | ~397 KB gzip (2.4.0) — самый тяжёлый | *Не подтверждено*; преимущества для одной плоскости не видно | При seeded + фикс. кадре — в рамках одного движка | Как Canvas/WebGL |

**Рекомендация:** primary — raw WebGL (webgl2 с fallback на webgl), один фрагментный шейдер: value-noise FBM ≤5 октав (desktop-профиль) + domain warp в 2 прохода, опционально cellular-акцент. Без текстур, без `preserveDrawingBuffer` в live. Деградация ступенями: `renderScale 1.0→0.75→0.5`, октавы `5→3→2`, затем флаг `static:true` (один кадр); проба первых 30 кадров (>28 ms среднее → шаг вниз — эвристика одного практического источника, не универсальный лимит). Нет WebGL → тот же шейдер статичным кадром → CSS-слой из тех же палитрных stops. `prefers-reduced-motion` → сразу статичный кадр, без авто-ротации.

Экспорт фона: отдельный offscreen-рендер того же шейдера при фиксированном `u_time`, 1080×1920, DPR=1; кадр снимать синхронно в том же таске после draw.

### 6.2 Data-driven фон: seed → палитра → волны

Проектное отображение (входы детерминированы и сериализуемы в манифест экспорта):

- **Seed:** `seedInput = chatId|userId|period|slideKind` → стабильный 32-битный хэш (FNV-1a или cyrb53 — выбор зафиксировать; unit-тест «одинаковый вход → одинаковый uint32 на всех платформах»). `Math.random`/текущее время в генерацию не допускать. Из хэша — mulberry32-подобный PRNG для производных величин.
- **Палитра/mood:** тема задаёт 3–4 стопа (`deep, mid, accent, glow`) + обязательный text-safe scrim. WCAG 2.2 AA: обычный текст ≥4.5:1, крупный ≥3:1 — scrim-непрозрачность вычисляется из luminance палитры по худшему локальному участку, а не «на глаз». Mood-сдвиг (энергия/ночь/доля медиа): интерполяция стопов между соседними темами по весам mood-метрик; версия палитры (`paletteId@version`) — в манифест.
- **Активность по часам → волны:** 24-мерный нормализованный вектор: дисперсия/энтропия распределения → сила domain warp и амплитуда; час-пик → сдвиг `u_offset.x` и тёплый/холодный сдвиг акцента; доля ночи (0–6) → затемнение базы и/или cell-scale; доля утра/дня → подъём яркости `mid`. Коэффициенты — тюнинг в конфиге темы; верификация на 3–5 реальных экспортах (различия видны, текст везде проходит scrim).
- **Воспроизводимость:** манифест `{seed-hash, shaderVersion, paletteId@version, waveParams, u_time, WxH}` рядом со слайдом (в памяти перед скачиванием). Пере-рендер с тем же манифестом обязан давать тот же кадр, что и live-превью при `static:true`.

### 6.3 Адаптив: одна система, 9:16 ↔ широкая сцена

Архитектура: один DOM-набор слайдов; единственный источник правды о позиции — JS `currentIndex` (+ опционально `location.hash`). Слайд занимает 100% контейнера-сцены, переход — `transform: translateX(-index*100%)`; при resize/rotate индекс не трогаем — позиция сохраняется по построению. Перекомпоновка — **container queries** от контейнера-сцены (`container-type: inline-size`, единицы `cqi/cqw`), а не от viewport: тот же компонент слайда работает в overview-сетке и в export-контейнере 1080px. Fallback для браузеров без container queries — media queries (MDN). Высота сцены: каскад `100vh → 100svh → 100dvh` (svh стабилен, dvh дёргает лейаут при скролле — для deck без скролла безопаснее svh-база); safe-area паддинги через `calc(BASE + env(safe-area-inset-*))`.

| | Mobile (портрет) | Desktop (wide) |
|---|---|---|
| Раскладка | Сцена во весь viewport (svh), слайд 9:16-центрирован, текст в middle-band | Слайд перекомпонован в широкую сетку (стандарт+график/акцент рядом), навигация по краям |
| Навигация | Tap-зоны: левая треть = prev, правая = next, центр = pause/play авто-пролистывания; горизонтальный swipe; интерактивные элементы внутри слайда исключены из tap-зон | Нативные `<button>` prev/next, стрелки ←/→, Space/PageDown = next, Shift+Space/PageUp = prev, Home/End; wheel с аккумулятором дельты (один жест = один слайд); drag мышью |
| Overview | Не показывать (или полноэкранный список по кнопке) | Кнопка «Все слайды» + Esc: сетка миниатюр — те же компоненты в маленьких контейнерах (container queries); клик/Enter = переход |
| Клавиатура/фокус | Контролы — нативные кнопки в DOM до слайдов; стрелки — удобство поверх Tab | Паттерн WAI-ARIA carousel: Tab по интерактивным элементам, авто-ротация стоп при фокусе внутри и по hover, вся функциональность доступна с клавиатуры |

DPR/шейдерные капы: live `pixelRatio = min(devicePixelRatio, cap)`, стартовый cap 1.5 (эвристика источника, верифицировать на целевом устройстве); при провале пробы кадров — лестница §6.1 до статичного кадра.

**Вердикт по отдельному экспорту 1920×1080: НЕТ в v1.** Канонический экспорт один — 1080×1920. Обоснование: Telegram Bot API photo-story требует ровно 1080×1920 (≤10 MB) — горизонталь не является story-артефактом ни для одного заявленного канала; desktop-wide — режим просмотра, а экспорт рендерится в фиксированном story-контейнере (тот же компонент, container-запросы от ширины 1080), а не скриншотит широкий вьюпорт; цена горизонтали — вторая раскладка текста, второй набор golden-скриншотов и дуальность UI (QA-матрица), а не шейдер. Пересмотреть при появлении (a) канала 16:9 как реальной цели или (b) измеримого спроса на горизонтальные файлы.

---

## 7. Deezer: чек-лист интеграции и UX (и юридический гейт)

> **Сначала гейт.** Стек Deezer технически подтверждён (бриф: не пересматривать), но два независимых агента (F — живые пробы и текст Terms; J — Terms и guidelines) нашли в **Deezer Terms of Use от 2026-10-27** прямые ограничения, которые бьют по буквальной фиче «треки на слайдах + своё воспроизведение превью + PNG с обложками»:
> - II: доступ selective, по одобрению; только non-commercial, personal.
> - III.1: нельзя получать доход/рекламу вокруг контента; нельзя ассоциировать с чужими брендами без письменного согласия.
> - III.2: **«No combination with visual or audiovisual content»**.
> - III.3: **«No access or use of sound recordings outside of the widget»** — аудио только через Deezer Widget.
> - III.4: **«No creation of Content database, no local copy»**.
>
> При этом Deezer Guidelines допускают 30-секундные extract через API для unlogged/freemium и требуют видимый логотип Deezer. Внутреннее противоречие документов Deezer — не наше разрешение.
> **Решение владельца продукта до разработки (одно из):** (1) запрашивать одобрение приложения у Deezer и строить по одобренной форме; (2) metadata-only MVP: поиск, добавление в топ, ссылка на deezer.com/track/{id}, без своего `<audio>`-воспроизведения и без обложек в PNG; (3) аудио через официальный Widget. Не юридическая консультация.
> Ниже — техническая интеграция, готовая к любому из вариантов (фича-флаги `covers_in_png`, `preview_playback` на уровне конфига).

### 7.1 Эндпоинты и поля (живые пробы 2026-12-13, без ключа/токена HTTP 200)

| Эндпоинт | Назначение | Ключевые поля |
|---|---|---|
| `GET /search/track?q=&limit=&index=&strict=&ordering=` | Поиск. `q` обязателен (без него error.code 501). `limit` дефолт 25, >100 обрезается до 100 (проба). Ответ `{data,total,next}` | Track (ниже), но без `share/track_position/release_date/bpm/gain/contributors` |
| `GET /track/{id}` | Один трек; несуществующий id → error.code 800 «no data» (HTTP 200!) | Полный Track + доп. поля выше |
| `GET /album/{id}/image`, `/artist/{id}/image` | Картинки-алиасы | 302 на `cdn-images.dzcdn.net` 120×120 |

**Track:** `id, readable, title, title_short, title_version, isrc, link (deezer.com/track/{id}), duration (полная длина, сек), rank, explicit_lyrics (bool), explicit_content_lyrics/cover (int-коды), preview, md5_image, type`.
**Album:** `cover_small 56, cover_medium 250, cover_big 500, cover_xl 1000` — прямые `cdn-images.dzcdn.net/images/cover/{md5}/…jpg`. **Artist:** `picture_*` тех же размеров.

Важные уточнения из проб:
- Поле называется **`preview`, а не `preview_url`** в сыром JSON (`preview_url` — только в обёртках). Маппинг в коде: `preview`.
- **Preview — подписанный короткоживущий URL:** `cdnt-preview.dzcdn.net`, `exp={unix}` ≈ **+900 секунд** от вызова API (проба 2026-12-13 + cors.dev окт. 2026); истёкший → 403. Файл `audio/mpeg`, 30 с / 128 kbps.
- **`explicit`:** надёжен только bool `explicit_lyrics` (проба: Eminem id 1109731 → true). Семантика int-кодов 0/1/2 в публичных источниках не раскрыта — *UNVERIFIED*, бейдж «E» вешать по bool.
- **Ошибки приходят с HTTP 200** телом `{error:{type,message,code}}` (501 missing q; 800 no data; 4 quota по cors.dev). Клиент обязан проверять `body.error`, не только `response.ok`.
- Расширенный поиск-синтаксис `artist:"…"` флаки (в одной пробе сработал, в cors.dev давал 0) — стартовать с простого текста; `ordering` принимается, эффект *UNVERIFIED*.
- `readable:false` при непустом `preview` существует (id 3606516042) — семантика для региона юзера *UNVERIFIED*.
- Официальные страницы `/api`, `/api/track`, `/api/search/track` без логина показывают заглушку «You have to login to accept the terms…» — поля публично не читаются; публичны guidelines/termsofuse/logo. В Context7 официального Deezer нет (только deezer-python).

### 7.2 Auth и квота

Без пользовательской авторизации и без API-ключа search/track отвечают 200 (все пробы). Токен нужен только пользовательским эндпоинтам — логин Deezer у юзера не запрашивать. Формально Terms требуют одобрения (см. гейт выше) — расхождение факта и формальности помечено как риск, а не разрешение.
Квота: единого публичного официального числа на 2026-12-13 не найдено (доки за логином; Terms упоминают квоты без цифр). Вторично единогласно: **50 запросов / 5 секунд на IP** (StackOverflow 2015, принятый ответ сотрудника; cors.dev окт. 2026 — в бурст-тесте 120 запросов → 62 ответа code 4) — помечаем **UNVERIFIED на первичной странице**. Превышение → error.code 4. Практически: debounce + кэш + `limit=10/25` + backoff при code 4; при ходе через свой прокси квота считается по IP прокси и одна на всех.

### 7.3 Браузер / CORS / tainted canvas (живые пробы заголовков, Origin-подделка через execute fetch)

- **`api.deezer.com`: ACAO отсутствует** → прямой `fetch()` из браузера страницу не отдаст. **Вывод: свой тонкий прокси обязателен** (same-origin route `/api/deezer/search/track`, `/api/deezer/track/{id}`). Публичные CORS-прокси — только для прототипа (чужая квота/доверие). JSONP как основной путь не использовать (прячет HTTP-статусы, CSP в Telegram WebView под вопросом — *UNVERIFIED*).
- **`cdn-images.dzcdn.net` (обложки): `Access-Control-Allow-Origin: *`**, `cache-control: public, max-age=12960000` (проба).
- **`cdnt-preview.dzcdn.net` (превью): ACAO `*`**, `Allow-Headers: Range` (проба) — аудио играть и читать fetch/WebAudio можно без прокси.

Чек-лист:
- [ ] Для картинок и canvas — только прямые CDN-URL `album.cover_*`/`artist.picture_*`; никогда `album.cover`/`picture` и `api.deezer.com/…/image` (302 без ACAO на первом хопе может сломать CORS-загрузку).
- [ ] Canvas/PNG: `img.crossOrigin="anonymous"` **до** `src`, ждать `load/decode()`, onerror → плейсхолдер. ACAO `*` есть (2026-12-13), canvas не закрасится (tainted) — при условии, что все картинки именно с этого CDN и с crossorigin. Шрифты для canvas — тоже CORS-чистые/self-hosted.
- [ ] Аудио: `<audio preload="none">` с `src=preview` играет без CORS-режима; для WebAudio-анализатора — `crossorigin="anonymous"`. Один переиспользуемый `<audio>`, `play()` только из жеста (autoplay-политики Telegram WebView — *UNVERIFIED*, проверять на устройстве).
- [ ] `next`-ссылки ответов абсолютны на api.deezer.com — при ходе через прокси переписывать в path.
- [ ] Региональность: каталог/`readable` зависят от страны IP (прокси в EU может отдавать не тот каталог, что у RU-юзера) — *UNVERIFIED*, тестировать на целевом регионе. Отдельный слабый сигнал про Referer-check CDN (один репозиторий) — *не подтверждено*, проверка браузерным тестом в реальном WebView.

### 7.4 Без превью: два разных кейса (пробы 2026-12-13)

`preview === ""` при `readable:true` (id 4455024141, 4455024191) и `readable:false` при непустом preview (id 3606516042).
UX-правило: `playable = preview.length > 0` — первичный гейт; пустой preview → play disabled «Нет превью», Add активна; `readable:false` → мягкое предупреждение, финальный вердикт — по событию `error` у `<audio>`. Preview протухает за ~900 с: играть только свежим URL из последнего ответа; перед воспроизведением старше ~10 минут — перефетчить `/track/{id}`.

### 7.5 UX добавления треков в топ

1. **Live search:** debounce 300–400 мс, минимум 2 символа, `AbortController` отменяет предыдущий, защита от stale (sequence id). Запрос `q={plain text}`, `limit=10`. Quota code 4 → тихий retry с backoff + плашка «сервис перегружен».
2. **Результаты:** `cover_small` 56 (или medium для ретины), `title_short`, `artist.name`, альбом, `duration → m:ss`, бейдж E при `explicit_lyrics`. Кнопки ▶ (если есть playable) и Add.
3. **Прослушивание:** один `<audio>` на экран, повторный тап — пауза/стоп предыдущего, прогресс по 30-секундному превью, error → «превью недоступно».
4. **Слоты топа:** фикс. N (Top-5/10), Add → первый пустой или режим замены; дедупликация по `id`; reorder — на mobile кнопками ↑/↓ и long-press надёжнее HTML5 DnD (drag в Telegram WebView не проверялся); удаление — крестик.
5. **Хранение локально:** только метаданные `{id, title_short, artist:{id,name}, album:{id,title}, cover_medium, cover_big, duration, explicit_lyrics, link, md5_image}` + версия схемы. **Не хранить** `preview` (протухнет за 15 минут; плюс legal про локальные копии) и не скачивать MP3/обложки файлами. Ревалидация по старту опциональна (≤N запросов в пределах квоты).
6. **Извлечение из чата (опция):** regex по `deezer.com/(en/)?track/{id}` в явно вставленном/пересланном пользователем тексте (Mini App сам историю не читает), затем `GET /track/{id}` для валидации. Spotify/YouTube-ссылки надёжно не матчатся — fallback в текстовый поиск. Доступность автоподстановки из контекста чата без бота — *UNVERIFIED*.
7. **Атрибуция:** видимый логотип Deezer обязателен по guidelines/logo («must include a clearly visible Deezer Logo», старые версии запрещены). Точной формулы текстовой attribution-строки на публичных страницах не найдено — *UNVERIFIED* (доки за логином). Практично: логотип + ссылка `link` на страницу трека.

---

## 8. Экспорт слайдов: сравнение, рекомендация, грабли

### 8.1 Сравнение подходов

| Критерий | html-to-image / modern-screenshot (SVG foreignObject) | html2canvas / html2canvas-pro (JS re-paint) | **Native Canvas 2D, single render 1080×1920** |
|---|---|---|---|
| Принцип | Клон DOM + инлайн computed styles/ресурсов → SVG foreignObject → браузер рисует | Своя реализация CSS-painting на Canvas 2D | Одна `renderSlide(ctx,data,assets)`; preview — тот же canvas, уменьшенный CSS |
| CSS/WYSIWYG | Ближе всего к родному (рисует браузер): в независимом тесте (Chrome 155, 2026-10-15, вендор с disclosure) 13–14/16 тайлов vs 7/16 у html2canvas | Пробелы: clip-path, mix-blend-mode, object-fit, backdrop-filter, conic-gradient, emoji (12–100% отличающихся пикселей). html2canvas-pro заявляет oklch/новый CSS (README форка — свой тест обязателен) | Нет «перерисовки чужого CSS» — рисуется только закодированное; расхождение preview/export невозможно по построению |
| Масштаб к 1080×1920 | `pixelRatio = 1080/ширина узла`; надёжнее узел ровно 1080×1920 CSS px + `pixelRatio:1` | `scale` умножает backing store | Фиксировано в коде; preview-даунскейл на экспорт не влияет |
| Шрифты | Скачать и вшить base64 `@font-face` (`fontEmbedCSS` и др.) | Ждёт `documentClone.fonts.ready` | Загруженный `document.fonts.load(...)` доступен Canvas напрямую |
| WebGL внутри | Клонер читает `canvas.toDataURL()`; очищенный буфер → пусто, tainted → SecurityError | В тесте оба подхода дали пустой WebGL-тайл; с `preserveDrawingBuffer:true` прочитали | Рендер+захват синхронно в одной задаче по запросу; флаг не требуется |
| Чужие картинки | Нет CORS → fetch для инлайна падает, в тесте html-to-image отклонил **весь** вызов | Нет CORS → картинка молча пропускается | Тот же закон (taint); лечится CORS или своим proxy |
| Текст/вёрстка | Flex/grid бесплатно от браузера | Переносы/метрики повторяет частично | Переносы/`measureText`/усечение вручную (предсказуемо); `ctx.letterSpacing`/`ctx.filter` по браузерам *не подтверждено* — feature-check |
| Актуальность 2026 | npm html-to-image@latest=1.11.13; lastseen.dev классифицирует как abandoned (последняя публикация 2025-02-14; v2-ветка на GitHub может отсутствовать в npm — *не подтверждено* для опубликованной версии). modern-screenshot/dom-to-image-more тестировались в 2026-10 | html2canvas 1.4.1; открытый PR про oklch (2025-03-13, обновлён 2026-02-27). Форк pro — риск поддержки выше | Зависимостей нет |

### 8.2 Грабли (обе проблемы не путать)

- **WebGL пустой кадр ≠ tainted canvas.** (а) Очищенный буфер после композита → чтение вне кадра даёт пустоту: решения — рендер+захват в одной синхронной задаче, флаг захвата в render-loop, или `preserveDrawingBuffer:true` ценой оптимизаций. (б) Tainted: любая картинка с чужого origin без CORS → все чтения (`getImageData/toBlob/toDataURL/captureStream`) бросают SecurityError (MDN + HTML Standard).
- **CORS обложек Deezer:** для самих обложек эвристики в источниках мало; проверка: `curl -sI -H "Origin: …" <cover_url>` смотреть ACAO + браузерный тест `Image(crossOrigin='anonymous') → drawImage → toBlob` в Chrome/Safari/Telegram WebView. Fallback при отсутствии ACAO: свой image-proxy/cache (same-origin отдача).
- **`oklch`:** html2canvas бросает ошибку на весь захват при `oklch()` в стилях (issues #3148/#3150, PR #3236); Tailwind v4 по умолчанию пишет палитру в oklch — новый проект упирается сразу. Для native Canvas: дизайн-токены конвертировать в hex/rgb на этапе сборки (парсинг oklch в `fillStyle` — *не подтверждено*).
- **Шрифты:** `document.fonts.ready` резолвится по использованным, а не объявленным шрифтам (`font-display:optional` может не загрузиться). ForeignObject-путь обязан вшить base64 `@font-face`, иначе SVG рендерится без шрифтов документа.
- Прочее DOM-пути: скролл-контейнеры сбрасывают scrollTop (foreignObject-библиотеки в тесте); cross-origin iframe не прочитать; DOM нельзя менять во время захвата; «imagePlaceholder» маскирует первую ошибку, но последующие вызовы в тесте тоже падали — выставлять с первого вызова.

### 8.3 Рекомендуемая архитектура (гарантированный WYSIWYG)

**Native Canvas 2D как единственный источник правды; dual-render отклонить** (двойная стоимость QA и дрейф вёрстки).

1. `renderSlide(ctx, slide, assets, t)` на холсте 1080×1920: градиенты, `roundRect` (доступность *не подтверждено* — feature-check), текст с ручными переносами по `measureText`, `drawImage` с явной cover-математикой, noise — паттерном из seeded тайла 256×256 (`createPattern`, низкий `globalAlpha`; `overlay` — feature-check, иначе `source-over`).
2. Preview = тот же `<canvas width=1080 height=1920>`, CSS-масштабированный; на слабых устройствах — один переиспользуемый canvas текущего слайда, а не 12 живых по ~8 MB. DOM-текст/aria вокруг preview обязателен (canvas недоступен скринридерам).
3. Экспорт: свежий `OffscreenCanvas(1080,1920)` → тот же `renderSlide` с `t = T_end` (финальное состояние анимации) → `convertToBlob({type:'image/png'})`; fallback — обычный canvas + `toBlob`. Слайды последовательно, object URL отзыв после использования.
4. **Ассеты:** шрифты self-host woff2 (кириллица-подмножества), перед первым рендером и экспортом: `document.fonts.load('700 48px Family', 'текст')` по каждому используемому начертанию + `fonts.ready`. Обложки — preload на этапе данных (не по клику «Поделиться»): `crossOrigin='anonymous'`, `decode()`, хранить `ImageBitmap`/blob-URL; при отсутствии ACAO — свой proxy (§7.3).
5. **WebGL-фон:** не давать DOM-библиотекам снапшотить живой canvas. В экспорте: синхронно `renderer.render()` → в той же задаче `drawImage(webglCanvas)` первым слоем. `preserveDrawingBuffer:true` — только если синхронный захват невозможен.
6. DOM-fallback (только если ручная текстовая вёрстка станет блокером): экспортный клон узла ровно 1080×1920, `pixelRatio:1`, картинки заменены на data/blob-URL из preload, WebGL-слой — захваченная битмапа, шрифты вшиты; кандидат по тестам 2026 — modern-screenshot или закреплённый html-to-image. Это fallback, не основной путь (Safari/WebKit foreignObject — главный источник пустых картинок).

### 8.4 Шеринг и форматы

- **Web Share API одним файлом:** `canShare({files})` → `share({files,title,text})`; нужен secure context + transient activation (вызов из клика). Практический вывод: **предгенерировать File заранее** (при показе слайда/idle), клик только шарит готовое; долгий рендер после клика рискует потерять активацию («~5 секунд в Chromium» — вторично, *не подтверждено* по MDN).
- **Telegram-специфика:** нативный `downloadFile` (Bot API 8.0+) принимает HTTPS URL, не blob, и требует заголовков `Content-Disposition: attachment` + `Access-Control-Allow-Origin: https://web.telegram.org` (для этого пути PNG сначала аплоадится на свой сервер — эфемерный signed URL + удаление, отдельный privacy-вопрос). `shareMessage`/`shareToStory` работают через PreparedInlineMessage/media_url — серверная механика тяжелее MVP, не рекомендуем для MVP. Blob-download в Telegram WebView исторически ломался (баг-репорт 2024-09-06 iOS/Android; актуальность на 2026 — *не подтверждено*, обязательный пункт матрицы). Утверждения про `navigator.share()` в нативных клиентах vs запрет в Web-iframe (блог 2024) — *не подтверждено* для текущих клиентов.
- **Один vs все:** share — текущий слайд одним File (runtime-проверка `canShare({files})` обязательна; лимиты Chromium «≤10 файлов/≤50 MiB» — вторично, *не подтверждено* авторитетно; Firefox Android файлы по тому же источнику не умеет — feature-detect). Архив — download-only (ZIP не входит в MDN-список обычно-шаримых типов; JSZip `generateAsync({type:'blob'})`, для PNG `STORE` обычно разумен — выигрыш DEFLATE замерить на фикстуре).
- **Форматы:** `toBlob/convertToBlob` обязаны поддерживать PNG; JPEG/WebP — «многие», при неподдерживаемом типе молча отдаётся PNG (всегда проверять `blob.type` и давать имя файла по факту; WebP-энкод в Safari *не подтверждено*). Рекомендация: canonical — **PNG** (текст+зерно как задумано); JPEG/WebP — опция «компактно», если замеры на фикстурах покажут существенный выигрыш (JPEG ~0.85–0.92 «съедает» именно зерно). Имена `wrapped-01.png`, `File.type` брать из `blob.type`.
- **Видео — вне MVP.** Причина не muxer, а объём работы: анимация как функция явного `t`, энкодер 1080×1920×N кадров на слабом телефоне, прогресс и отказы кодеков. Позже: тот же `renderSlide(ctx,t)` → `VideoFrame` (WebCodecs) → Mediabunny (вендор заявляет WebM от ~11.4 KB gz, все форматы ~30 KB — перепроверить на своём бандле); `ffmpeg.wasm` основным путём не брать (вес wasm и копии в памяти мобильных); `MediaRecorder` — realtime-fallback с плавающим mime (проверять `isTypeSupported` в матрице).

### 8.5 QA-гейт экспорта

Golden-фикстуры каждого типа слайда в Chrome/Firefox/WebKit (Playwright) + `pixelmatch` против эталонного PNG; отдельно реальные устройства: iOS Safari, Android Chrome/WebView, Telegram iOS/Android/Web. Ассерты на каждый экспорт: `blob.type`, размеры 1080×1920, статусы нужных FontFace, отсутствие SecurityError при `toBlob`, непустые пиксели в зонах картинок, дисперсия пикселей фона > 0 (noise на месте). Матрица на устройствах обязательна: headless-Chrome не предсказывает Telegram WebView.

---

## 9. Серверная архитектура: загрузка → допуск → очередь → воркеры → временный результат → удаление

### 9.1 Схема и главный трюк: virtual queue без файла

Конфликт H: если файл загружен заранее, его надо где-то хранить на время ожидания — прямое противоречие требованию неизтекания. Решение — **файл остаётся на устройстве пользователя до конца virtual-очереди**:

```
Клиент (файл локально)
 1) POST /admission {size_bytes, est_messages, idempotency_key}   # только метаданные
    Admission API (stateless; token bucket / semaphore / circuit breaker)
    ├─ очередь полна или ETA > max_wait → 429/503 + Retry-After, файл НЕ загружался
    ├─ virtual queue: позиция/ETA по polling/SSE, файл по-прежнему только у клиента
    └─ slot active (ETA <= порога)
 2) streaming upload по upload-capability token (TTL слота)
    Ephemeral staging (per-job AES-GCM DEK; RAM/tmpfs; TTL — минуты, hard cap)
 3) queue payload = {job_id} ONLY (класс S/M/L = приоритет)
    Worker pool (1 процесс = 1 job; модель загружена 1 раз на процесс, read-only)
 4) lease → DEK по внутреннему каналу → decrypt in-memory → streaming parse
 5) СРАЗУ после parse: delete staging + crypto-shred DEK
 6) NLP батчами по in-memory структурам → aggregates
 7) result = aggregates JSON only (без сообщений) → temp store, отдельный per-job ключ, TTL 30 min (hard cap 60)
 8) клиент забирает result по capability token → delete key+object; или TTL expiry → delete
```

Staging по убыванию качества: **(best)** нет staging (только virtual queue → upload у старта); **(acceptable MVP)** RAM/tmpfs + per-job DEK (256-bit, генерится на admission; DEK не в очереди, выдаётся воркеру при lease по mTLS/internal auth; TTL staging жёстко ограничен минутами); **(avoid для MVP)** S3/GCS staging (versioning/replication/lifecycle-удаление позже факта, presigned URL в логах — поверхность шире, выигрыша нет).

Воркер не пишет на диск: ни staging-append, ни spool, ни core dumps (`ulimit -c 0`, crash-telemetry без содержимого), ни swap с plaintext (swap off или encrypted swap — иначе plaintext уезжает в swap). BullMQ `removeOnComplete:{age}` сам по себе недостаточен (автоудаление ленивое — только при завершении следующего job): нужен собственный sweeper/TTL на result store; истечение = удалить объект **и** ключ (crypto-shredding).

Retry без re-upload — честная граница: crash до конца parse → staging жив, job возвращается в очередь; crash во время/после NLP (raw уже уничтожен) → нет сырого rerun: resume с partial aggregates (только счётчики, checkpoint per-job) или клиент re-upload с тем же `idempotency_key` → приоритетный resume-слот; упала доставка result → живёт в temp store весь TTL, повторный GET без re-upload; malformed/bomb → терминальный fail без retry.

**Загрузка (hardening по OWASP File Upload):** лимиты в 3 слоях (reverse proxy → API streaming counter → worker); считать **decompressed bytes потоково**, abort на первом чанке сверх cap; не доверять Content-Type/расширению (sniff magic bytes gzip/plain); имя файла не использовать (серверный job_id); gzip только потоково с счётчиками compressed/decompressed/ratio/cpu_seconds — abort при ratio > порога (100:1, ESTIMATE) **или** decompressed > cap, не ждать конца потока; вложенные архивы — reject; лимиты на число сообщений, глубину, длину поля; malformed JSON → терминальный `INVALID_JSON` без зависания и retry; progress/cancel: disconnect/abort → staging+DEK удаляются, слот освобождается; idle+total timeout загрузки от фактического размера.
**Логи/метрики/крэши — только метаданные** (allowlist): `job_id, status, class S/M/L, size_bucket, duration_ms, messages_bucket, error_code(enum)`. Запрещено: имя файла, IP в открытом виде (hash/truncate), фрагменты сообщений, сниппеты сырого JSON, stack traces с содержимым.

### 9.2 Стек: сравнение

| Вариант | Простота | Стоимость (проверено 2026-12-13) | Non-leakage | Вердикт |
|---|---|---|---|---|
| **Self-hosted VPS: Redis + BullMQ** | Высокая: `concurrency` default 1/воркер, `setGlobalConcurrency` — глобальный предохранитель по всем воркерам, rate limiter `max/duration` глобальный, `removeOnComplete/removeOnFail` age+count+limit | Цена = VPS flat, per-job $ нет | Payload job-id only → даже Redis-snapshot = метаданные. Persistence **off** (AOF/RDB = лишняя копия ключей staging при включённой записи). Per-IP лимиты — на API-слое (`groupKey` удалён в BullMQ 3.0; Pro group rate-limit — платный продукт) | **MVP recommendation** |
| Postgres + pgmq | Средняя, без внешнего брокера (Postgres 15–18; `read(vt,qty)`, visibility timeout, `delete` вместо `archive`) | Тот же VPS flat | Сообщения лежат в таблицах **до явного удаления** → бэкапы содержат payload (спасает только job-id-only); приоритеты S/M/L и aging — своя логика поверх | Если Postgres уже есть; иначе BullMQ проще по приоритетам |
| SQS + контейнеры (pull) | Средняя; очередь ≠ admission (token bucket/позицию делать самим) | Standard $0.40/1M (tier-1 us-east-1), FIFO $0.50/1M, первые 1M/мес free; job-id-only job ≈ Send+Receive+Delete ≈ $1.20/1M jobs (своя арифметика, ESTIMATE) | Payload job-id only → SQS видит только id. Retention min 60 s, max 14 d, default 4 d — ставить малый | Когда уже AWS |
| Cloud Tasks + Cloud Run/VM (push) | Средняя; push обязан проверять подпись/OIDC вызовов | $0 до 1M ops/мес, далее $0.40/1M; `maxDispatchesPerSecond` max 500/queue, `maxConcurrentDispatches` max 5000; HTTP deadline до 30 min; task retention max 31 d | Payload job-id only; retention резать конфигом | Ок при GCP-стеке; pull проще аудитировать |

Общее: очередь не решает admission — slot-then-upload, buckets, semaphore, circuit breaker и честную позицию строит API-слой при любом брокере. Бэкенд не должен превращаться в тяжёлую платформу: один лёгкий API + одна очередь + воркеры на одном/двух VM.

### 9.3 Модель угроз

Residual — качественная оценка после мер на plain VPS (не измерено).

| Угроза | Мера | Остаточный риск |
|---|---|---|
| Инсайдер-оператор / root на хосте | Virtual queue без файла → staging только минуты → destroy after parse; per-job DEK; aggregates-only result с отдельным ключом и TTL; least-privilege + аудит действий оператора | **High на plain VPS.** Root читает RAM/staging в момент обработки; меры сокращают окно и объём, но не закрывают класс — см. §9.4 |
| Скомпрометированный воркер | DEK только на свой lease-job; cgroup CPU/mem/pids на job; без исходящего интернета или allowlist; нет доступа к чужим job; capability token не даёт чужих результатов | **Medium.** Вскрывает текущий обрабатываемый job; соседи защищены per-job ключами и изоляцией процессов |
| Чужие джобы | Result capability = unguessable job_id (≥128 бит); **без батчинга между jobs** на MVP (батчи только внутри job); проверка владения на каждый GET/cancel | **Low** при условии, что token не попадает в логи/Referer/аналитику. Утёкший token = aggregates до TTL — принять как design constraint |
| Перехват сети | TLS везде (клиент→API, внутренние mTLS где возможно), HSTS, upload только по HTTPS | **Low** для пассивного. Операторский TLS-endpoint видит plaintext — это §9.4, а не сеть |
| Логи/бэкапы/снапшоты | Metadata-only логи (allowlist §9.1); queue payload job-id only; Redis без persistence; staging/result вне backup-политики или TTL < backup-цикла; DEK не бэкапится (crypto-shred: ciphertext без ключа бесполезен) | **Medium.** Снапшот в окне обработки может содержать ciphertext и (если не повезло) ключ в памяти. Crypto-shredding работает, только если DEK не попал в ту же копию |
| DoS огромным файлом | Admission до upload; streaming caps compressed/decompressed/ratio/messages; parse/inference таймауты; cgroup kill job-процесса; malformed = terminal без retry | **Low–Medium.** Атакующий максимум жжёт свой слот и бюджет до таймаута; хост не падает при корректных cgroup (проверять load test §10) |
| DoS: slot squatting / queue flooding | Token bucket per session/IP; 1 active job на сессию; slot TTL; глобальный semaphore; честный 429+Retry-After до upload | **Medium.** Анонимный flood с многих IP конкурирует за слоты; защита — лимиты + короткая очередь, не CAPTCHA на MVP |
| Crash-репорты/телеметрия | Core dumps off; crash handler пишет только error_code enum + job_id; **canary-тест** с уникальной строкой в синтетике и grep по логам/дампам (§10) | **Low** если canary зелёный; **Medium** без него — одна строчка лога с исключением парсера может слить фрагмент |

Транспорт и доступ (дополнительно к таблице): TLS; одноразовый job token с коротким сроком; результат только по этому токену; TTL минуты/часы с криптографическим удалением (per-job ключ); без аккаунтов и без email (email — PII и лишняя надёжность хранения); CSP; отсутствие сторонних трекеров на страницах загрузки; воркеры non-root, read-only rootfs, seccomp/cap-drop, запрет исходящей сети, лимиты CPU/RAM/времени, обязательный kill по таймауту; пейлоад очереди — только job id и служебные параметры, не содержимое.

Режимы приватности (бриф, сравнение): **(а)** весь анализ локально в браузере — дефолт для deterministic-статистики; **(б)** серверный анализ, но клиент сначала локально вырезает/псевдонимизирует имена (from_id → хэш), телефоны, emails, ссылки, гео, и на сервер уходит только семплированная обезличенная выборка для NLP — **рекомендуемый дефолт именно для серверного NLP**: from_id-хэш сохраняет агрегаты по участникам, тексты сэмпла обезличены; **(в)** серверный анализ полного файла в эфемерном воркере — только явный opt-in для полных агрегатов, по схеме §9.1. Комбинация (а)+(б) — MVP-рекомендация: локальная статистика сразу, серверное NLP опционально по обезличенному сэмплу; (в) — позже и только с согласием.

### 9.4 Confidential computing: честный сплит

**Plain VPS/контейнеры (доверенная зона = оператор + хост-провайдер):** минимизация окна plaintext, per-job ключи, crypto-shredding staging/result, aggregates-only result, metadata-only логи, изоляция job-процессов. Честное утверждение: «мы не храним исходный файл после обработки и уничтожаем временную копию и ключ результата по TTL».

**Требует confidential computing:**
- **AWS Nitro Enclaves:** enclave без persistent storage/interactive access/external networking; даже root parent-инстанса не имеет доступа в enclave; attestation подписана гипервизором, интеграция с KMS (ключи только аттестованной enclave). Цена: «no additional charges … other than EC2» — скрытая стоимость в том, что parent-инстанс несёт CPU/RAM parent+enclave суммарно, плюс инженерная цена: клиент→enclave шифрование и **проверка attestation на клиенте**, иначе parent остаётся MITM и enclave против оператора почти ничего не даёт.
- **GCP Confidential VM (AMD SEV-SNP):** ключи шифрования памяти только в выделенном железе, гипервизору недоступны; attestation в любой момент у AMD Secure Processor. On-demand доплата (N2D, проверено 2026-12-13): $0.0027502/vCPU-hour + $0.0003686/GiB-hour; своя арифметика ESTIMATE 4 vCPU/16 GiB × 730 h ≈ $12.34/мес surcharge. SEV-SNP защищает от гипервизора **под** гостем, но **не** от root внутри гостевой VM.

**Вывод:** claim «оператор не может прочитать чат» — это уже не VPS, а отдельный этап (enclave + клиентская attestation-проверка + E2E до enclave). На SEV-SNP честно только «защищено от облачного гипервизора», не «от нашей команды с доступом в VM».

**Честные формулировки UI:**
- ✅ «Исходный файл нужен только для обработки. Мы удаляем его временную зашифрованную копию сразу после разбора, а результат храним не дольше 30 минут, затем удаляем и результат, и его ключ.»
- ✅ «Мы не можем гарантировать, что оператор сервера с root-доступом никогда не сможет увидеть файл во время обработки. Поэтому тяжёлый NLP-анализ опционален: локальные статистики считаются на вашем устройстве без отправки файла.»
- ❌ Запрещено: «полностью безопасно», «никто не увидит», «удаление без следов», «end-to-end encrypted» (если TLS терминируется у нас).

---

## 10. План мощности и очереди

### 10.1 Допуск и оценка работы

Клиент сначала спрашивает слот, отправив только размер файла и оценку числа сообщений (не содержимое). Сценарии: **slot-then-upload сразу** — staging-окно минимально, но при длинной очереди файл лежит на сервере долго (противоречие §9); **virtual queue** — файл у клиента, сервер «зовёт» когда слот подходит. Рекомендация — гибрид: ETA ≤ порога → upload сразу после слота; дольше → virtual queue без файла (клиент поллит статус и держит файл локально). Фактические байты сверяются со слотом: превышение declared work > ×1.5 (ESTIMATE policy) → abort загрузки, слот освобождается (иначе атакующий резервирует маленький слот под большой файл).
```
work_units ≈ decompressed_MiB + est_messages/1000        # ESTIMATE, калибруется load test
классы: S ≤10 WU, M ≤50, L >50 (ESTIMATE)
```
На admission — по заявлению клиента; после upload/parse — по факту (байты и сообщения посчитаны потоково).

### 10.2 Воркеры, очередь, справедливость

- 1 процесс-воркер = 1 job одновременно (`concurrency:1`, default BullMQ тоже 1); модель грузится один раз на процесс при старте, файлы read-only; горизонтальный параллелизм — числом процессов, не потоками (CPU-bound inference: oversubscription хуже). Глобальный предохранитель `setGlobalConcurrency(HARD_CAP)` поверх числа процессов.
- cgroup на job-процесс: CPU quota, `memory.max`, pids, wall/CPU timeout; OOM одного job не трогает соседей. Inference-батчи **внутри** job (32–128 сообщений — ESTIMATE); между jobs батчей на MVP нет. На VPS пул всегда тёплый (модель в RAM); managed-вариант — min warm replicas ≥1 или платить cold start; время загрузки модели измерять.
- **Приоритет short-first + anti-starvation:** BullMQ priority 1..2097151, меньшее = выше; **0 = раньше всех prioritized** — ловушка: всем job явный priority ≥1; внутри приоритета FIFO. S-jobs — лучший приоритет; aging поднимает job, прождавший > порога (ESTIMATE 50% max_wait), до top; при W≥3 минимум 1 worker-слот обслуживает aged/L-lane. Позиция в очереди при приоритетах приближённа: показывать класс + ETA-диапазон, а не точный номер.
- **Отмена и идемпотентность:** `DELETE /jobs/{id}` → снимается из очереди/virtual queue, staging+DEK уничтожаются, семафор освобождается; гонка cancel vs lease — идемпотентно (terminal job игнорирует поздний cancel). Повторный `idempotency_key` возвращает тот же job_id/статус; BullMQ уникальный job id это поддерживает, но после auto-removal job исчезает — окно идемпотентности держать ≥ result TTL своей таблицей. `idempotency_key` — клиентский случайный UUID, **не** хэш содержимого (хэш файла = лишняя поверхность).
- **Таймауты/ретраи** — только retryable этапы (§9.1 таблица), с backoff; malformed/oversize без retry. Статус: polling с backoff (2–5 с ESTIMATE) база, SSE опция; ответ `status, class, position≈, eta_range_sec, result_available`.
- **Backpressure:** token bucket per session (1 active; 5 admissions/час ESTIMATE) + per-IP (грубая защита от flood; помнить про NAT — IP-лимит мягкий, жёсткий на сессию); глобальный семафор `running ≤ HARD_CAP`, `waiting ≤ depth_max`; `429 + Retry-After` (секунды до освобождения слота, считать от ETA, не константа) **до** upload; 503 при открытом circuit breaker; глубина очереди и max wait: ETA > max_wait → отказ на admission, файл не принимается.
- **Circuit breaker:** доля retryable ошибок или p95 service time выше порога за окно → admission закрыт, существующие job дорабатывают. Пороги ESTIMATE, калибровать алертами.
- **Метрики для алертов (metadata only):** `queue_depth{class}`, `oldest_waiting_age_sec`, `running`, `admission_rejected_total{reason}`, `job_duration histogram{size_bucket}`, `worker_restart_total`, `breaker_state`, cgroup CPU/mem saturated, `staging_bytes_current`. Алерты ESTIMATE: oldest age > 0.8×max_wait warn, > max_wait page; depth > 80% cap дольше 5 min; CPU >90% при depth>0 дольше 10 min.
- **Деградация UX как фича:** локальные deterministic-статистики доступны сразу и полностью; серверная NLP-секция — placeholder со статусом (в очереди ≈N мин / обработка / cancel). Отказ 429 не блокирует приложение: «сервер занят, повторите через ~N мин; локальный Wrapped уже готов».

### 10.3 Стартовые числа MVP (ESTIMATE) и формула пересчёта

> Гипотетический малый VPS **4 vCPU / 8 GiB RAM, swap off**. Ни одно число не измерено — все под нагрузочный тест.

```
RAM_per_worker   = model_RSS_loaded + runtime_overhead + job_buffer_peak   # измерить, GiB
W (процессов)    = min( vCPU - cores_reserve, floor((RAM_total - RAM_reserve)/RAM_per_worker) )
HARD_CAP_jobs    = W                                  # по 1 job на процесс
cgroup_mem_max   = RAM_per_worker × 1.3               # ESTIMATE коэф-т
lambda (jobs/s)  = W / E[service_sec]                 # Little's law, E[service] — из load test
depth_max        = ceil(lambda × max_wait_sec)        # waiting, без running
slot_ttl_sec     = clamp(2×upload_est + 30, 60, 300)
job_timeout_sec  = clamp(30 + sec_per_WU × WU, 60, 600)
```
Plug-in ESTIMATE: `RAM_per_worker ≈ 1.2 GiB` (допущение), `cores_reserve=1`, `RAM_reserve=2 GiB` → **W = 3**, `HARD_CAP=3`.
Caps: compressed ≤ **25 MiB**, decompressed ≤ **100 MiB**, messages ≤ **200 000**, gzip abort ratio > **100:1**, NLP-батч 32–128 сообщений.
`max_wait = 120 s`; если load test даст медианный service 20 s → `lambda=0.15/s` → `depth_max=18` → старт **20 waiting + 3 running**. Пересчитать по измеренному service.
Admission: 1 active/сессия; 5 admissions/час/сессия; per-IP burst 5, refill 1/min; slot TTL по формуле при мин. полосе 200 KB/s (25 MiB ≈ 125 s → TTL 280 s); result TTL **30 min** (hard cap 60); staging hard cap **10 min**; job_timeout `30 + 3×WU` s clamp [60, 600] — коэффициент заменить измеренным p95.

### 10.4 Нагрузочный тест (синтетика, не реальные чаты)

1. Генератор синтетических экспортов: 1/10/25/100 MiB decompressed, короткие/длинные сообщения, gzip и plain.
2. Throughput vs W=1..8: насыщение CPU, пик RSS/процесс на класс; заменить все ESTIMATE: `RAM_per_worker`, регрессию `service ≈ a + b·MiB + c·messages`, depth по Little.
3. Атаки: gzip bomb (ratio ≫100), truncated JSON, deeply nested, одно поле 50 MB, slow-drip upload, disconnect mid-upload, oversize > slot×1.5.
4. Устойчивость: kill воркера mid-parse/mid-inference (retry-границы §9.1), restart Redis/Postgres (job-id replay), cancel race, дубль `idempotency_key`, шторм admission при полной очереди (429 до upload, осмысленный Retry-After).
5. **Canary non-leakage:** уникальная строка в синтетических сообщениях; после прогона grep по логам, queue payloads, дампам, crash-артефактам — строки быть не должно нигде, кроме кратко памяти воркера.
6. Pass-критерии: хост не OOM-ит, bomb-job не вредит соседу, malformed терминируется без retry, p95 wait ≤ max_wait при depth на капе, слот после cancel освобождается <5 s (ESTIMATE-цель).

---

## 11. Архитектура фронтенда, стек с версиями, бюджет бандла, план тестирования

### 11.1 Фронтенд

Статический Vite + TypeScript (Context7 по Vite: текущий билд с Rolldown в production и async chunk loading с параллельным preload общих чанков при `dynamic import()` — механизм код-сплиттинга). Фреймворк вторичен: prior art chatwrapped доказывает, что vanilla TS+Vite хватает для cards+PNG; если понадобятся полноценные слайд-переходы — React или Vue поверх того же Vite (решение на день разработки, не сейчас). Номер версии Vite в lockfile пинить при реализации (в источниках версии не утверждаю — не выдумывать).

Структура:
- **DOM-shell** (доступность, навигация, контролы): landing/upload, колода (hidden DOM-текст каждого слайда для скринридеров; визуал — canvas), обзор-сетка десктопа, Share Preview с тумблерами приватности, плейсхолдеры серверного NLP.
- **Canvas-слой:** один `renderSlide` (§8.3), preview-canvas текущего слайда, WebGL-фон (§6), noise-тайл по seed.
- **Web Worker парсера:** потоковый парсер (`@streamparser/json` whatwg/plain по источнику), инкрементальные агрегаты батчами в main; второй проход по файлу — OPFS (квота origin, синхронный доступ только в Worker) или повторный `File.slice`-поток.
- **Состояние:** `currentIndex`, aggregates JSON, privacy-тоглы (имена/цитаты/даты), TZ, выбранный период, Deezer-слоты (только метаданные, §7.5). Слайды не пересчитываются при навигации — только перерендер по данным.

### 11.2 Общий стек (версии — только где sourced; остальное пинить lockfile на день разработки)

| Слой | Выбор MVP | Заметки по версиям/источникам |
|---|---|---|
| Frontend | Vite + TS, статика | Rolldown production build + async chunk preload (Context7 `/websites/vite_dev`, 2026-12-13) |
| Парсинг браузер | `@streamparser/json` (+ whatwg) в Worker, `keepStack:false` | npm 0.0.26 (2026-08-21) на дату проверки; альтернатива серверу — `stream-json` (Node) |
| Парсинг сервер | Тот же потоковый подход (Node streams / WHATWG TransformStream) | Лимиты окружения §3.7 |
| API | Тонкий Node/TS stateless (admission, статус, result) | Node-версию пинить при реализации |
| Очередь | BullMQ на Redis (MVP) | `concurrency`/global concurrency/rate limiter/removeOn* — Context7+docs 2026-12-13; альтернативы §9.2 |
| Воркеры | Отдельные процессы, concurrency 1, модель read-only 1 раз на процесс | cgroup на job |
| NLP модели | Классика локально; ONNX опционально (§5) | Кандидаты в таблице §5.3 с размерами/лицензиями |
| Deezer | Свой same-origin прокси + CDN-картинки напрямую | Токен не нужен; юридический гейт §7 |
| Экспорт | Native Canvas (`OffscreenCanvas.convertToBlob` → fallback `toBlob`) | html-to-image 1.11.13 — только fallback (§8) |
| Хостинг | Статика — любой static-host; API+worker+Redis — один маленький VM-контейнер, один регион | Цены/лимиты хостингов *unverified* — проверять на дату деплоя. Два хостинга = две поверхности логов; для приватности проще один оператор логов |

### 11.3 Бюджет бандла — PROPOSAL (не измерено)

- Initial route (landing + upload): **≤120–150 KB gzip** суммарно JS+CSS.
- Worker парсера: отдельный lazy chunk только после выбора файла; в initial не входит.
- PNG-экспорт: lazy `import()` по кнопке Save.
- Шрифты: subset woff2 (кириллица+латиница), **≤40 KB gzip на файл**, lazy/`font-display: swap`, не все веса сразу.
- Шейдеры/WebGL, графики, модели: **0 KB в initial**; каждая тяжёлая зависимость — отдельный chunk с обоснованием. Графики — inline SVG/canvas, не chart-библиотекой. Модели (если браузерные) — 118–279 MB скачиваются только по opt-in и никогда не едут в initial.
- Enforcement: бюджет как CI-гейт на размер initial чанков; превышение = падающая сборка.

### 11.4 План тестирования

- **Парсер/агрегаты:** фикстуры full-account (`chats.list[]`) и single-chat, text string и array, entities всех типов §3.3, reactions есть/нет, `date_unixtime` string|number, service/unsupported, пустой текст, медиа без текста, edited/forwarded, split-файлы; fuzz ручного трекера если выбран; синтетические экспорты размеров 1/10/25/100 MiB (§10.4 генератор переиспользуется).
- **Метрики:** юнит-тесты каждой формулы §4 на фикстурах с известным ответом (streak через границу TZ, median latency с капом 24 ч, log-odds на игрушечном корпусе, initiated_share в группе).
- **Браузеры/устройства:** iOS Safari (jetsam-порог §3.7 — большой файл потоковым путём в Worker, без накопления сообщений), Android Chrome, desktop Chrome/Firefox/WebKit; Telegram WebView iOS/Android/Web отдельно для share/download/Deezer-аудио/WebGL. Golden-скриншоты экспорта (§8.5) + a11y-проверки (контраст scrim по палетте, reduced-motion статичный кадр, клавиатурная навигация десктопа по APG carousel).
- **Сервер:** нагрузочный тест §10.4 целиком (включая canary non-leakage); privacy-регрессия: grep canary-строки по логам/очереди/дампам после каждого прогона.
- **Обезличенные реальные экспорты:** только свои собственные или явно согласованные; синтетика — основной объём (реальные чаты чужих людей в тесты не тащить).

---

## 12. Prior art: reuse vs build

Активность = `pushed_at` GitHub API + stars/license, фетч 2026-12-13. `license: null` = GitHub API не определил лицензию, а не «код свободен».

| Name | Link | Активность | Лицензия | Reuse | Опасно |
|---|---|---|---|---|---|
| TGWRDSKTP (iwannasome) | github.com/iwannasome/TGWRDSKTP | 10★, pushed 2026-10-19 | MIT | Ближайший русскоязычный аналог: локальный импорт JSON/HTML, до 14 слайдов + Credits, Share Preview, маскировка имён/цитат/дат перед PNG/PDF, «свои» по `from_id`. Продуктовые правила приватности — брать как референс | Electron+React+Python+SQLite — desktop, не web; UTC+3 зашит в правила — для web явная TZ-логика обязательна |
| chatwrapped (baditaflorin) | github.com/baditaflorin/chatwrapped | 0★, pushed 2026-12-07 | MIT | Эталон минимальной архитектуры: Vite+TS, чистые `parse.ts`/`stats.ts`, text string+array, PNG через html-to-image, sample data, GitHub Pages без backend | Нет серверного NLP, Deezer, маскирования; «zero network requests with your data» — заявление автора, не аудит |
| tg-wrapped (hunderaweke) | github.com/hunderaweke/tg-wrapped | 7★, pushed 2025-12-31 | GPL-3.0 | Go/Gin API, Redis/Minio паттерн, метрики канала | **Не про свой экспорт**: `gotd/td` логин в Telegram API — риск ToS/бана принципиально иной; синхронная обработка блокирует запросы (признано в README); copyleft |
| telegram_wrapped (posilya) | github.com/posilya/telegram_wrapped | 0★, pushed 2026-09-22, сайт tg-wrapped.posilya.ru | null | Публичный сайт «Your results of the year» — паттерн web-формы | Детали загрузки/приватности *unverified* без аудита; без лицензии переиспользовать нельзя |
| telegram-wrapped-bot (deadman96385) | github.com/deadman96385/telegram-wrapped-bot | 0★, 1 commit, pushed 2025-12-07 | null | Python: streaming-парсинг через `ijson`, SQLite, 12 text-card, achievements | Один коммит, нет лицензии — только идеи; модель «бот в чате» ≠ «свой экспорт» |
| Telegram-Whatsapp-Wrapped (AndreaRiboni) | github.com/AndreaRiboni/Telegram-Whatsapp-Wrapped | 10★, pushed 2023-12-09 | MIT | NLP-меню: LDA, sentiment/emotion, reply-time, heatmap — референс серверного NLP | Мёртв с 2023, Jupyter; LDA/sentiment по частным сообщениям — главный юридический/этический риск, а не готовая фича |
| tgex (outslept; ранее chatlyzer) | github.com/outslept/tgex | 0★, pushed 2026-12-07 | null | Zero-dependency TS CLI для result.json: counts, media, peak weekday+hour | Репозиторий переименован — линковать канонический; нет лицензии; CLI, не web |
| telegram-chat-stats (uqe) | github.com/uqe/telegram-chat-stats | 0★, pushed 2026-04-26 | null | TS+Bun, HTML-графики, фильтры, `raw_metrics.json` | Нет лицензии, Bun-специфика; копирует result.json в `results/` — плохой паттерн приватности для web |
| telegram-chat-analyzer (brrssm) | github.com/brrssm/telegram-chat-analyzer | 1★, pushed 2026-10-15 | MIT | Split exports, `--anonymize` (Person N), median reply-time, пороги awards ≥20 сообщений — честные определения метрик | Сам README предупреждает: `--anonymize` **не** анонимизирует текст и top words. Python CLI |
| telegram-analyzer (orangepony4) | github.com/orangepony4/telegram-analyzer | 6★, pushed 2026-11-12, GitHub Pages | MIT | Браузерный анализ: progress/Cancel import, reply timing, word segmentation для CJK | Широкий scope (charts/tables/CSV) раздувает bundle; брать выборку метрик, не весь UI |
| spotify-wrapped (AnasImloul) | github.com/AnasImloul/spotify-wrapped | 10★, pushed 2026-11-23 | null | Актуальный Wrapped UX (wrapped.imloul.com) | Нет лицензии; Spotify API/брендинг на Deezer автоматически не переносится |
| spotify-insights (cephalization) | github.com/cephalization/spotify-insights | 3★, pushed 2026-12-10 | MIT | Remix 3/Bun клон, «wrapped every minute» | Создан 2026-12-01 — нет истории; права третьих лиц не решены |
| spotiwrap (trygitcord) | github.com/trygitcord/spotiwrap | 5★ (API), pushed 2025-08-25 | MIT | Интерактивный top UI, Vercel | Устаревание 2025-08; чужие треки/обложки — права третьих лиц |
| wrapped (mikaeladev) | github.com/mikaeladev/wrapped | 1★, pushed 2024-01-12 | null | Минимальный клон топов | Мёртв, нет лицензии |
| spotify-wrapped-enhanced (Selenuix) | github.com/selenuix/spotify-wrapped-enhanced | **404** при фетче 2026-12-13 | — | — | Репозиторий ушёл/переименован/приватен; не опираться |

**Вывод:** зрелого web-сервиса «upload full-account result.json → серверный NLP → Deezer → PNG» в выборке нет. Ближе всего комбинация: TGWRDSKTP (правила маскирования/Share Preview) + chatwrapped (лёгкая браузерная архитектура) + telegram-chat-analyzer (split exports, честные метрики) + tgex (zero-dep парсинг). **Reuse:** идеи, тесты определений, sample-генераторы (под MIT при соблюдении лицензии). **Build:** всё перечисленное в §§4–11 — клонов под нашу задачу нет.

### Право и приватность шеринга (важно для UI)

- **Свой экспорт — разрешённая механика:** официальная схема Telegram описывает экспорт через Desktop (Settings > Advanced > Export Telegram data) в JSON/HTML; `result.json` содержит `personal_information` (включая телефон/username), contacts, chats с `from/from_id/date_unixtime/text/text_entities/reply_to_message_id`.
- **Telegram Content Licensing ToS — риск серверного NLP:** доступ к user-generated content для целей кроме ordinary legitimate intended use запрещён; scraping/indexing/harvesting/aggregation для train/fine-tune/validate/benchmark/deployment AI/ML «firmly prohibits», исключение — только явное информированное продолжающееся согласие **всех** релевантных пользователей и только для конкретного чата. Вывод (не юридическое заключение): локальный детерминированный подсчёт своего экспорта — самая защищаемая трактовка; отправка текстов собеседников на чужой сервер, корпус, обучение/инференс LLM по ним — серая зона с прямым текстом запрета про AI и aggregation. Поэтому: NLP opt-in, без обучения, без корпуса, с автоудалением входа job; псевдонимизация сэмпла на клиенте (§9.3 режим б).
- **Данные собеседников в PNG:** имена, `from_id`, тексты, медиа других людей; в full export — ещё и их контакты. Деанонимизация возможна даже без фамилии: уникальная цитата гуглится, дата+час+малый чат идентифицируют, top words часто содержат имена/внутренние шутки (brrssm честно пишет, что его `--anonymize` текст не чистит). Смягчение по паттерну TGWRDSKTP: независимые тумблеры «скрыть имена (Person N)», «скрыть цитаты», «убрать точные даты», Share Preview именно экспортируемого набора, подавление слайдов при малой выборке, «свои» по `from_id`. **Отказ от цитат по умолчанию.**
- **Формулировки UI без ложных абсолютов.** Нельзя: «100% приватно», «данные никогда не покидают устройство» (если есть серверный режим), «полностью анонимно». Можно: «В локальном режиме файл читается в браузере и никуда не отправляется, пока вы не включите серверный анализ. Серверный режим получит только [агрегаты/выборку], удалит вход после обработки и не использует тексты для обучения. Публикация PNG всё равно может идентифицировать участников по содержанию — проверьте Share Preview». Плюс: нет аналитики/телеметрии по умолчанию, нет логов с текстом, CSP без чужих скриптов — иначе даже «локальный» режим не локальный.
- **Deezer:** см. гейт §7 — главный юридический риск фичи треков.
- **Bot/userbot-пути не равны своему экспорту:** продукт идёт только путём «пользователь сам приносит свой Desktop-экспорт».
- **Прочее:** trademark «Spotify Wrapped»/«Telegram Wrapped» в названии; timezone экспорта против пользовательской; вредоносный result.json (лимиты, таймауты воркера, санитизация top words при рендере в HTML).

---

## 13. Роадмап, риски, открытые вопросы

### MVP (v1)
- Локальный путь полностью: upload (full + single + split), потоковый Worker-парсинг, агрегаты, колода §4 без NLP-опций (слайды 1–15, 19), canvas-рендер, экспорт PNG, шеринг, Share Preview с тумблерами, Zip-архив.
- Адаптив мобильный+десктоп (§6.3), WebGL-фон с лестницей деградации, container queries, клавиатура/обзор.
- Deezer **в форме, одобренной по гейту §7** (metadata-only или с одобрением): прокси-поиск, слоты, хранение метаданных; playback/covers_in_png — фича-флаги по решению.
- Сервер (лёгкий): admission/virtual queue по §9–10, BullMQ/Redis, воркеры с эфемерным staging; серверное NLP — только обезличенный сэмпл (режим б) и только opt-in, с placeholder-UX.
- Тесты: §11.4 + нагрузочный §10.4 с canary.

### Далее (v2)
- Браузерный ONNX-enrichment (opt-in) после собственного RU-замера скорости/качества; конвертация RU-моделей sismetanin при разрешённой лицензии.
- Серверный полный парсинг (режим в) как явный opt-in; Receipts по месяцам для ML-слайдов.
- Chat Twin / Wrapped Party в Telegram (требует opt-in обеих сторон и отдельной правовой проработки).
- Горизонтальный экспорт 1920×1080 — только при канале 16:9.
- Видеоэкспорт (WebCodecs+Mediabunny) после параметризации анимации временем `t`.

### Вне scope
- Bot/userbot доступ к чужим чатам; обучение моделей на пользовательских чатах; хранение сырого чата где-либо устойчиво; аккаунты/email; аналитика поведения; глубокая LLM-семантика по каждому сообщению; восстановление личностей анонимных админов; гарантии «оператор не увидит» на plain VPS.

### Риски (приоритет)
1. **🔴 Deezer Terms 2026-10-27** против фичи треков на слайдах (§7) — гейт до разработки.
2. **🟠 Telegram Content Licensing** против серверного NLP по текстам собеседников (§12) — mitigations: локальный дефолт, обезличенный сэмпл opt-in, без обучения/корпуса.
3. **🟠 RU NLP качество и лицензии:** готового RU ONNX нет, часть лицензий NC/не указана (§5.3) — ML-слайды могут оказаться слабее обещания; честная маркировка сэмпла обязательна.
4. **🟡 iOS Safari память/jetsam** на больших экспортах (§3.7) — потоковый Worker обязателен; накопление сообщений запрещено архитектурно.
5. **🟡 Ручная текстовая вёрстка canvas** — трудозатраты и QA (§8); DPR/шрифты/WebGL в Telegram WebView непредсказуемы без матрице устройств.
6. **🟡 Стабильность форматов Telegram:** reactions/`forwarded_from_id`/rich messages в dev, stable-трекинг не подтверждён (§3.5) — парсер обязан деградировать gracefully.
7. **🟢 Очередь под всплеском:** числа §10.3 — ESTIMATE до нагрузочного теста; без него не обещать ETA.

### Открытые вопросы (требуют проверки, не гадания)
1. Deezer: одобрение и допустимая форма фичи (гейт §7); точная attribution-строка (за логином); региональная доступность каталога для RU-IP через прокси.
2. Wrapped 2026: точный порядок слайдов — только ручной проход приложения.
3. Telegram stable: в каких релизах появились reactions (2024-09-30 dev), `forwarded_from_id` (2025-11-24 dev), rich messages (2026-07 dev); что пишется в `author` для anonymous admin.
4. `me` в single-chat экспорте без `personal_information` — надёжен ли эвристический from_id.
5. Deezer CDN в реальном Telegram WebView: ACAO `*` подтверждён пробами fetch, но Referer-check и taint в WebView — только устройством (§7.3, §11.4).
6. RU-модели: выбор кандидата после собственного замера скорости/качества на чат-сленге (§5.3 план); license-выводы по sismetanin/Cardiff (не указаны в карточках).
7. Период по умолчанию для много-летних экспортов (весь vs последний год) — продуктовое решение; формулы §4 от него не зависят.
8. Шаримые лимиты Web Share и blob-поведение в текущих Telegram-клиентах (§8.4 — проверить на устройствах).

---

## 14. Приложение: источники со ссылками и датами обращения

Все источники открыты/проверены **2026-12-13**, если не указана иная дата (публикации/замера). Группы по разделам; полные URL.

**A. Spotify Wrapped (§2)**
- 2026 UX: https://newsroom.spotify.com/2026-12-02/2026-wrapped-user-experience/
- 2026 hub: https://newsroom.spotify.com/2026-wrapped/ ; media kit: https://newsroom.spotify.com/media-kit/2026-wrapped-media-kit/
- Receipts/Explained 2026: https://newsroom.spotify.com/2026-12-02/wrapped-explained-listening-receipts/
- Sound Status + Listening Place: https://newsroom.spotify.com/2026-12-02/wrapped-listening-place-sound-status/
- Audio Twin: https://newsroom.spotify.com/2026-12-02/wrapped-audio-twin/
- Wrapped Party 2026: https://newsroom.spotify.com/2026-12-02/2026-wrapped-party-how-to/
- Behind the Handcrafted Design 2026 (2026-12-04): https://spotifyselects.substack.com/p/behind-the-handcrafted-design-of-93b
- Support Wrapped (период 1 Jan–15 Nov 2026, eligibility): https://support.spotify.com/us/article/spotify-wrapped/
- 2025 UX: https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/ ; методология: https://newsroom.spotify.com/2025-12-03/how-your-wrapped-is-made/ ; кампания: https://newsroom.spotify.com/2025-12-03/wrapped-marketing-campaign/ ; дизайн (2025-12-04): https://spotifyselects.substack.com/p/designing-2025-wrapped-turning-a
- 2024 UX: https://newsroom.spotify.com/2024-12-04/wrapped-user-experience-2024/ ; 10 years/design: https://newsroom.spotify.com/2024-12-04/10-years-spotify-wrapped/
- 2023 UX: https://newsroom.spotify.com/2023-11-29/wrapped-user-experience-2023/ ; дизайн: https://newsroom.spotify.com/2023-11-29/wrapped-design-marketing-brand-creative-inside-spotify/
- Spotify Mix (2024-05-22): https://newsroom.spotify.com/2024-05-22/introducing-spotify-mix-our-new-and-exclusive-font/ ; Dinamo: https://abcdinamo.com/news/spotify
- Вторично (кириллические семейства web-плеера): https://font-inspector.com/fonts-used-by/spotify (2026-09-20) ; https://www.fonttoolbox.com/tools/website-font-finder/open.spotify.com (2026-09-29)
- Шрифты-аналоги: https://fonts.google.com/specimen/Manrope/glyphs ; https://www.sharanda.com/manrope ; https://fonts.google.com/specimen/Unbounded ; https://www.nan.xyz/fonts/unbounded/ ; https://fonts.google.com/specimen/Onest ; критика кириллицы: https://type.today/en/journal/neo (2024-03-19)
- Вторично: палитра 2025 https://elements.envato.com/learn/spotify-wrapped-design-aesthetic

**B. Telegram экспорт и парсинг (§3)**
- Официальная схема: https://core.telegram.org/import-export
- Dev-код сериализации: https://raw.githubusercontent.com/telegramdesktop/tdesktop/dev/Telegram/SourceFiles/export/output/export_output_json.cpp
- Reactions PR: https://github.com/telegramdesktop/tdesktop/pull/28252.diff (merge 2024-09-30)
- `forwarded_from_id`: https://github.com/telegramdesktop/tdesktop/commit/4eee00d95e411071f275eab45b2c57f20a21c2cc (2025-11-24)
- История коммитов файла: https://github.com/telegramdesktop/tdesktop/commits/dev/Telegram/SourceFiles/export/output/export_output_json.cpp
- Context7: `/uhop/stream-json` https://github.com/uhop/stream-json ; `/juanjodiaz/streamparser-json` https://github.com/juanjodiaz/streamparser-json
- npm `@streamparser/json` v0.0.26 (2026-08-21): https://www.npmjs.com/package/%40streamparser/json ; clarinet v0.12.6 (2023-08-24): https://www.npmjs.com/package/clarinet
- WebKit iOS soft-limit/jetsam: https://bugs.webkit.org/show_bug.cgi?id=277848 (коммент. 2024-08-09)
- Cloudflare Workers limits (128 MB/isolate): https://developers.cloudflare.com/workers/platform/limits/
- Vercel Functions limits: https://vercel.com/docs/functions/limitations ; https://vercel.com/docs/functions/configuring-functions/memory (ред. 2026-07/08)
- Вторично (Chrome heap ~4×): https://jsoneditor.net/blog/large-json-files (2026-05-24) — помечено не подтверждено
- Bot API `sender_chat` (контекст): https://core.telegram.org/bots/api/types/message

**D. NLP (§5)**
- Context7: `/huggingface/transformers.js` pipelines https://github.com/huggingface/transformers.js/blob/main/packages/transformers/docs/source/pipelines.md , README https://github.com/huggingface/transformers.js/blob/main/README.md ; `/microsoft/onnxruntime` JSEP https://github.com/microsoft/onnxruntime/blob/main/docs/JSEP_Deprecation.md ; WebGPU guide https://huggingface.co/docs/transformers.js/guides/webgpu
- Модели (API `?blobs=true`, размеры по файлам onnx/): Xenova distilbert sentiments https://huggingface.co/api/models/Xenova/distilbert-base-multilingual-cased-sentiments-student?blobs=true ; lxyuan оригинал (Apache-2.0) https://huggingface.co/api/models/lxyuan/distilbert-base-multilingual-cased-sentiments-student?blobs=true ; Xenova bert sentiment https://huggingface.co/api/models/Xenova/bert-base-multilingual-uncased-sentiment?blobs=true ; nlptown https://huggingface.co/api/models/nlptown/bert-base-multilingual-uncased-sentiment?blobs=true ; Cardiff https://huggingface.co/api/models/cardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual?blobs=true и датасет https://huggingface.co/datasets/cardiffnlp/tweet_sentiment_multilingual ; sismetanin https://huggingface.co/api/models/sismetanin/xlm_roberta_base-ru-sentiment-rusentiment?blobs=true и README https://huggingface.co/sismetanin/xlm_roberta_base-ru-sentiment-rusentiment/raw/main/README.md ; tabularisai https://huggingface.co/api/models/tabularisai/multilingual-sentiment-analysis?blobs=true ; Horizon small https://huggingface.co/api/models/Horizon-Labs/multilingual-sentiment-small?blobs=true и base card https://huggingface.co/Horizon-Labs/multilingual-sentiment-base ; e5-small https://huggingface.co/api/models/Xenova/multilingual-e5-small?blobs=true , https://huggingface.co/intfloat/multilingual-e5-small/tree/main/onnx ; LID https://huggingface.co/api/models/onnx-community/xlm-roberta-base-language-detection-ONNX?blobs=true , https://huggingface.co/onnx-community/xlm-roberta-base-language-detection-ONNX ; seara rubert-tiny2 https://huggingface.co/api/models/seara/rubert-tiny2-ru-go-emotions?blobs=true ; fyaronskiy https://huggingface.co/api/models/fyaronskiy/deberta-v1-base-russian-go-emotions?blobs=true , сравнение https://huggingface.co/fyaronskiy/ruRoberta-large-ru-go-emotions ; proxy3d https://huggingface.co/api/models/proxy3d/multi-motions-28?blobs=true , https://huggingface.co/proxy3d/multi-motions-28
- Лексиконы: RuSentiLex CC BY-NC-SA https://dmafanasyev.github.io/rulexicon/reference/hash_rusentilex_2017.html ; RusEmoLex https://journals.rudn.ru/linguistics/article/view/46249 ; Emoji Sentiment Ranking https://www.clarin.si/repository/xmlui/handle/11356/1048 , https://kt.ijs.si/data/Emoji_sentiment_ranking/
- Скорость (прокси, не RU/chat): https://localmode.ai/bench ; https://huggingface.co/posts/Xenova/906785325455792 (2024-03-09) ; https://www.sitepoint.com/webgpu-vs-webasm-transformers-js/ (2026-02-25)

**E. Фоны и адаптив (§6)**
- Bundle: IndieCore (2026-11-16) https://www.indiecore.net/blog/phaser-tree-shaking-vs-pixijs-bundle-size/ ; WebCodingCenter (замеры 26.09.2026) https://webcodingcenter.com/webgl/webgl-libraries-engines-and-platform-exports--comparing-the-libraries-by-license-size-and-use-case.html ; BundleCheck three 0.187.0 https://bundlecheck.dev/v1/api/size?package=three ; форум three.js (2025-11-03) https://discourse.threejs.org/t/8kb-gzipped-size-increase-in-0-181-0-recommendation-on-tooling-to-analyze-package-size/87880 ; BundleCheck p5 2.4.0 https://bundlecheck.dev/v1/api/size?package=p5
- Context7: PixiJS https://github.com/pixijs/pixijs/blob/dev/src/app/__docs__/app.md ; Three.js https://github.com/mrdoob/three.js/blob/dev/docs/pages/Renderer.html.md
- MDN: container queries https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries ; length (svh/dvh) https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/length ; env() https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/env ; prefers-reduced-motion https://developer.mozilla.org/en-US/docs/Web/CSS/At-rules/@media/prefers-reduced-motion ; feTurbulence https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/feTurbulence
- WCAG 2.2 (2024-12-12): https://www.w3.org/TR/WCAG22/ ; APG carousel: https://www.w3.org/WAI-ARIA/apg/patterns/carousel/
- Telegram Bot API story photo 1080×1920: https://core.telegram.org/bots/api/types/inputstorycontentphoto.md
- Эвристики шейдеров: https://www.designlounge.live/p/webgl-shader-hero ; относительная нагрузка шума (2026-07-17) https://patio.garden-eight.com/en/notes/fragment-shader-noise/ ; https://www.mysimulator.uk/content/tutorials/procedural-textures-tutorial.html (2026-07-03) ; mediump https://rationalgo.ai/resources/app-builder/ui-and-motion/glsl-shader-background-with-ai

**F. Deezer (§7)**
- Живые пробы `https://api.deezer.com/search/track`, `/track/{id}`, `/album/{id}/image` (execute fetch с Origin-заголовками, 2026-12-13) — поля, `preview` TTL≈900 с, CORS, `preview=""` id 4455024141/4455024191, `readable:false` id 3606516042, лимиты limit/index
- Страницы с логин-заглушкой: https://developers.deezer.com/api , https://developers.deezer.com/api/track , https://developers.deezer.com/api/search/track
- Guidelines: https://developers.deezer.com/guidelines ; getting_started: https://developers.deezer.com/guidelines/getting_started ; logo: https://developers.deezer.com/guidelines/logo
- Terms of Use (обновлены 27.10.2026): https://developers.deezer.com/termsofuse
- Context7: `/websites/deezer-python_readthedocs_io_en_stable_api_reference` — https://deezer-python.readthedocs.io/en/stable/api_reference/resources/track.html
- Вторично (окт. 2026): https://cors.dev/guides/deezer-api-cors (нет ACAO на api, `*` на preview CDN, exp 900 с, error HTTP 200 code 4, квота 50/5 с) — помечено вторичным; https://apis.io/rate-limits/deezer/deezer-rate-limits/ (2026-05-08, сам источник: not verified); квота от сотрудника Deezer (2015): https://stackoverflow.com/questions/28264392

**G. Экспорт (§8)**
- MDN: Web Share API https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API ; share() https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share ; canShare() https://developer.mozilla.org/en-US/docs/Web/API/Navigator/canShare ; Canvas https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API ; CORS-images https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image ; fonts https://developer.mozilla.org/en-US/docs/Web/API/Document/fonts ; toBlob https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob ; convertToBlob https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/convertToBlob
- HTML Standard (обновлён 2026-12-12), canvas security: https://html.spec.whatwg.org/multipage/canvas.html
- web.dev share files: https://web.dev/articles/files/share-files
- Context7: `/bubkoo/html-to-image` https://github.com/bubkoo/html-to-image/blob/master/src/clone-node.ts ; `/niklasvh/html2canvas` https://github.com/niklasvh/html2canvas/blob/master/docs/configuration.md , https://github.com/niklasvh/html2canvas/blob/master/docs/faq.md ; форк https://github.com/yorickshan/html2canvas-pro
- html-to-image README: https://github.com/bubkoo/html-to-image ; npm latest 1.11.13: https://registry.npmjs.org/html-to-image/latest ; abandoned-классификация: https://lastseen.dev/npm/html-to-image (2026-12-12)
- oklch: https://github.com/niklasvh/html2canvas/pull/3236 (обновлён 2026-02-27), issues #3148/#3150/#3269
- Тесты библиотек (Chrome 155, 2026-10-15, вендор с disclosure): https://renderscreenshot.com/blog/html-to-image-javascript (2026-04-16) ; https://renderscreenshot.com/blog/javascript-screenshot-webpage (2026-09-04)
- Monday eng (2025-08-12): https://engineering.monday.com/capturing-dom-as-image-is-harder-than-you-think-how-we-solved-it-at-monday-com/
- WebGL захват: https://webglfundamentals.org/webgl/lessons/webgl-tips.html
- Deezer CORS вторично: https://cors.dev/guides/deezer-api-cors ; паттерн URL обложек https://docs.rs/deezer-client/latest/src/deezer_client/deezer/private/page.rs.html ; Referer-утверждение (слабо) https://git.canadabot.net/canadabot/SoulSync/commit/9f800efcc9396a0785d1acb613651c5252608055 (2026-07-09)
- WebGL security вторично (нояб. 2026): https://www.irurueta.com/graphics-games/webgl/security-cors-and-privacy.html
- Telegram Mini Apps (downloadFile/shareMessage, Bot API 8.0+): https://core.telegram.org/bots/webapps ; blob-баг WebView: https://bugs.telegram.org/c/43402 (2024-09-06) — актуальность не подтверждена
- Вторично Web Share лимиты: https://progressivewebapps.com/capabilities/web-share/ (2026-09-25) — не подтверждено по MDN; блог TG share (2024-07-23): https://akhromieiev.com/how-to-share-file-in-telegram-mini-app/ — не подтверждено
- JSZip: https://stuk.github.io/jszip/documentation/api_jszip/generate_async.html ; Mediabunny https://mediabunny.dev/ ; webm-muxer migration https://vanilagy.github.io/webm-muxer/MIGRATION-GUIDE.html ; ffmpeg.wasm разбор https://martindelophy.hashnode.dev/where-ffmpeg-wasm-fits-and-doesn-t-in-a-browser-based-video-editor.md

**H+I. Сервер, очередь, безопасность (§§9–10)**
- OWASP File Upload: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- BullMQ: concurrency https://docs.bullmq.io/guide/workers/concurrency ; auto-removal https://docs.bullmq.io/guide/queues/auto-removal-of-jobs ; rate limiting https://docs.bullmq.io/guide/rate-limiting ; prioritized https://docs.bullmq.io/guide/jobs/prioritized ; global concurrency https://docs.bullmq.io/guide/queues/global-concurrency (Context7 `/websites/bullmq_io`, 2026-12-13)
- SQS pricing: https://aws.amazon.com/sqs/pricing/ (CSV 2026-12-10) ; quotas/retention: https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html
- Cloud Tasks pricing: https://cloud.google.com/tasks/pricing ; quotas: https://docs.cloud.google.com/tasks/docs/quotas ; rate limits: https://docs.cloud.google.com/tasks/docs/configuring-queues
- Nitro Enclaves: https://aws.amazon.com/ec2/nitro/nitro-enclaves/
- GCP Confidential VM (SEV-SNP) + pricing: https://docs.cloud.google.com/confidential-computing/confidential-vm/docs/confidential-vm-overview ; https://cloud.google.com/confidential-computing/confidential-vm/pricing
- pgmq: https://github.com/pgmq/pgmq/
- MDN 429/Retry-After: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429

**J. Prior art и право (§12)**
- Telegram: https://core.telegram.org/import-export ; ToS https://www.telegram.org/tos ; Content Licensing https://telegram.org/tos/content-licensing ; API Terms https://core.telegram.org/api/terms
- Deezer Terms (2026-10-27): https://developers.deezer.com/termsofuse ; Guidelines: https://developers.deezer.com/guidelines
- Репозитории (страница + `api.github.com/repos/…`, фетч 2026-12-13): TGWRDSKTP https://github.com/iwannasome/TGWRDSKTP ; chatwrapped https://github.com/baditaflorin/chatwrapped ; tg-wrapped https://github.com/hunderaweke/tg-wrapped ; telegram_wrapped https://github.com/posilya/telegram_wrapped ; telegram-wrapped-bot https://github.com/deadman96385/telegram-wrapped-bot ; Telegram-Whatsapp-Wrapped https://github.com/AndreaRiboni/Telegram-Whatsapp-Wrapped ; tgex https://github.com/outslept/tgex ; telegram-chat-stats https://github.com/uqe/telegram-chat-stats ; telegram-chat-analyzer https://github.com/brrssm/telegram-chat-analyzer ; telegram-analyzer https://github.com/orangepony4/telegram-analyzer ; spotify-wrapped https://github.com/AnasImloul/spotify-wrapped ; spotify-insights https://github.com/cephalization/spotify-insights ; spotiwrap https://github.com/trygitcord/spotiwrap ; wrapped https://github.com/mikaeladev/wrapped ; spotify-wrapped-enhanced — 404 на дату проверки
- Context7: Vite `/websites/vite_dev` (Rolldown, async chunk preload), BullMQ `/taskforcesh/bullmq` — номера версий Context7 не дал, в отчёте не выдумываются

---

*Конец отчёта. Критерий готовности из брифа: стек выбран (§11), все слайды описаны формулами для обеих ориентаций (§4, §6.3), Deezer подключён без сюрпризов с CORS (§7.3 — с юридическим гейтом §7), WYSIWYG-экспорт PNG (§8), серверный анализ без записи сырого чата на диск и без утечек в логи (§9), всплеск пользователей — в честную очередь с ETA (§10). Открытые проверки собраны в §13.*
