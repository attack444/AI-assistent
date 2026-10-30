# Документация NeoBrain — начни здесь

Это единственная точка входа. Остальные файлы — по ссылкам ниже; если файл
не упомянут здесь, он, скорее всего, устарел и лежит в `docs/archive/`.

## Что это за продукт

NeoBrain — рабочее место для сайтов клиентов:

1. **ИИ-агент + IDE** (`/neobrain/chat`) — правит код сайта по описанию задачи,
   показывает diff, деплоит.
2. **SEO-аудит** (`/neobrain/seo`, `/neobrain/seo-tools`) — проверка страниц,
   отчёты, правки.
3. **Хостинг/деплой** (`/neobrain/projects`, `/neobrain/deploy`) — сайты клиентов
   в изолированных контейнерах, домены, публикация.

Публичный лендинг — `/` (гость), вход/регистрация — `/neobrain/login`.
`5mb2.ru` — игровая студия на том же бэкенде (отдельная тема и контент).

## Главные адреса

| URL | Что |
|---|---|
| `/` | Лендинг продукта (индексируется) |
| `/neobrain/login` | Вход и регистрация (noindex) |
| `/neobrain/dashboard` | Кабинет после входа |
| `/neobrain/chat` | IDE с агентом |
| `/neobrain/projects` | Сайты клиента, деплой, домены |
| `/neobrain/seo` · `/neobrain/seo-tools` | SEO-аудит |
| `/neobrain/learn` | Обучение (уроки + проверки кода) |
| `/neobrain/admin` | Админка (роль admin) |
| `5mb2.ru/games/*` | Игровая студия |

## Карта кода

| Путь | Что внутри |
|---|---|
| `neobrain/services/web/src/app.js` | Express-приложение, порядок middleware |
| `neobrain/services/web/src/routes/` | Роуты: `neobrain-routes/*`, `games.js`, `siteRoutes.js` |
| `neobrain/services/web/src/controllers/` | Логика страниц и API |
| `neobrain/services/web/src/views/` | EJS-шаблоны (`neobrain/`, `games/`, `partials/`) |
| `neobrain/services/web/src/public/neobrain/` | CSS/JS публичного слоя |
| `neobrain/services/worker/src/index.js` | BullMQ-воркеры: `seo-audit`, `game-release`, `deploy` |
| `neobrain/prisma/schema.prisma` | Схема БД |
| `project/deploy/docker-stack.yml` | Прод-стек Swarm (web/worker/gateway) |
| `project/deploy/redeploy-neobrain.sh` | Безопасный деплой с загрузкой `.env` |
| `e2e/tests/` | Playwright-тесты на живом проде |

## Документы

### Справочная база (читать первыми)

| Файл | О чём |
|---|---|
| [HANDBOOK.md](HANDBOOK.md) | **Как устроен проект целиком, простыми словами:** два сайта, деньги, лимиты, агент, безопасность |
| [STACK.md](STACK.md) | **Стек и ключевые факты:** версии, сервисы, порты, БД, секреты, интеграции |
| [RUNBOOK.md](RUNBOOK.md) | Деплой, откат, миграции, типовые инциденты, ротация секретов |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Как устроено: сервисы, топология Swarm, сайты клиентов, агент |
| [LOCAL_WORKFLOW.md](LOCAL_WORKFLOW.md) | Локальная разработка и доставка на сервер |

### Актуальные

| Файл | О чём |
|---|---|
| [CURRENT_STATE.md](CURRENT_STATE.md) | Снимок текущего состояния (обновлён 2026-10-30) |
| [PRODUCT.md](PRODUCT.md) | Видение продукта, принципы, что упрощаем |
| [UI.md](UI.md) | Правила вёрстки и чек-лист UI-правок |
| [SITE_STRUCTURE.md](SITE_STRUCTURE.md) | Целевая карта сайта, навигация, монетизация (proposal) |
| [FINAL_PRODUCT.md](FINAL_PRODUCT.md) | Финальная версия продукта: экраны, роли, сценарии |
| [FUNCTIONAL_SPEC.md](FUNCTIONAL_SPEC.md) | Функциональность: экраны, кнопки, состояния (частично — план) |
| [FEATURES.md](FEATURES.md) | Матрица функций: есть / частично / нет |
| [PRICING.md](PRICING.md) | За что платит клиент: токены, хостинг, add-ons |
| [TAXES.md](TAXES.md) | Налоги самозанятого и настройки Robokassa |
| [SEO_SERVICES.md](SEO_SERVICES.md) | SEO-услуги (в коде сейчас 4 из описанных) |
| [UX_AUDIT.md](UX_AUDIT.md) · [UX_PRIORITIES.md](UX_PRIORITIES.md) | Путь клиента: слабые места и приоритеты |
| [DESIGN.md](DESIGN.md) | Дизайн-система, каркасы и макеты экранов |
| [UI_AUDIT.md](UI_AUDIT.md) | Мёртвые элементы и заглушки: что нашли и починили |
| [UI_AUDIT_LIVE_2026-10-30.md](UI_AUDIT_LIVE_2026-10-30.md) | **Замер вёрстки на живом сайте:** overflow, мелкие тапы, скриншоты |
| [WORKLOG.md](WORKLOG.md) | Журнал работ: что и когда сделано |
| [ROADMAP.md](ROADMAP.md) | Планы по этапам |
| [PRODUCT_VISION.md](PRODUCT_VISION.md) | Видение продукта (расширенное) |
| [AUDIT_2026-10-30.md](AUDIT_2026-10-30.md) | **Последний аудит:** найденные баги, что исправлено, что открыто |
| [AUDIT_2026-10-28.md](AUDIT_2026-10-28.md) | Предыдущий аудит (безопасность, платежи, SSRF) |
| [SECURITY_AUDIT.md](../SECURITY_AUDIT.md) | Аудит безопасности и статусы находок |
| [AGENTS.md](../AGENTS.md) · [PROJECT_RULES.md](../PROJECT_RULES.md) | Обязательные правила работы (второй — из Compose-эпохи, см. предупреждение в нём) |

### Справочники

| Файл | О чём |
|---|---|
| [UI_KIT.md](UI_KIT.md) | Готовые классы и компоненты (кнопки, карточки, тосты) |
| [COMPONENTS.md](COMPONENTS.md) | Из чего собраны экраны |
| [MCP_SETUP.md](MCP_SETUP.md) | MCP-сервер (Cursor/GitHub) |

### Архив (историческое, не руководство к действию)

`docs/archive/` — старые отчёты и планы: `STATUS.md`, `FRONTEND_REPORT.md`,
`CONTENT_*`, `5MB2_ENHANCEMENT_PLAN.md`. Читать можно, опираться — нет.
Ссылки внутри архива местами битые (файлы переехали) — это ожидаемо.

## Как проверять изменения

```bash
# 1. Синтаксис — быстро, без зависимостей, работает даже без БД
node --check <file>

# 2. Юнит-тесты, которым не нужна БД (7 файлов / 33 теста)
cd neobrain/services/web && NODE_ENV=test npx jest \
  tests/agentBudget.test.js tests/agentModelRouter.test.js tests/robokassa.test.js \
  tests/agentTrace.test.js tests/agentVerification.test.js \
  tests/agentOrchestrator.test.js tests/learnChecks.test.js --runInBand

# 3. Полный набор (нужны PostgreSQL + Redis)
#    CI: Postgres 5432. Сервер: контейнеры test-pg (5433) + test-redis (6379).
TEST_DATABASE_URL='postgresql://neobrain:neobrain@127.0.0.1:5433/neobrain_test?schema=public' \
TEST_REDIS_URL='redis://127.0.0.1:6379/15' \
UPLOADS_ROOT=/tmp/u SITES_ROOT=/tmp/s npx jest --runInBand --forceExit

# 4. e2e против живого прода
cd /opt/ai-helper/e2e && npx playwright test
```

Всего объявлено 99 тестов Jest и 30 файлов Playwright (78 сценариев).

Аудит-утилиты (из ревью 2026-10-30), запускаются из корня:

```bash
node scripts/env-audit.js        # переменные: код vs .env.example vs docker-stack.yml
node scripts/sql-table-audit.js  # таблицы из сырого SQL vs schema.prisma/migrations
```

UI-проверки — без «смотрения глазами» (правило AGENTS.md): размеры, переполнение,
наложения, консольные ошибки снимаются Playwright-скриптом
`neobrain/scripts/ui-audit.js`. Скриншоты прикладываются к отчёту, но решения
принимаются по метрикам.

## Принципы

1. **Один экран — одна задача.** Клиенту не нужен «конструктор всего»; нужен
   путь «описал → увидел diff → опубликовал».
2. **Не плодить страницы и стили.** Новый `!important`-слой поверх старого —
   это баг, а не фикс.
3. **Всё проверяемо.** После правки — тест или объективная метрика, а не «стало
   красивее».
4. **Секреты — только в `.env` на сервере**, не в git и не в документации.
