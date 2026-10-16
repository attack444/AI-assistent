# PROJECT RULES — NeoBrain & 5MB2 GAMES

**Для кого:** этот файл читается ПЕРВЫМ в новой сессии разработки.
**Цель:** не наступить дважды на одни грабли.

## 1. Что это за проект

Один бэкенд, два самостоятельных сайта:

- NeoBrain (neobrain.site) — B2B: деплой, SEO, ИИ-агент, обучение, подписки
- 5MB2 GAMES (5mb2.ru) — B2C: браузерные игры, лидерборды, донаты (будущее)

Стек: Node.js + Express + Prisma + PostgreSQL + Redis + EJS + Docker.
Один web-контейнер (neobrain-web) обслуживает оба сайта, различает по Host.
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


## 12. Работа с файлами: line endings (CRLF)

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
