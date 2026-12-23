# Деплой на VPS: wrapped.madebykowie.ru

Дата: 2026-12-23. Схема: один VPS, Docker Compose, два сервиса в приватной сети `172.28.0.0/24`:

- `api` — FastAPI/uvicorn (`server/Dockerfile`), порт 8000 наружу **не** публикуется; `TRUSTED_PROXIES=172.28.0.2/32` (доверяет только Caddy).
- `caddy` — HTTPS (Let's Encrypt автоматически), статика `web/dist` с SPA-fallback, `/s1.html`, прокси `/api/*` на `api:8000`. Публикует только 80/tcp, 443/tcp, 443/udp.

Образы закреплены по digest: `node:26.15.1-bookworm-slim`, `python:3.13-slim-bookworm`, `caddy:2.11.9-alpine`, `ghcr.io/astral-sh/uv:0.12.5`. `flags.json` в git не попадает и монтируется в контейнер только на чтение. Ссылки хранятся в SQLite на именованном томе `tgwrapped_links_data` (`/data/links.sqlite3`, WAL, `secure_delete=ON`, TTL 7 дней) и переживают перезапуск/пересоздание контейнера.

## 1. DNS

У регистратора/DNS-провайдера создайте запись:

- `A wrapped.madebykowie.ru -> <IPv4 вашего VPS>`;
- `AAAA` — только если у VPS реально настроен IPv6; иначе не создавайте.

Прокси/CDN (например, оранжевое облако Cloudflare) **не включайте**: Caddy должен получать HTTP-01/TLS-ALPN напрямую и видеть реальный IP клиента. Проверка с VPS или локальной машины:

```bash
dig +short wrapped.madebykowie.ru A
dig +short wrapped.madebykowie.ru AAAA
```

Дождитесь, пока имя резолвится в IP VPS.

## 2. Проверка портов, firewall и Docker

На VPS:

```bash
sudo ss -ltnp | grep -E ':(80|443)(\s|$)' || echo "80/443/tcp свободны"
sudo ss -lunp | grep -E ':443(\s|$)' || echo "443/udp свободен"
sudo lsof -i :80 -i :443 2>/dev/null || true
```

Если 80/443 заняты другим веб-сервером (nginx, apache2, системный caddy, certbot standalone), остановите и отключите его (если он не обслуживает другие сайты):

```bash
sudo systemctl disable --now nginx apache2 caddy 2>/dev/null || true
```

Firewall (UFW):

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw status
```

В панели VPS/облака (security group) откройте входящие TCP 80, TCP 443 и UDP 443; SSH 22 оставьте только для своих IP. Порт 8000 **не** открывайте. Учтите, что Docker публикует порты через свои правила iptables в обход части настроек UFW, поэтому ограничивайте входящие также на уровне security group провайдера.

Проверьте Docker (если не установлен — установите официальным скриптом):

```bash
docker --version && docker compose version
# только если Docker ещё нет:
curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
sudo sh /tmp/get-docker.sh
sudo usermod -aG docker "$USER"
newgrp docker
```

## 3. Клон репозитория и `flags.json`

```bash
sudo mkdir -p /opt/tgwrapped
sudo chown "$USER":"$USER" /opt/tgwrapped
git clone <URL_РЕПОЗИТОРИЯ> /opt/tgwrapped
cd /opt/tgwrapped
git log -1 --oneline
```

Создайте `flags.json` (он в `.gitignore`, коммитить его нельзя). Контейнер `api` работает под uid 10001, поэтому файл должен быть читаемым (например, `644`):

```bash
cat > flags.json <<'JSON'
{
  "soundtrack": true,
  "serverNlp": false,
  "links": true
}
JSON
chmod 644 flags.json
```

Значения:

- `soundtrack: true` — прокси Deezer `/api/search` и `/api/track`; рычаг для аварийного выключения музыки/поиска.
- `serverNlp: false` — `/api/tone` и модель Thymos (L4) не включены. Включать только после готовности L4 (согласие, обезличивание, скачанная модель и её монтирование в контейнер); в текущем compose модели не монтируются.
- `links: true` — шифрованные ссылки `/api/w` на 7 дней (текущий сервер их поддерживает; SQLite на томе `links_data`, ссылки переживают перезапуск). Поставьте `false`, чтобы временно отключить создание/чтение ссылок.

## 4. Запуск

```bash
cd /opt/tgwrapped
docker compose config -q
docker compose up -d --build
docker compose ps
```

Первая сборка скачивает базовые образы и зависимости (Node/pnpm для фронтенда, Python/uv для API), поэтому занимает несколько минут. Docker создаёт именованный том `tgwrapped_links_data` и монтирует его в `api` как `/data` (каталог в образе принадлежит uid 10001). Caddy стартует после того, как `api` станет `healthy`, и запрашивает сертификат Let's Encrypt.

Логи:

```bash
docker compose logs --tail=100 caddy
docker compose logs --tail=100 api
```

Дождитесь в логах Caddy успешного получения сертификата, а в `docker compose ps` — статуса `healthy` у `api`.

## 5. Проверка

```bash
curl -fsS https://wrapped.madebykowie.ru/ | head -c 200
curl -fsS https://wrapped.madebykowie.ru/api/config
```

Ожидается HTML и JSON вида `{"soundtrack":true,"serverNlp":false,"links":true}`.

Заголовки безопасности и кэш:

```bash
curl -sS -D - -o /dev/null https://wrapped.madebykowie.ru/ | grep -iE '^(HTTP/|content-security-policy|referrer-policy|x-content-type-options|cache-control)'
curl -sS -D - -o /dev/null https://wrapped.madebykowie.ru/api/config | grep -iE '^(HTTP/|cache-control)'
```

Ожидается: `Content-Security-Policy` из `docs/BUILD_SPEC.md` §7, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`; у `/api/config` — `Cache-Control: no-store` (его ставит сам FastAPI). У `/` — `no-cache`; у `/assets/*` — `public, max-age=31536000, immutable`; у `/fonts/*` и `/audio/*` — неделя кэша.

SPA-fallback:

```bash
curl -fsS -o /dev/null -w '%{http_code}\n' https://wrapped.madebykowie.ru/any/deep/route
```

Должно вернуться `200` (отдаётся `index.html`).

Проверка, что API не торчит наружу:

```bash
ss -ltnp | grep -E ':8000(\s|$)' || echo "8000 на хосте не слушается"
docker compose port api 8000 || true
```

С другой машины `curl --max-time 3 http://<IP_VPS>:8000/api/config` должен не подключиться.

### S1 (устройства)

```bash
curl -fsS https://wrapped.madebykowie.ru/s1.html | head -n 5
```

Откройте `https://wrapped.madebykowie.ru/s1.html` на iPhone Safari, Android Chrome и во встроенном браузере Telegram (iOS и Android). На каждом устройстве нажмите «Играть Blob-аудио (жест)», «Сохранить PNG», «Поделиться PNG»; в логе строка `autoplay without gesture` должна быть `blocked`. Что прислать — см. `docs/spikes/S1-S3_INSTRUCTIONS.md` §S1. Без реальных устройств этот пункт не считается проверенным.

### S2 (Deezer с VPS)

```bash
curl -fsS 'https://wrapped.madebykowie.ru/api/search?q=test' | head -c 500
```

Ожидается JSON `{"items":[{"id":"...","title":"...","artist":"...","preview":"https://..."}]}`. Прокси-лимит — 30 поисков в минуту с одного IP (при превышении `429` и `Retry-After`); подождите минуту и повторите. `503 soundtrack_disabled` — проверьте `flags.json` и `GET /api/config`; `502 upstream_error` — проблема с Deezer/регионом.

Прямая проверка Deezer с сервера (в образе `api` нет `curl`, используется Python):

```bash
curl -fsS 'https://api.deezer.com/search/track?q=test&limit=1' | head -c 400
# или изнутри контейнера:
docker compose exec api python -c "import urllib.request; print(urllib.request.urlopen('https://api.deezer.com/search/track?q=test&limit=1', timeout=10).read()[:400])"
```

Если прямой запрос работает, а `/api/search` возвращает `502`, смотрите `docker compose logs --tail=100 api` (тела запросов и строки поиска в логи не пишутся). Результат S2 пришлите по инструкции `S1-S3_INSTRUCTIONS.md` §S2.

## 6. Изменение флагов без перезапуска

`flags.json` читается на каждый запрос. Меняйте файл **на месте**, чтобы не подменить inode bind-mount:

```bash
cd /opt/tgwrapped
cat > flags.json <<'JSON'
{
  "soundtrack": true,
  "serverNlp": false,
  "links": true
}
JSON
curl -fsS https://wrapped.madebykowie.ru/api/config
```

Если редактор заменяет файл атомарно (новый inode) и новые значения не видны — пересоздайте контейнер:

```bash
docker compose up -d --force-recreate api
```

## 7. Обновление

```bash
cd /opt/tgwrapped
git pull --ff-only
docker compose up -d --build
docker compose ps
curl -fsS https://wrapped.madebykowie.ru/api/config
```

`flags.json` остаётся на месте (не отслеживается git), тома Caddy и `tgwrapped_links_data` сохраняются. После обновления повторите проверки из §5. При необходимости удалите старые образы: `docker image prune -f`.

## 8. Бэкап и восстановление томов Caddy и ссылок

Тома `tgwrapped_caddy_data` и `tgwrapped_caddy_config` содержат ACME-аккаунт, сертификаты и ключи. Это приватные данные: не коммитить и не пересылать.

Бэкап (без остановки сервиса):

```bash
cd /opt/tgwrapped
mkdir -p backups
docker run --rm --entrypoint tar \
  -v tgwrapped_caddy_data:/data:ro \
  -v tgwrapped_caddy_config:/config:ro \
  -v /opt/tgwrapped/backups:/backup \
  tgwrapped-caddy:local czf /backup/caddy-$(date +%F).tar.gz -C / data config
sudo chmod 600 /opt/tgwrapped/backups/caddy-*.tar.gz
ls -l /opt/tgwrapped/backups
```

Восстановление (сначала остановить сервисы; на чистом VPS предварительно `docker volume create tgwrapped_caddy_data tgwrapped_caddy_config`):

```bash
cd /opt/tgwrapped
docker compose down
docker run --rm --entrypoint tar \
  -v tgwrapped_caddy_data:/data \
  -v tgwrapped_caddy_config:/config \
  -v /opt/tgwrapped/backups:/backup:ro \
  tgwrapped-caddy:local xzf /backup/caddy-ГГГГ-ММ-ДД.tar.gz -C /
docker compose up -d
```

### Том ссылок `tgwrapped_links_data`

Плановые бэкапы базы ссылок не нужны (BUILD_SPEC §2: TTL 7 дней, очистка по `expires_at`, без бэкапов этой базы). Том всё равно можно сохранить для переноса или отладки; для согласованной копии WAL-базы на время копирования остановите `api`:

```bash
cd /opt/tgwrapped
mkdir -p backups
docker compose stop api
docker run --rm --entrypoint tar \
  -v tgwrapped_links_data:/data:ro \
  -v /opt/tgwrapped/backups:/backup \
  tgwrapped-caddy:local czf /backup/links-$(date +%F).tar.gz -C / data
chmod 600 /opt/tgwrapped/backups/links-*.tar.gz
docker compose start api
```

Восстановление (остановить `api`; на чистом VPS предварительно `docker volume create tgwrapped_links_data`):

```bash
cd /opt/tgwrapped
docker compose stop api
docker run --rm --entrypoint tar \
  -v tgwrapped_links_data:/data \
  -v /opt/tgwrapped/backups:/backup:ro \
  tgwrapped-caddy:local xzf /backup/links-ГГГГ-ММ-ДД.tar.gz -C /
docker compose start api
```

## 9. Остановка

```bash
docker compose stop     # остановить контейнеры, данные и тома сохраняются
docker compose down     # удалить контейнеры и сеть, тома Caddy и ссылок сохраняются
docker compose down -v  # внимание: удаляет и тома Caddy (сертификаты/аккаунт), и ссылки
```

API хранит ссылки в SQLite на томе `tgwrapped_links_data` (`/data/links.sqlite3`, WAL, `secure_delete=ON`, TTL 7 дней, только шифротекст, хеш токена удаления и `expires_at`): они переживают перезапуск и пересоздание контейнера `api`. `flags.json` по-прежнему монтируется только на чтение.

## 10. Откат и диагностика

Откат на предыдущий коммит:

```bash
cd /opt/tgwrapped
git log --oneline -5
git checkout <ХОРОШИЙ_КОММИТ>
docker compose up -d --build
# вернуться на main:
git checkout main && git pull --ff-only
```

Полезные команды:

```bash
docker compose ps
docker compose logs --tail=200 caddy
docker compose logs --tail=200 api
docker compose config
docker network inspect tgwrapped_tgwrapped
docker compose exec caddy wget -qO- http://api:8000/api/config
```

Типичные проблемы:

- **Caddy не получает сертификат / HTTPS не открывается.** Проверьте `dig +short wrapped.madebykowie.ru A` (должен быть IP VPS), отсутствие прокси/CDN перед VPS, `ss -ltnp` на 80/443, firewall и security group. Смотрите `docker compose logs caddy | grep -iE 'acme|error|certificate'`. Не перезапускайте Caddy в цикле — Let's Encrypt ограничивает частоту запросов.
- **`/api/*` отвечает 502.** Проверьте `docker compose ps` (`api` healthy), логи `api`, доступность из Caddy: `docker compose exec caddy wget -qO- http://api:8000/api/config`. IP контейнеров в сети должны совпадать с compose: `caddy` — `172.28.0.2`, `api` — `172.28.0.3`; `TRUSTED_PROXIES` у `api` — `172.28.0.2/32`. Если подсеть `172.28.0.0/24` занята на хосте, поменяйте subnet, статические IP и `TRUSTED_PROXIES` согласованно, затем `docker compose up -d --build`.
- **`/api/config` показывает все `false` или `/api/search` даёт 503.** Проверьте, что `flags.json` существует, валидный JSON и читаем uid 10001: `ls -l flags.json`, `cat flags.json`, `docker compose exec api cat /app/flags.json`. Исправьте права (`chmod 644 flags.json`) или JSON.
- **`api` не становится healthy / перезапускается.** `docker compose logs --tail=200 api`; при необходимости пересоберите `docker compose up -d --build api`.
- **404 на `/s1.html` или старый фронтенд.** Пересоберите Caddy-образ: `docker compose up -d --build caddy`; проверьте файлы: `docker compose exec caddy ls -l /srv/www /srv/www/s1.html`.
- **Слишком быстрый 429 у всех клиентов.** Значит, до приложения не доходит реальный IP (проверьте `TRUSTED_PROXIES`, статический IP Caddy, отсутствие прокси перед Caddy). Caddy по умолчанию перезаписывает `X-Forwarded-For` реальным remote IP и игнорирует входящий заголовок клиента.
- **Порт 8000 доступен извне.** В compose он не опубликован; проверьте, что не запущен другой процесс/контейнер на 8000, и закройте его в security group.
