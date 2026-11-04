# PROJECT RULES — NeoBrain & 5MB2 GAMES

**Для кого:** этот файл читается ПЕРВЫМ в новой сессии разработки.
**Цель:** не наступить дважды на одни грабли.

> ## ⚠️ ВАЖНО: инфраструктурная часть устарела (2026-10-30)
>
> Этот файл писался до перехода прода на **Docker Swarm** (переход — 2026-10-22).
> Правила разработки, безопасности и стиля ниже — действующие. Но всё, что
> касается **деплоя и контейнеров**, читайте критически:
>
> - прод — **Swarm** (`docker-stack.yml`, `deploy.sh`), а не `docker compose`;
> - `docker compose ... up -d --build neobrain-web` в проде **ничего не
>   сделает**; контейнера `neobrain-web` не существует — есть сервис
>   `neobrain_web` (контейнер `neobrain_web.1.<hash>`);
> - `docker stop/start/logs neobrain-web` не найдут цель; используйте
>   `docker service update --force neobrain_web` и `docker service logs`;
> - миграции в проде применяются **вручную** (см. `docs/RUNBOOK.md`).
>
> Актуальная топология, версии и команды — [docs/STACK.md](docs/STACK.md) и
> [docs/RUNBOOK.md](docs/RUNBOOK.md). Разбор расхождений —
> [docs/AUDIT_2026-10-30.md](docs/AUDIT_2026-10-30.md).
>
> Что здесь **по-прежнему верно и важно**: «SSO между сайтами НЕТ» (§1) —
> это подтверждено кодом (`middleware/authGame.js`), вопреки старому README.

## 1. Что это за проект

Один бэкенд, два самостоятельных сайта:

- NeoBrain (neobrain.site) — B2B: ИИ-агент для работы с файлами, IDE, SEO,
  обучение, баланс. Хостинг/деплой/публикация сняты с продукта (410).
  Канон — [docs/SITE_IDENTITY.md](docs/SITE_IDENTITY.md).
- 5MB2 GAMES (5mb2.ru) — B2C: браузерные игры, лидерборды, донаты

Стек: Node.js + Express + Prisma + PostgreSQL + Redis + EJS + Docker.
Один web-сервис (`neobrain_web`) обслуживает оба сайта, различает по Host.
Один Postgres-контейнер (ai-helper-db), одна рабочая БД — neobrain.

## 2. КРИТИЧНО: БД и миграции

### Причина потери данных 15 октября 2026

Я запустил `prisma migrate diff --shadow-database-url "$DATABASE_URL"` —
передал боевую БД как shadow. Prisma дропнула её содержимое.
Потеряли: games, users, leads, reviews, courses, lessons, game_releases.
Восстановили из /var/backups/neobrain/db_20261015-030001.sql.gz.

### ЖЕЛЕЗНЫЕ ПРАВИЛА

1. НИКОГДА не передавать боевой DATABASE_URL в --shadow-database-url.
   Для shadow должна быть отдельная пустая БД.

2. ПЕРЕД любой командой prisma migrate / db push / db seed / migrate reset
   сначала сделать дамп:
   docker exec ai-helper-db pg_dump -U aihelper -d neobrain | gzip > /tmp/pre-migration-$(date +%Y%m%d-%H%M%S).sql.gz

3. ПЕРЕД пересборкой web проверить данные:
   docker exec ai-helper-db psql -U aihelper -d neobrain -c "SELECT 'games' t, COUNT(*) FROM games UNION ALL SELECT 'users', COUNT(*) FROM users;"
   Если games = 0 — СТОП.

4. prisma migrate deploy — безопасен.
   prisma migrate dev — опасно в проде.
   prisma migrate reset — НИКОГДА в проде.

### Устройство БД

Одна БД neobrain, таблицы разделены по контурам:

NeoBrain: users, projects, subscriptions, payments, leads, reviews,
  support_tickets, agent_tasks, seo_audit_reports, api_keys,
  courses, lessons, learn_profiles, lesson_progress

5MB2: games, game_releases, pages_static, game_scores,
  game_users, game_sessions, game_payments

Общее: analytics_events, sessions, _prisma_migrations, ai_cache,
  email_logs, token_logs

Пользователи РАЗНЫЕ:
- users — клиенты NeoBrain
- game_users — игроки 5mb2

SSO между сайтами НЕТ. Куки host-only, разные сессии.

## 3. Бэкапы

### Что работает

- Ночной бэкап: /opt/ai-helper/project/deploy/backup_neobrain.sh
  Cron: 0 3 * * *
- Догон каждый час: backup_catchup.sh
- Retention: 7 дней

### Куда пишется

/var/backups/neobrain/
  db_YYYYMMDD-HHMMSS.sql.gz (pg_dumpall)
  games_data_YYYYMMDD-HHMMSS.tar.gz (uploads + .env)
  env_YYYYMMDD-HHMMSS.tar.gz (секреты)
  *_latest.* (симлинки)

### Аварийное восстановление

1. СТОП все контейнеры кроме БД:
   docker stop neobrain-web neobrain-worker

2. Извлечь секцию neobrain из дампа:
   sudo zcat /var/backups/neobrain/db_latest.sql.gz | awk '
     /^\\connect neobrain$/ { in_db=1; next }
     /^\\connect / && in_db { in_db=0 }
     in_db { print }
   ' > /tmp/neobrain-restore.sql

3. Проверить:
   grep -c "ocean-2048" /tmp/neobrain-restore.sql

4. Дроп и восстановление:
   docker exec ai-helper-db psql -U aihelper -d postgres -c 'DROP DATABASE neobrain;'
   docker exec ai-helper-db psql -U aihelper -d postgres -c 'CREATE DATABASE neobrain OWNER aihelper;'
   docker exec -i ai-helper-db psql -U aihelper -d neobrain < /tmp/neobrain-restore.sql

5. Старт:
   docker start neobrain-web neobrain-worker

6. Проверка:
   docker exec ai-helper-db psql -U aihelper -d neobrain -c "SELECT slug, title FROM games;"

## 4. Деплой web

Правильная команда:
cd /opt/ai-helper/project/deploy
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web

НЕЛЬЗЯ:
- cd /opt/ai-helper/neobrain && docker compose up — не тот проект
- docker compose down -v — удалит volumes с данными

Чек-лист перед сборкой:
1. games > 0
2. Свежий бэкап за сегодня есть
3. Изменения в git закоммичены

## 5. Правила кэша

Проблема: Cloudflare кэширует HTML/JS, изменения не видны.

Решения:
1. STATIC_CACHE=dev в .env — no-store для JS/CSS/IMG
2. Версионирование URL: ?v=N в шаблонах, бампать при правке
3. При тестировании: ?nocache=$(date +%s)
4. Если CF залип: панель Cloudflare -> Purge Everything

Когда закончится разработка — вернуть STATIC_CACHE=prod.

## 6. Git

- Ветка: main, origin: attack444/AI-assistent
- Не коммитить: .env, *.bak.*, /tmp/*
- Сообщение коммита: по-русски, что и зачем
- Перед коммитом: git status --short — убедиться нет .bak файлов

## 7. Безопасность

- Куки сессий: HttpOnly, Secure (в проде), SameSite=Lax, host-only (без Domain).
  Логин на neobrain не работает на 5mb2 и наоборот.
- CSRF: csrfCheck на всех POST/PUT/DELETE. Токен из куки csrf в заголовке X-CSRF-Token.
- CSP: middleware/security.js. При добавлении внешних доменов (аналитика, SDK) —
  добавлять их в script-src/connect-src/frame-src.
- Секреты — только в .env, никогда в коде.

## 8. Мониторинг и диагностика

Быстрые проверки:
curl -s -o /dev/null -w "%{http_code}\n" https://5mb2.ru/
curl -s -o /dev/null -w "%{http_code}\n" https://neobrain.site/
docker ps --format "table {{.Names}}\t{{.Status}}"
docker logs neobrain-web 2>&1 | tail -50
docker exec ai-helper-db psql -U aihelper -d neobrain -c "SELECT 'games' t, COUNT(*) FROM games UNION ALL SELECT 'users', COUNT(*) FROM users UNION ALL SELECT 'game_users', COUNT(*) FROM game_users;"

Красные флаги:
- games = 0 — потеря контента
- users = 0 — потеря клиентов
- /health не 200 — web упал
- docker logs содержит "error" в цикле — что-то сломано

## 9. Что НЕЛЬЗЯ делать

- prisma migrate diff --shadow-database-url "$DATABASE_URL"
- prisma migrate reset в проде
- docker compose down -v
- Деплой без свежего бэкапа
- Запускать compose из /opt/ai-helper/neobrain/
- Коммитить .env в git

## 10. Что делать при потере данных

1. СТОП. Не мигрировать, не пересобирать, не рестартить БД.
2. Снимок текущего:
   docker exec ai-helper-db pg_dumpall -U aihelper | gzip > /tmp/PRE-RESTORE-$(date +%s).sql.gz
3. Найти бэкапы:
   ls -lat /var/backups/neobrain/ | head -20
4. Проверить бэкап:
   sudo zcat <бэкап> | grep -c "ocean-2048"
5. Восстановить (см. раздел 3 «Аварийное восстановление»)
6. Разобраться: ~/.bash_history, docker logs


## 11. Работа с файлами: line endings (CRLF)

### Проблема

Часть файлов проекта хранится с CRLF (Windows line endings: `\r\n`).
Если открыть такой файл через Python `read_text()` / `write_text()` — он
нормализует `\r\n` в `\n`. Git видит diff «все строки изменены» вместо
реального изменения в 2 строки. Проект теряет консистентность.

**Уже дважды наступали:** security.js (15.10), vkOauthController.js +
yandexOauthController.js (16.10).

### Как проверить, что файл CRLF

```bash
grep -c $'\r' путь/к/файлу.js

### Как редактировать файл, не ломая CRLF

**Вариант 1 (безопасный): sed**

sed не трогает \r, можно смело использовать для точечных замен:

    sed -i 's/old/new/' путь/к/файлу.js

Минус: сложно для многострочных замен.

**Вариант 2 (для сложных правок): Python в bytes-режиме**

    import pathlib
    p = pathlib.Path("/path/to/file.js")
    b = p.read_bytes()   # байты, не строка — \r сохраняются

    old = b'const x = 1;\r\n'   # ОБЯЗАТЕЛЬНО с \r\n
    new = b'const x = 2;\r\n'

    assert old in b, "anchor not found"
    b = b.replace(old, new, 1)
    p.write_bytes(b)

**Вариант 3 (для LF-файлов): обычный Python**

Если файл LF (все файлы views/ кроме некоторых, authController.js) —
обычный read_text/write_text работает.

### Как проверить после правки

git diff --stat путь/к/файлу.js

Если покажет «все строки переписаны» (сотни строк) — endings сломались.
Проверить без учёта CR:

    git diff --ignore-cr-at-eol --stat

Если тут маленький diff, а git diff показывает большой — CRLF сломан:

    git checkout HEAD~1 -- путь/к/файлу.js   # откатить к CRLF-версии
    # затем переделать правку через bytes-режим

### Общее правило

Перед правкой любого .js, .ejs, .html файла в проекте — сначала
проверить endings:

    grep -c $'\r' файл

Дальше выбирать инструмент.

### Исключения

.md файлы (включая этот) — LF. Все миграции .sql — LF.
Шаблоны views/ — смешанные: некоторые CRLF, некоторые LF.
Проверять индивидуально.

---

**Последнее обновление:** 2026-10-16
**Автор:** совместно (Вячеслав + Claude)

При начале новой сессии — прочитать ЭТОТ ФАЙЛ ПЕРВЫМ.

## 12. Robokassa и игровые платежи

Один магазин Robokassa на оба сайта (MerchantLogin=neobrain).
Не создаём второй договор — используем существующий.

### Что где лежит

- **NeoBrain платежи**: таблица `payments` (модель Payment). Продукты: подписки, обучение, исходники.
- **Игровые платежи 5mb2**: таблица `game_payments` (модель GamePayment). Продукты: донат-паки `donate_small/medium/large/mega`.
- **Начисления жемчуга**: таблица `game_grants`. Очередь: pending → игрок забирает → consumed.
- **Будущее (кредиты 5MB2)**: таблицы `game_wallets` + `game_wallet_transactions` (см. раздел 14).

### Общий Result URL

В кабинете Robokassa прописан **один** Result URL:
`https://neobrain.site/api/payments/robokassa/result`

Обработчик `paymentController.robokassaResult`:
1. Проверяет подпись (`md5(OutSum:InvId:Password2 + Shp_*)`)
2. Ищет InvId сначала в `payments`, потом fallback на `game_payments`
3. Для neobrain → `fulfillPayment` (подписки/обучение)
4. Для игр → `gamePaymentController.fulfillGamePayment` (создаёт GameGrant)


### Env-переменные Robokassa

- ROBOKASSA_MERCHANT_LOGIN = neobrain
- ROBOKASSA_PASSWORD1 — подпись исходящих платежей
- ROBOKASSA_PASSWORD2 — подпись входящих вебхуков
- ROBOKASSA_TEST_MODE = 0 (боевой) или 1 (тестовый)
- ROBOKASSA_SNO = npd (самозанятый)
- ROBOKASSA_RESULT_URL = https://neobrain.site/api/payments/robokassa/result

В тестовом режиме Robokassa требует ОТДЕЛЬНЫЕ пароли (Password1/2 для теста).
Если TEST_MODE=1 без тестовых паролей — ошибка 29.

Сейчас: TEST_MODE=0 (боевой), пароли боевые.

### Как эмулировать вебхук Robokassa

Правильнее тестировать через TEST_MODE + тестовые пароли. Если их нет —
можно эмулировать вебхук локально (без реальных денег).

Формула подписи (см. robokassa.js::resultSignature):

    md5(OutSum:InvId:Password2 + shpSuffix(shp))

где shpSuffix — параметры Shp_*, отсортированные по имени ключа (без префикса Shp_):

    :Shp_gameUserId=<uuid>:Shp_paymentId=<uuid>

Пошагово:

1. Создать платёж через API (POST /games-api/payments/robokassa/create),
   получить invId и paymentId.

2. Собрать подпись:

    INVID=10008
    PAYID=<paymentId>
    GUID=<gameUserId>
    OUTSUM="50.00"
    P2=$(docker exec neobrain-web sh -c 'echo $ROBOKASSA_PASSWORD2')
    SHP=":Shp_gameUserId=$GUID:Shp_paymentId=$PAYID"
    SIG=$(echo -n "${OUTSUM}:${INVID}:${P2}${SHP}" | md5sum | cut -d' ' -f1)

3. Отправить POST на Result URL:

    curl -s -X POST https://neobrain.site/api/payments/robokassa/result \
      -H "Content-Type: application/x-www-form-urlencoded" \
      --data-urlencode "OutSum=$OUTSUM" \
      --data-urlencode "InvId=$INVID" \
      --data-urlencode "SignatureValue=$SIG" \
      --data-urlencode "Shp_paymentId=$PAYID" \
      --data-urlencode "Shp_gameUserId=$GUID"

Ответ: OK<invId>. После — game_payments.status=succeeded,
создаётся game_grants, пишется audit_event game_payment_success.

### Ключевые файлы

- src/robokassa.js — подписи (paymentSignature, resultSignature) и buildPaymentUrl
- src/controllers/paymentController.js — createCheckout (neobrain), robokassaResult (общий)
- src/controllers/gamePaymentController.js — createCheckout (игры), listGrants, consumeGrants, fulfillGamePayment
- src/config.js — payments.gameDonatePacks (50/150/400/900 ₽)
- src/public/games/ocean-2048/js/donate-web.js — патч SDK для web-версии

### Что делаем при добавлении новой игры с донатами

1. Добавить игру в GAME_SLUGS (leaderboardController.js) — если есть рекорды
2. Убедиться, что игра использует platform-sdk-v2.js (иначе подключаем)
3. Подключить donate-web.js в index.html перед main.js
4. Синхронизировать цены (WEB_PRICES в donate-web.js) с бэком
5. Проверить, что isWeb() правильно определяется (sdk._realHost === "web")

## 13. 5MB2 кредиты (₡) и кошелёк игрока

### Что это

**5MB2 кредиты (₡)** — внутренние баллы программы лояльности. НЕ платёжное
средство, НЕ электронные деньги. Не подлежат возврату в рублях. Сгорают
при удалении аккаунта.

Юридическая база: `/games/credits` (правила использования). Обновлены
`/games/terms` и `/games/privacy` — разделы про платежи.

### Зачем нужны

- Одно пополнение — играешь во все игры 5mb2 (не переплачиваешь за гемы в каждой игре)
- Один баланс, одна история — удобно для пользователя и для нас
- Универсальные акции и бонусы («100₡ за регистрацию», «×1.5 на выходных»)
- Международно-дружелюбно (не «рубли», а «кредиты»)


### Пакеты пополнения (config.payments... но НЕ там — в gameWalletController.COIN_PACKS)

Пакеты с бонусом:

| ID | Цена ₽ | Получаешь ₡ | Бонус |
|----|--------|-------------|-------|
| coins_start | 100 | 100 | 0% |
| coins_plus | 500 | 550 | +10% |
| coins_pro | 1500 | 1800 | +20% |
| coins_max | 5000 | 6500 | +30% |

Свободное пополнение: 1 ₽ = 1 ₡, от 50 до 100 000 ₽.

### Курс обмена ₡ → 🦪

1 ₡ = 10 🦪 (`COINS_TO_PEARLS_RATE` в gameWalletController.js).
Минимум 10 ₡ за раз, максимум 100 000 ₡.

Обмен внутри игры: списываем ₡ (GameWalletTransaction kind=exchange_to_pearls),
создаём GameGrant с жемчугом. Игра забирает его при следующем старте (как после
доната).


### Схема БД

game_wallets — баланс кредитов (1:1 с game_users):
  id, gameUserId @unique, balanceCoins Int, createdAt, updatedAt

game_wallet_transactions — история операций:
  id, gameUserId, walletId, kind, amountCoins (±), balanceAfter,
  paymentId?, meta Json?, createdAt

  kind: purchase_pack | purchase_custom | exchange_to_pearls |
        bonus | refund | admin_adjust

game_plays — история партий (для статистики в кабинете):
  id, gameUserId, gameSlug, score, level, mode, durationSec?, playedAt

Все три связаны с game_users через FK ON DELETE CASCADE. При удалении
аккаунта — сгорает всё (баланс, история, партии).

### Диспетчер в fulfillGamePayment

gamePaymentController.fulfillGamePayment смотрит на productType:
- coins_*  → gameWalletController.fulfillWalletPurchase (начисляем ₡)
- donate_* → старая логика (создаём GameGrant с жемчугом)

### Ключевые файлы

- src/controllers/gameWalletController.js — CRUD кошелька, createCheckout,
  fulfillWalletPurchase, exchangeToPearls, creditCoins, debitCoins
- src/controllers/gamePlayController.js — приём партий, потолок 500/сутки
- src/public/games/ocean-2048/js/wallet-web.js — UI кошелька в игре
  (секция в Сокровищнице, обмен ₡ → 🦪)
- src/views/games/cabinet.ejs — баланс, история, статистика, партии
- src/views/games/legal-credits.ejs — правила использования ₡

### Эмуляция обмена для теста (без реальной оплаты)

1. Создать игрока, получить GUID из ответа /games-api/auth/register

2. Начислить ₡ через SQL:

   docker exec ai-helper-db psql -U aihelper -d neobrain -c "
   INSERT INTO game_wallets (id, \"gameUserId\", \"balanceCoins\", \"createdAt\", \"updatedAt\")
   VALUES (gen_random_uuid()::text, '<GUID>', 100, NOW(), NOW());
   INSERT INTO game_wallet_transactions (id, \"gameUserId\", \"walletId\", kind, \"amountCoins\", \"balanceAfter\", \"createdAt\")
   SELECT gen_random_uuid()::text, '<GUID>', id, 'purchase_pack', 100, 100, NOW()
   FROM game_wallets WHERE \"gameUserId\" = '<GUID>';"

3. Обменять через API:

   curl -X POST https://5mb2.ru/games-api/wallet/exchange \
     -H "Content-Type: application/json" -H "X-CSRF-Token: <TOKEN>" \
     -d '{"coins":100}'
   → {ok:true, pearls:1000, balance:0, grantId:...}

4. Проверить /games-api/me/grants → {total: 1000}

## 14. Стек и технические возможности

Что у нас под капотом. Зафиксировано, чтобы не изобретать велосипед.

### Runtime (контейнер web)

- Node.js 22.23.3 (встроенный `node --watch` = hot reload без nodemon)
- npm 10.9.9
- Alpine Linux (тонкий образ)
- git + python3 (нужны агенту и IDE)
- NODE_ENV=production (в контейнере)


### Production-зависимости (services/web/package.json)

- express 4.21 — веб-фреймворк
- ejs 3.1 — шаблоны (в dev НЕ кэшируются, в prod кэш)
- @prisma/client 6.2 + prisma 6.19 (CLI) — БД
- ioredis 5.4 + rate-limit-redis + express-rate-limit — Redis, лимиты
- bullmq 5.34 — очереди (worker)
- bcryptjs 2.4 — пароли
- zod 3.24 — валидация
- cookie-parser 1.4 — куки
- multer 2.2 — загрузка файлов
- nodemailer 9.0 — email
- pdfkit 0.20 — PDF-отчёты
- undici 7.16 — fetch/ProxyAgent
- adm-zip 0.6 — zip-распаковка (деплой)

devDependencies (не в прод-образе):
- jest 30 + supertest 7 — тесты (есть `npm test`)


### Инфраструктура

- PostgreSQL 16.15 (Alpine) — контейнер ai-helper-db
- Redis 7.4.11 — контейнер ai-helper-redis (сессии, rate-limit, state, кэш)
- Docker Compose — оркестрация
- Cloudflare — прокси, TLS, DDoS-защита, Cache Rules
- nginx (на хосте) — принимает :80/:443, проксирует в :8080
- Certbot — Let's Encrypt SSL

### Cache Rules в Cloudflare (5mb2.ru)

- **No cache for HTML** (`http.request.uri.path.extension eq "html"`)
  → Bypass cache. HTML всегда с origin, никаких залипаний.
- JS/CSS/IMG — кэшируются по заголовкам origin
- В dev (STATIC_CACHE=dev): origin отдаёт `no-store` → CF не кэширует
- В prod (STATIC_CACHE=prod): `?v=N` → `immutable` (1 год), без `?v=` → 1 день

### Платёжные интеграции

- Robokassa — общий магазин на оба сайта (neobrain)
- VK Payments — только VK Mini App (не трогаем)

### Auth-провайдеры

- neobrain: email/password + VK ID + Yandex ID + GitHub OAuth
- 5mb2: email/password + VK ID (отложено, домен блокируется) + Yandex ID
- SSO между сайтами НЕТ (host-only куки, раздельные сессии)


## 15. Dev-workflow: инструменты и правила

Как ускорить разработку и не наступать на грабли.

### Инструменты (в project/deploy/)

- sync-to-container.sh — синхронизирует изменённые за 24ч файлы из
  src/ в контейнер. Проверяет синтаксис JS перед копированием, рестартит,
  ждёт /health. Заменяет ручные docker cp + grep проверки.
  Запуск: bash sync-to-container.sh (с рестартом) или с --no-restart.

- bump.sh — увеличивает ?v=N у JS в index.html игры.
  Запуск: bash bump.sh wallet-web (v=4 -> v=5).
  Список: bash bump.sh --list.

- safe-migrate.sh — дамп + проверка games>0 + prisma migrate deploy.
  Запуск: bash safe-migrate.sh. См. раздел 2.2.

- check-db-alive.sh — cron */30, alert при пустых таблицах.
- check-5xx.sh — cron */30, alert при 5xx > 50.
- watchdog-alert.sh — cron */5, сайты/SSH/диск/память.

- docker-compose.override.yml — dev-режим: volume mount + node --watch.
  В git НЕ коммитится (добавить в .gitignore).
  Использование:
    cd project/deploy
    docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml \
                   -f docker-compose.override.yml up -d neobrain-web
  Возврат в прод: та же команда БЕЗ -f override + --build.

- **Makefile** — единая точка входа. Все команды через `make`:
    make help       — список команд
    make dev        — dev-режим (hot-reload)
    make build      — пересобрать образ (прод)
    make sync       — синхронизация изменённых файлов
    make bump f=x   — bump версии JS: make bump f=wallet-web
    make smoke      — 22 проверки URL + БД за 5 сек
    make logs       — логи web в реальном времени
    make psql       — psql в neobrain БД
    make redis      — redis-cli
    make shell      — sh в контейнере web
    make restart    — рестарт web
    make check      — синтаксис изменённых JS
    make clean      — убрать .bak файлы

- **smoke.sh** — 22 проверки за 5 сек:
  * HTTP: 5mb2 (8 URL), neobrain (3 URL)
  * API: 5 endpoints (200 публично / 401 для гостя)
  * БД: games > 0, users > 0, game_users >= 0
  * Контейнеры: neobrain-web, ai-helper-db, ai-helper-redis running
  Запуск: `make smoke`. После деплоя ОБЯЗАТЕЛЬНО.

- **pre-commit hook** (.git/hooks/pre-commit) — автоматическая защита:
  * Блокирует .bak.* файлы в staged
  * Блокирует docker-compose.override.yml
  * Блокирует .env (секреты)
  * Проверяет синтаксис staged JS
  * Проверяет games > 0 и users > 0 в БД (защита от коммита
    после потери данных)
  Отключить для одного коммита: git commit --no-verify

- **i18n-check.sh** — проверка переводов:
  * Читает 216 ключей из i18n.js
  * Сканирует 193 использования в HTML/EJS/JS
  * Проверяет: missing (0 сейчас), en-переводы, неиспользуемые
  Запуск: `make i18n`. После правки текстов/кнопок/модалок.

- **db-backup-quick.sh** — ad-hoc дамп (не ротируется, для ручных нужд):
  * Проверяет games > 0 (защита от дампа пустой БД)
  * pg_dumpall -> /var/backups/neobrain/db_manual_TIMESTAMP.sql.gz
  * Проверяет целостность (gzip + ocean-2048 в дампе)
  * Подсказывает команду восстановления
  Запуск: `make db-backup`. Перед ручными правками БД.

### Алиасы (~/.bashrc)

Добавляются один раз, живут в shell:
    alias ai='cd /opt/ai-helper'
    alias dcp='cd /opt/ai-helper/project/deploy'
    alias m='make -C /opt/ai-helper/project/deploy'
    alias smoke='make -C /opt/ai-helper/project/deploy smoke'
    alias dcl='make -C /opt/ai-helper/project/deploy logs'
    alias db='make -C /opt/ai-helper/project/deploy psql'
    alias rules='less /opt/ai-helper/PROJECT_RULES.md'
После добавления: source ~/.bashrc.
Проверка: type ai.


### Dev-цикл: как правильно разрабатывать

**Вариант A (с override.yml, самый быстрый):**
1. Запустить dev-режим: `docker compose ... -f override.yml up -d neobrain-web`
2. Править файл на хосте (Python/sed/VSCode)
3. **JS** — node --watch перезапустит контейнер за 1-2 сек
4. **EJS** — перезагрузить страницу (шаблоны в dev не кэшируются)
5. **JS в игре (public/)** — bump версии: `bash bump.sh wallet-web` + Ctrl+F5
6. Перед коммитом — вернуться в прод: `docker compose ... up -d --build`

**Вариант B (без override, как раньше):**
1. Править файл на хосте
2. `bash sync-to-container.sh` — синхронизирует + синтаксис + рестарт
3. Для JS в игре — `bash bump.sh <файл>` + Ctrl+F5
4. Перед коммитом — `docker compose ... up -d --build`

### Чек-лист перед коммитом (ОБЯЗАТЕЛЬНО)

1. `git status --short` — нет .bak.*, нет docker-compose.override.yml
2. `node --check <изменённые.js>` — синтаксис
3. В контейнере (или override) — что правка попала: grep ключевой строки
4. Если правил JS в игре — `bash bump.sh <файл>` — новая версия
5. Если миграция — `bash safe-migrate.sh` (не npx prisma!)
6. `git add` конкретные файлы, `git commit -m "..."`, `git push`
7. **После коммита — `docker compose ... up -d --build`** (закрепить в образе)

### .gitignore — что НЕ коммитить

Добавить в `/opt/ai-helper/.gitignore`:
- `project/deploy/docker-compose.override.yml` (dev-only)
- `**/*.bak.*` (наши бэкапы)
- `**/*.bak` (старые бэкапы)

### Антипаттерны (что НЕ делать)

- ❌ Править файл на хосте и НЕ делать sync/docker cp → игроки видят старое
- ❌ Патчить JS в игре без `bump.sh` → кэш браузера держит старое
- ❌ Коммитить .bak.* файлы
- ❌ `npx prisma migrate diff --shadow-database-url "$DATABASE_URL"` (см. 2.2)
- ❌ `docker compose down -v`
- ❌ Python `read_text/write_text` для CRLF-файлов (см. раздел 11)
- ❌ Оставлять docker-compose.override.yml активным в проде

