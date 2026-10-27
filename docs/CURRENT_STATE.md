# NeoBrain — текущее состояние (снимок)

**Обновлено:** 2026-10-27. Подробности и история — в [WORKLOG.md](WORKLOG.md).

## Что это

Платформа для работы над сайтами клиентов: ИИ-агент в IDE + SEO-аудит +
хостинг/деплой. Публичный вход — лендинг `/`, вход/регистрация —
`/neobrain/login`. `5mb2.ru` — игровая студия на том же бэкенде.

## Пользователи (прод)

| Email | Роль | Зачем |
|---|---|---|
| slavasundukov887@yandex.ru | **admin** | основной аккаунт (пароль тестовый, см. e2e) |
| slavasundukov887@gmail.com | client | второй аккаунт |
| demo@neobrain.site | client | витрина демо-сайтов |

## Демо-проекты (demo@neobrain.site)

| Название | Тип | URL |
|---|---|---|
| Барбершоп «Классика» | static | barbershop-klassika.neobrain.site |
| Кофейня «Утро» | static | kofeinia-utro-sait-vizitka.neobrain.site |
| Пекарня «Зерно» | static | pekarnia-zerno.neobrain.site |
| Фитнес-клуб «Импульс» | static | fitnes-klub-impul-s.neobrain.site |

## Страницы

| URL | Что | Кому |
|---|---|---|
| `/` | Лендинг продукта | все |
| `/neobrain/login` | Вход и регистрация | гости |
| `/neobrain/dashboard` | Кабинет | после входа |
| `/neobrain/chat` | IDE + ИИ-агент | после входа |
| `/neobrain/projects` | Сайты, деплой, домены | после входа |
| `/neobrain/seo`, `/neobrain/seo-tools` | SEO | все |
| `/neobrain/learn` | Обучение | все |
| `/neobrain/admin` | Админка | admin |
| `/neobrain` | 301 на `/` | — |
| 5mb2.ru | игровая студия | все |

## Проверки

| Что | Как | Статус |
|---|---|---|
| Jest (web API) | `cd neobrain/services/web && npx jest --runInBand` | 95/95 |
| Playwright e2e | `cd e2e && npx playwright test` (живой прод) | запускать вручную |
| UI-метрики | `node neobrain/scripts/ui-audit.js` | см. UI.md |

Тестам нужны тестовая БД (`127.0.0.1:5433`) и Redis (`127.0.0.1:6379/15`) —
см. `docs/RUNBOOK.md`.

## Инфраструктура

| Компонент | Где |
|---|---|
| web / worker / gateway | Docker Swarm stack `neobrain`, образы `deploy-neobrain-*:latest` |
| PostgreSQL | контейнер `ai-helper-db`, доступ через `neobrain-pgbouncer` |
| Redis | контейнер `ai-helper-redis` (алиас `redis` в overlay-сети) |
| Деплой | `project/deploy/redeploy-neobrain.sh` (грузит `.env`, force-update) |
| Бэкапы | `/var/backups/neobrain/` + Cloudflare R2 (`rclone r2:neobrain-backups`) |

## Cron (автоматика)

| Расписание | Что | Лог |
|---|---|---|
| каждую минуту | process-pending-domains | `/var/log/ai-helper/domains.log` |
| */2 мин | metrics.py | `/var/log/ai-helper/metrics.log` |
| */5 мин | circuit-breaker, sync-uptime-monitors | `/var/log/ai-helper/*.log` |
| 03:00 | backup_neobrain | `/var/log/ai-helper/backup_neobrain.log` |
| 04:00 | backup-offsite | `/var/log/ai-helper/backup-offsite.log` |

## Ключевые файлы

| Файл | Что |
|---|---|
| `neobrain/services/web/src/` | web: Express, роуты, контроллеры, EJS |
| `neobrain/services/worker/src/index.js` | BullMQ-воркеры |
| `neobrain/services/llm-gateway/` | прокси к LLM |
| `neobrain/prisma/schema.prisma` | схема БД |
| `project/deploy/docker-stack.yml` | прод-стек |
| `e2e/tests/` | Playwright |

## Правила

1. Перед миграцией БД — `pg_dump`.
2. Боевой `DATABASE_URL` не передавать в `--shadow-database-url`.
3. `.env` не `source` — только построчное чтение.
4. После правки — rebuild + force-update, затем проверка страниц.
5. 5mb2.ru не ломать: он на том же web-сервисе.
