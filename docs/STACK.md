# Стек и ключевые факты

**Обновлено:** 2026-10-30 · версия репозитория: `f8dfb4e7` + правки аудита
**Актуально для:** локальной копии `D:\Рабочая\ai-helper-work` и прод-сервера
`/opt/ai-helper` (ветка `main`).

Это справочная карточка: что именно крутится, в каких версиях, на каких портах,
откуда берёт настройки и где живёт состояние. Если нужен «как это работает» —
[docs/ARCHITECTURE.md](ARCHITECTURE.md); если «как деплоить/чинить» —
[docs/RUNBOOK.md](RUNBOOK.md).

---

## 1. Что за продукт

`neobrain.site` — платформа для работы над сайтами клиентов: ИИ-агент правит код,
платформа собирает и публикует сайт, отдельно живут SEO-аудит и обучение.
`5mb2.ru` — игровая студия (каталог, блог, браузерные игры) **на том же
бэкенде и той же БД**, но со своим контентом, темой и отдельной авторизацией
игроков.

> ⚠️ Распространённая ошибка в старой документации: «единый SSO между
> neobrain.site и 5mb2.ru». Его нет. Клиенты NeoBrain — модель `User`
> (кука сессии), игроки 5mb2 — `GameUser`/`GameSession` (host-only кука
> `nb_game_session`, без `Domain`). См. `middleware/authGame.js`.
> `COOKIE_DOMAIN` расшаривает куку только между поддоменами одного родителя,
> а `.site` и `.ru` — разные registrable-домены.

---

## 2. Стек по слоям

| Слой | Технология | Версия (из lock-файлов) |
|---|---|---|
| Runtime | Node.js | 22 (`node:22-alpine` в Dockerfile); локально проверено на 24.18.1 |
| Веб-сервер | Express | 4.22.2 |
| Шаблоны | EJS (SSR, без сборки) | 3.1.10 |
| Фронтенд | обычный JS + CSS, без бандлера | — |
| ORM | Prisma Client / Prisma CLI | 6.19.3 |
| БД | PostgreSQL | 16 (`postgres:16-alpine`) |
| Кэш/очереди | Redis + BullMQ | Redis 7; bullmq 5.81.3; ioredis 5.11.1 |
| Валидация | zod | 3.25.76 |
| Сессии/куки | cookie-parser + своя реализация | 1.4.7 |
| Пароли | bcryptjs | 2.4.3 |
| Rate limit | express-rate-limit + rate-limit-redis | 7.5.1 / 4.3.1 |
| Файлы | multer, adm-zip | 2.2.0 / 0.6.0 |
| Почта | nodemailer | 9.0.5 |
| PDF | pdfkit | 0.20.2 |
| HTML-парсинг/аудит | jsdom | 24.1.3 |
| HTTP-клиент | undici | 7.29.0 |
| MCP | @modelcontextprotocol/sdk | 1.32.1 |
| Проверка кода (рантайм!) | eslint / html-validate / typescript | 9.39.5 / 9.7.1 / 5.9.3 |
| Тесты web | jest + supertest | 30.4.2 / 7.2.2 |
| E2E | Playwright | 1.62.1 |
| Оркестрация прод | **Docker Swarm** | `docker stack deploy` |
| Оркестрация локально | Docker Compose | `neobrain/docker-compose.yml` |
| Прокси/TLS | nginx на хосте | — |

### Почему eslint/html-validate/typescript — в `dependencies`, а не в `devDependencies`

Это не ошибка. `services/web/src/app.js` при старте делает fail-fast проверку
наличия этих трёх пакетов, а `src/agentVerification.js` запускает eslint и
html-validate **в рантайме**, проверяя код, который сгенерировал ИИ-агент.
Поэтому они обязаны быть в прод-образе. Побочный эффект: в `package-lock.json`
их транзитивные зависимости помечены как прод-зависимости (не `dev`).

---

## 3. Сервисы

### Прод (Docker Swarm, стек `neobrain`)

| Сервис Swarm | Образ | Порт | Что делает |
|---|---|---|---|
| `neobrain_web` | `deploy-neobrain-web:latest` | 8080 (ingress) | Express: оба сайта, REST API, SSR, `/health` |
| `neobrain_gateway` | `deploy-neobrain-gateway:latest` | 8090 (внутри сети) | Прокси к LLM: выбор модели, токены, цена в ₽, fallback |
| `neobrain_worker` | `deploy-neobrain-worker:latest` | — | BullMQ: `deploy`, `seoAudit`, `gameRelease` |

Инфраструктура остаётся в Compose (вне Swarm): `ai-helper-db` (PostgreSQL),
`ai-helper-redis` (Redis), `neobrain-pgbouncer` (пулер, описан в RUNBOOK).

### Локально (`neobrain/docker-compose.yml`)

`postgres`, `redis`, `llm-gateway`, `web`, `worker`, `nginx` (80).
Отличается от прода: пароли по умолчанию, нет секретов Swarm, nginx внутри
compose, а не на хосте.

### Легаси (не участвует в прод-стеке NeoBrain, но **запущено** на сервере)

| Компонент | Порт | Статус на 2026-10-30 |
|---|---|---|
| `ai-helper-app` — Python AI Helper | 127.0.0.1:8502 | контейнер `Up (healthy)`, nginx `sites-enabled/ai-helper` проксирует `/api/` |
| `ai-helper-web` — Next.js панель | ~~3000~~ | **удалена 2026-10-30:** контейнер остановлен, `/console` → `410 Gone`, исходники `project/web/` убраны из репозитория, watchdog её больше не проверяет |
| `neobrain-pgbouncer` | — | **остановлен** (`Exited`); приложение ходит в БД напрямую |
| `neobrain-gateway` (compose-эпоха) | — | дубликат Swarm-сервиса `neobrain_gateway`, всё ещё `Up` |

Ни один из них не пересобирается `deploy.sh` — правки Python/панели на прод
таким путём не доезжают. Решение «выключать или возвращать в деплой» — за
владельцем, см. [AUDIT_2026-10-30.md](AUDIT_2026-10-30.md), п. 3.9.

---

## 4. Данные

| Что | Значение |
|---|---|
| БД | PostgreSQL, база `neobrain` |
| Схема | `neobrain/prisma/schema.prisma` |
| Моделей / таблиц | 45 / 45 (у каждой модели свой `@@map`) |
| Миграций | 47 (`neobrain/prisma/migrations/`) |
| Redis | отдельная БД `1` для neobrain (`redis://...:6379/1`) |
| Очереди BullMQ | `deploy`, `seoAudit`, `gameRelease` |
| Файлы сайтов | `SITES_ROOT=/data/sites` (bind-mount с хоста) |
| Загрузки | `UPLOADS_ROOT=/data/uploads` (volume) |
| Настройки ИИ | `/app/data` (volume, `llm-settings.json`) |

> **Миграции применяет `deploy.sh`** (шаг 3 из 5): проверка `migrate status` →
> при необходимости `pg_dump` в `/var/backups/neobrain/` → `migrate deploy`.
> Делается ДО пересоздания контейнеров, поэтому упавшая миграция не трогает
> работающий стек. При старте контейнера миграции не запускаются (у `web` нет
> `command`), поэтому сокращённый `redeploy-neobrain.sh` схему не меняет —
> применяйте его только когда миграций нет.

---

## 5. Конфигурация и секреты

| Где | Что |
|---|---|
| `/opt/ai-helper/project/.env` | основной файл переменных прод-сервера (perms 600) |
| Docker secrets | `session_secret`, `gateway_auth_token`, `smtp_pass` (external) |
| `neobrain/.env.example` | документированный список переменных |
| Чтение секретов | `*/src/secrets.js` → `/run/secrets/<lower>` → fallback на env |

`SESSION_SECRET`, `GATEWAY_AUTH_TOKEN`, `SMTP_PASS` передаются **файлами**
Docker secrets, поэтому их нет в `environment:` стека — это нормально, а не
пропуск. Переменные, которые читаются **только** из `process.env`, обязаны быть
в `docker-stack.yml`; иначе в проде они пустые (так было с `TASK_NOTIFY_TOKEN`
и `WEB_INTERNAL_URL` — исправлено 2026-10-30).

---

## 6. Внешние интеграции

| Интеграция | Назначение | Ключевые переменные |
|---|---|---|
| Robokassa | оплата подписок/донатов | `ROBOKASSA_*` |
| VK | OAuth-вход, Mini Apps, платежи, алерты админу | `VK_*` |
| Yandex | OAuth-вход, Вебмастер, Метрика | `YANDEX_*` |
| GitHub | OAuth + деплой из репозитория | `GITHUB_CLIENT_*` |
| Google | Search Console / Analytics (OAuth) | `GOOGLE_CLIENT_*` |
| SMTP | письма (регистрация, отчёты, «задача выполнена») | `SMTP_*`, secret `smtp_pass` |
| LLM | DeepSeek / Anthropic через `llm-gateway` | `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY` |
| Telegram | **выключен 2026-10-22** (оставлен VK) | `telegram.js` — мёртвый код |

---

## 7. Адреса

Публичные: `/` (лендинг), `/neobrain/login`, `/neobrain/plans`, `/neobrain/agent`,
`/neobrain/blog`, `/neobrain/about`, `/neobrain/faq`, `/neobrain/seo-tools`,
`/neobrain/learn`, `/neobrain/examples`,
юридические (`/neobrain/oferta|privacy|refund|requisites`).

Под входом: `/neobrain/dashboard`, `/neobrain/ide`, `/neobrain/projects`,
`/neobrain/cabinet`, `/neobrain/integrations`, `/neobrain/seo`, `/neobrain/balance`,
`/neobrain/profile`, `/s/<slug>/{dashboard,analytics,settings}`, `/neobrain/admin`.

Редиректы (301): `/neobrain` → `/`, `/neobrain/ai-agent` → `/`,
`/neobrain/uslugi` и `/neobrain/uslugi/:slug` → `/neobrain/seo-tools`;
302: `/neobrain/deploy` → `/neobrain/chat` → `/neobrain/ide`;
на игровом хосте `/games` → `/`, `/games/gallery` и `/games/fun` → каталог.

Служебные: `/health`, `/health/agent`, `/health/deploy`, `/health/seo`,
`/sitemap.xml`, `/sitemap_index.xml`, `/robots.txt`, `/p/{projectId}/`,
`/static/*`, `/uploads/*`.

---

## 8. Проверки

```bash
# Синтаксис всех JS (быстро, без зависимостей)
node --check <file>

# Юнит-тесты без БД (проходят где угодно)
cd neobrain/services/web && NODE_ENV=test npx jest tests/agentBudget.test.js \
  tests/agentModelRouter.test.js tests/robokassa.test.js \
  tests/agentTrace.test.js tests/agentVerification.test.js \
  tests/agentOrchestrator.test.js tests/learnChecks.test.js --runInBand

# Полный набор — нужны PostgreSQL и Redis
cd neobrain/services/web
TEST_DATABASE_URL='postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public' \
TEST_REDIS_URL='redis://127.0.0.1:6379/15' \
UPLOADS_ROOT=/tmp/u SITES_ROOT=/tmp/s npx jest --runInBand --forceExit
```

Всего объявлено 99 тестов Jest (`api.test.js` + 8 юнит-файлов) и 30 файлов
Playwright (78 сценариев) — e2e гоняются **против живого прода**.

Дополнительно в `scripts/` лежат две аудит-утилиты из этого ревью:

```bash
node scripts/env-audit.js        # переменные: код vs .env.example vs stack
node scripts/sql-table-audit.js  # таблицы из сырого SQL vs schema/migrations
```

---

## 9. Локальная копия: что работает без сервера

Проверено 2026-10-30 на самой копии:

| Проверка | Работает? |
|---|---|
| `node --check` по всем JS | ✅ 243 файла |
| `npm install` в `services/web` | ✅ ~650 пакетов, 3 мин |
| `prisma generate` | ✅ **через зеркало** (см. ниже) |
| Загрузка Express-приложения | ✅ `require("./src/app")` не падает |
| Юнит-тесты без БД | ✅ **8 файлов / 39 тестов** |
| `api.test.js`, e2e | ❌ нужны PostgreSQL + Redis (локально нет) |

Ключевой момент — Prisma иначе не генерируется из-за блокировки
`binaries.prisma.sh` (`ECONNRESET`). В `Dockerfile` это уже обходится зеркалом,
и тот же приём работает локально:

```bash
cd neobrain/services/web
PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma \
  npx prisma generate --schema=../../prisma/schema.prisma
```

Без БД приложение загрузится, но упадёт на первом запросе к базе. Варианты
получить рабочую БД **без установки Docker**:

1. **SSH-туннель к тестовой БД на сервере** (там есть контейнер `test-pg`,
   опубликованный на `127.0.0.1:5433`):
   ```bash
   ssh -N -L 5433:127.0.0.1:5433 root@77.91.94.29
   # в другом терминале:
   TEST_DATABASE_URL='postgresql://neobrain:neobrain@127.0.0.1:5433/neobrain_test?schema=public'
   ```
   Это **тестовая** БД (`neobrain_test`), прод-данные не затрагиваются.
2. **Docker Desktop локально** — чище всего: `docker compose -f neobrain/docker-compose.yml up postgres redis`.

Windows-специфика: npm 11 не запускает install-скрипты (allow-scripts), поэтому
Prisma postinstall не выполняется — после `npm install` нужно явно
`prisma generate` (команда выше).
