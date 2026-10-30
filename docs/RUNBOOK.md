# RUNBOOK — деплой, откат, инциденты

Сервер: `ssh -p 2222 root@77.91.94.29` → `/opt/ai-helper` (ветка `main` = прод).
Прод-стек: Docker Swarm `neobrain` (web/worker/gateway) + compose-контейнеры
`ai-helper-db` (PostgreSQL), `ai-helper-redis` (Redis).

> ⚠️ Проверено на сервере 2026-10-30: `neobrain-pgbouncer` **остановлен**
> (`Exited (255)`, ~29 ч). Приложение ходит в БД напрямую (`db:5432` в
> `DATABASE_URL`), пулер в пути не участвует. Если он нужен — поднимайте
> отдельно и прописывайте в `DATABASE_URL` осознанно. В `docker ps` вы также
> увидите `ai-helper-app` (8502) и `ai-helper-web` (3000) — легаси-контур,
> который отдаётся nginx (`/etc/nginx/sites-enabled/ai-helper`), в Swarm-стек
> он не входит и деплоем не обновляется.

## 1. Деплой кода

Swarm **не пересоздаёт задачи, если тег образа не изменился**. Поэтому после
`docker build ... :latest` обязателен `docker service update --force` — он уже
внутри `redeploy-neobrain.sh` и `deploy-stack.sh`. Если деплоите руками, не
забудьте про force, иначе «задеплоили, а ничего не изменилось».

```bash
cd /opt/ai-helper/neobrain

# web (чаще всего)
docker build -t deploy-neobrain-web:latest -f services/web/Dockerfile .

# worker / gateway — если меняли их
docker build -t deploy-neobrain-worker:latest -f services/worker/Dockerfile .
docker build -t deploy-neobrain-gateway:latest -f services/llm-gateway/Dockerfile services/llm-gateway

# деплой + force-update web
bash /opt/ai-helper/project/deploy/redeploy-neobrain.sh

# ⚠️ redeploy-neobrain.sh обновляет ТОЛЬКО web и worker.
# Если пересобирали gateway — обновите его отдельно, иначе останется старый:
docker service update --force --image deploy-neobrain-gateway:latest neobrain_gateway
```

Полный путь (git pull + сборка всех трёх образов + stack deploy +
force-update + smoke) — `deploy.sh`; его же вызывает CD:

```bash
bash /opt/ai-helper/project/deploy/deploy.sh
```

Проверка после деплоя (все должны быть 200, `/neobrain` — 301):

```bash
for u in / /neobrain /neobrain/login /neobrain/plans /neobrain/seo-tools; do
  printf "%s " "$(curl -s -o /dev/null -w '%{http_code}' https://neobrain.site$u)"; echo "$u";
done
curl -s -o /dev/null -w "5mb2=%{http_code}\n" https://5mb2.ru/
curl -s -o /dev/null -w "404=%{http_code}\n" https://5mb2.ru/games/no-such-page
docker stack services neobrain
docker logs --since 5m $(docker ps -q -f name=neobrain_web) 2>&1 | grep -iE "error|ReferenceError|NOAUTH|denied" | head
```

### Кэш статики

`style.css` и `ui.js` подключены с `?v=N` в `views/partials/head.ejs` (и в
`splash.ejs` для style.css). После правки этих файлов **увеличьте N**, иначе
браузеры клиентов останутся на старой версии.

### Миграции БД

⚠️ **В прод-стеке миграции НЕ применяются автоматически.** У сервиса `web` в
`docker-stack.yml` нет `command:`, `Dockerfile` заканчивается
`CMD ["node","src/index.js"]`, `deploy.sh` миграции не запускает.
Автомиграция есть только в `neobrain/docker-compose.yml` и
`project/deploy/docker-compose.neobrain.yml` — они описывают локальный запуск
и инфраструктуру, а не прод.

Порядок:

```bash
# 1. ДАМП перед миграцией (обязательно)
bash /opt/ai-helper/project/deploy/backup_neobrain.sh

# 2. Применить миграции внутри работающего контейнера web.
#    В Swarm контейнера "neobrain-web" НЕТ — ищем по префиксу сервиса:
docker exec $(docker ps -q -f name=neobrain_web) \
  npx prisma migrate deploy --schema=prisma/schema.prisma

# 3. Проверить, что применилось
docker exec $(docker ps -q -f name=neobrain_web) \
  npx prisma migrate status --schema=prisma/schema.prisma
```

Ожидаемый вывод на шаге 2 — `All migrations have been successfully applied`
или `No pending migrations`. Ошибка `P3009` означает **упавшую** миграцию:
посмотрите `_prisma_migrations`, устраните причину и только потом повторяйте —
`migrate deploy` сам её не пропустит.

Никогда не передавать боевой `DATABASE_URL` в `--shadow-database-url`.
Скрипты `safe-migrate.sh` и `smoke.sh` пока ищут контейнер `neobrain-web`
(в Swarm его нет) — используйте команду выше.

## 2. Откат

| Что | Команда |
|---|---|
| Спека сервиса (env/образ) | `docker service rollback neobrain_web` |
| Код | `git revert <sha> && пересобрать образ && redeploy` |
| Полный стек | `git checkout <sha>` + `deploy-stack.sh` |

Помните: `docker service rollback` откатывает **спеку**, а не содержимое
`:latest`-образа.

## 3. Типовые инциденты

### 3.1. 5mb2.ru или /games/* → 500, в логах `User was denied access on the database` / `NOAUTH Authentication required`

Причина: `docker stack deploy` запустили без экспорта `project/.env` —
`${POSTGRES_USER}/${POSTGRES_PASSWORD}/${REDIS_PASSWORD}` подставились пустыми.

Проверка:

```bash
docker exec $(docker ps -q -f name=neobrain_web) node -e 'const u=new URL(process.env.DATABASE_URL);console.log(u.username, u.password.length);'
```

Лечение: `bash /opt/ai-helper/project/deploy/redeploy-neobrain.sh`
(скрипт грузит `.env` построчно и падает, если креды пустые). В
`docker-stack.yml` теперь `${VAR:?...}` — деплой без env не пройдёт.

### 3.2. Вход/регистрация: «Сервер недоступен. Проверьте соединение»

Форма шлёт запрос через `nbFetch()` из `common.js`. Если на странице входа
подключён только `auth.js`, будет `ReferenceError` и это сообщение.

```bash
curl -s https://neobrain.site/neobrain/login | grep -o 'common.js[^"]*'
```

Должно быть. Также проверьте куку `csrf` и что `POST /api/auth/login` отвечает
200 (не 403).

### 3.3. IDE `/neobrain/chat` схлопнут в полоску / drawer не открывается

Причина: у внешнего `<main class="container">` остаётся `transform` от
анимации `pageFadeIn`. `transform` делает элемент containing block для
`position: fixed`, и `.ide-layout` считается от 56-пиксельного main.

Правило: **на `<main>` не должно быть transform/animation с transform**;
`pageFadeIn` меняет только opacity. В `chat.ejs` есть страховка
`main.container { animation:none; transform:none }`.

Проверка: Playwright — `.ide-layout` должен быть `top:68px, height:832px`
при 1440×900, `.ide-sidebar` — 320×832.

### 3.4. 500 на 404-странице 5mb2

`games/404.ejs` обращается к `games`. Если каталог не отдался (БД), шаблон
падал. Сейчас `games` проверяется через `typeof ... Array.isArray`, поэтому
404 рендерится без каталога. Если снова 500 — смотрите лог `ReferenceError`
и проверяйте, какие переменные шаблон ждёт.

### 3.5. Страница `/neobrain/examples` грузится долго

Внешние картинки Unsplash ждут ответа, `networkidle` не наступает. Для
проверок используйте `domcontentloaded`. Долгосрочно — локальные превью.

## 4. Секреты и ротация

| Секрет | Где лежит | Кто читает |
|---|---|---|
| `POSTGRES_*` | `/opt/ai-helper/project/.env` | интерполяция stack + pgbouncer |
| `REDIS_PASSWORD` / `REDIS_URL` | `/opt/ai-helper/project/.env` | web/worker/gateway |
| `SESSION_SECRET` | `NEOBRAIN_SESSION_SECRET` в `.env` | cookie-сессии |
| `GATEWAY_AUTH_TOKEN` | `.env` + docker secret | web ↔ gateway |

Правило: `.env` не `source`-ить (значения с пробелами), только построчный
`read`/`grep`. В git секретов нет.

Ротация Redis:

```bash
bash /opt/ai-helper/project/deploy/rotate-redis.sh
```

Скрипт делает всё сам: бэкап `.env` (оба файла), новый `openssl rand -hex 32`,
пересоздание redis, **переподключение к overlay-сети с алиасом `redis`**,
redeploy стека и проверки (PING, login, отсутствие NOAUTH). При ошибке —
автоматический откат на старый пароль.

Важно: `docker compose up --force-recreate redis` подключает контейнер только
к `deploy_ai-net` — swarm-сервисам нужен алиас `redis` в `neobrain_swarm_enc`.
Без этого web/worker получают `getaddrinfo ENOTFOUND redis`, а после
переподключения старый процесс ioredis может не переехать — **перезапустите
web** (`docker service update --force neobrain_web`).

После ротации активные сессии в Redis могут сброситься — это ожидаемо.

## 5. Логи и диагностика

```bash
docker stack services neobrain
docker service logs neobrain_web --tail 100
docker logs --since 1h $(docker ps -q -f name=neobrain_worker)
docker exec ai-helper-db psql -U aihelper -d neobrain -c "select count(*) from \"User\";"
docker exec neobrain-pgbouncer sh -c 'psql -h 127.0.0.1 -U aihelper -d neobrain -c "select 1"' 2>/dev/null || true
```

Тесты:

```bash
cd /opt/ai-helper/neobrain/services/web
# На СЕРВЕРЕ тестовая БД — контейнер test-pg на 127.0.0.1:5433,
# тестовый Redis — test-redis на 127.0.0.1:6379.
TEST_DATABASE_URL="postgresql://neobrain:neobrain@127.0.0.1:5433/neobrain_test?schema=public" \
TEST_REDIS_URL="redis://127.0.0.1:6379/15" \
UPLOADS_ROOT=/tmp/u SITES_ROOT=/tmp/s npx jest --runInBand --forceExit
```

Порт зависит от окружения: **5433 — тестовая БД на сервере** (`test-pg`),
**5432 — сервис-контейнер в GitHub Actions** (`ci.yml`). Оба варианта рабочие.

Юнит-тесты, которым БД не нужна (7 файлов / 33 теста), идут и без Postgres —
список в [AGENTS.md](../AGENTS.md), «Шаг 5».

Если `prisma generate` падает с `ECONNRESET` к `binaries.prisma.sh` — задайте
зеркало, как в `Dockerfile`; локально это полностью решает проблему:

```bash
PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma npx prisma generate --schema=../../prisma/schema.prisma
```

Таблица `game_events` (игровая телеметрия) появилась 2026-10-30 — если её нет,
эндпоинт `POST /api/game/events` отдаёт 500. Проверка:

```bash
docker exec ai-helper-db psql -U aihelper -d neobrain -c "\d game_events"
```
