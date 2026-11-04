# NeoBrain — текущее состояние (снимок)

**Обновлено:** 2026-11-04 (канон продукта — [SITE_IDENTITY.md](SITE_IDENTITY.md)).
История — в [WORKLOG.md](WORKLOG.md), проблемы — в
[AUDIT_2026-10-30.md](AUDIT_2026-10-30.md).

> Это **снимок**, а не вечное состояние. Топология и адреса ниже сверены с
> кодом; прод-данные (пользователи, проекты, cron, pgbouncer) локально не
> проверяются.

## Что это

Платформа, где ИИ-агент работает с файлами проекта (код, тексты, данные,
документы), плюс SEO-инструменты и обучение. Хостинг/деплой/публикация сайтов
из продукта убраны. Публичный вход — лендинг `/`, вход/регистрация —
`/neobrain/login`. `5mb2.ru` — игровая студия на том же бэкенде и той же БД,
но **со своей авторизацией игроков** (`GameUser`, host-only кука) — SSO между
доменами нет.

## Страницы

| URL | Что | Кому |
|---|---|---|
| `/` | Лендинг продукта | все |
| `/neobrain/login` | Вход и регистрация | гости |
| `/neobrain/dashboard` | Кабинет | после входа |
| `/neobrain/ide` | IDE + ИИ-агент (рабочая папка) | после входа |
| `/neobrain/agent` · `/neobrain/agents` | Новая задача / роли агента | после входа |
| `/neobrain/projects` | Проекты (файлы), без деплоя | после входа |
| `/neobrain/seo` | SEO-аудит | **только после входа** |
| `/neobrain/seo-tools` | Бесплатные SEO-инструменты | все |
| `/neobrain/learn` | Обучение | все |
| `/neobrain/admin` | Админка | admin |
| `/neobrain` | 301 на `/` | — |
| 5mb2.ru | игровая студия (каталог, блог, игры) | все |

## Проверки

| Что | Как | Факт |
|---|---|---|
| Синтаксис JS | `node --check` по 243 файлам | 0 ошибок |
| Jest: юнит (без БД) | 7 файлов | **33 теста, проходят** |
| Jest: всё | `api.test.js` + юнит | **объявлено 99 тестов**; для запуска нужны Postgres + Redis |
| Playwright e2e | `e2e/` против живого прода | 30 файлов / 78 сценариев, запуск вручную |
| Схема БД | `schema.prisma` ↔ миграции | 45 моделей ↔ 45 таблиц, 47 миграций — сходится |
| UI-метрики | `node neobrain/scripts/ui-audit.js` | см. UI.md |

Юнит-тестам БД не нужна; интеграционным — PostgreSQL
(`neobrain:neobrain@127.0.0.1:5432/neobrain_test`) и Redis (`.../15`).
См. [RUNBOOK.md](RUNBOOK.md).

## Инфраструктура

| Компонент | Где |
|---|---|
| web / worker / gateway | Docker **Swarm** стек `neobrain`, сервисы `neobrain_web` / `neobrain_worker` / `neobrain_gateway`, образы `deploy-neobrain-*:latest` |
| PostgreSQL | контейнер `ai-helper-db` (Compose), доступ через pgbouncer |
| Redis | контейнер `ai-helper-redis`, БД `1` для neobrain |
| Деплой (полный) | `project/deploy/deploy.sh` (его вызывает CD) |
| Деплой (только web) | `project/deploy/redeploy-neobrain.sh` |
| CD | `.github/workflows/deploy.yml` (push в `main` → SSH → `deploy.sh`) |
| Миграции | автоматически в `deploy.sh` (шаг 3/5: статус → дамп → `migrate deploy`) |
| Релиз | merge `dev` → `main`; пуш в `main` = тесты, затем деплой (`needs: test`) |
| Бэкапы | `/var/backups/neobrain/` + Cloudflare R2 (`rclone r2:neobrain-backups`) |

## Cron (автоматика)

| Расписание | Что | Лог |
|---|---|---|
| каждую минуту | process-pending-domains | `/var/log/ai-helper/domains.log` |
| */2 мин | metrics.py | `/var/log/ai-helper/metrics.log` |
| */5 мин | circuit-breaker, sync-uptime-monitors | `/var/log/ai-helper/*.log` |
| 03:00 | backup_neobrain | `/var/log/ai-helper/backup_neobrain.log` |
| 04:00 | backup-offsite | `/var/log/ai-helper/backup-offsite.log` |

Проверить на сервере: `crontab -l | grep ai-helper`.

## Ключевые файлы

| Файл | Что |
|---|---|
| `neobrain/services/web/src/app.js` | сборка Express, порядок middleware, catch-all |
| `neobrain/services/web/src/routes/` | `neobrain-routes/*`, `games.js`, `siteRoutes.js`, `admin.js` |
| `neobrain/services/worker/src/index.js` | BullMQ-воркеры (`deploy`, `seoAudit`, `gameRelease`) |
| `neobrain/services/llm-gateway/` | прокси к LLM |
| `neobrain/prisma/schema.prisma` | схема БД (45 моделей) |
| `project/deploy/docker-stack.yml` | прод-стек Swarm |
| `project/deploy/deploy.sh` | канонический деплой |
| `e2e/tests/` | Playwright |

## Правила

1. Перед миграцией БД — `pg_dump` / `backup_neobrain.sh`.
2. Боевой `DATABASE_URL` не передавать в `--shadow-database-url`.
3. `.env` не `source` — только построчное чтение.
4. После правки — rebuild + force-update, затем проверка страниц.
5. 5mb2.ru не ломать: он на том же web-сервисе и той же БД.
6. Прод — **Swarm**, не Compose: `docker compose up` ничего не обновит.

