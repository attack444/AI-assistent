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

### Актуальные

| Файл | О чём |
|---|---|
| [RUNBOOK.md](RUNBOOK.md) | Деплой, откат, типовые инциденты, ротация секретов |
| [PRODUCT.md](PRODUCT.md) | Видение продукта, принципы, что упрощаем |
| [UI.md](UI.md) | Правила вёрстки и чек-лист UI-правок |
| [SITE_STRUCTURE.md](SITE_STRUCTURE.md) | Целевая карта сайта, навигация, монетизация |
| [FINAL_PRODUCT.md](FINAL_PRODUCT.md) | Финальная версия продукта: экраны, роли, сценарии, критерии запуска |
| [FUNCTIONAL_SPEC.md](FUNCTIONAL_SPEC.md) | Полная функциональность: экраны, кнопки, окна, состояния |
| [FEATURES.md](FEATURES.md) | Матрица функций: есть / частично / нет + приоритеты |
| [PRICING.md](PRICING.md) | За что платит клиент: токены, хостинг, add-ons |
| [TAXES.md](TAXES.md) | Налоги самозанятого и настройки Robokassa |
| [UX_AUDIT.md](UX_AUDIT.md) | Путь клиента: слабые места и вердикт |
| [DESIGN.md](DESIGN.md) | Дизайн-система, каркасы и макеты экранов |
| [UI_AUDIT.md](UI_AUDIT.md) | Мёртвые элементы и заглушки: что нашли и починили |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Архитектура: сервисы, сети, данные |
| [CURRENT_STATE.md](CURRENT_STATE.md) | Снимок: пользователи, проекты, cron, бэкапы |
| [WORKLOG.md](WORKLOG.md) | Журнал работ: что и когда сделано |
| [ROADMAP.md](ROADMAP.md) | Планы по этапам |
| [SECURITY_AUDIT.md](../SECURITY_AUDIT.md) | Аудит безопасности и статусы находок |
| [AGENTS.md](../AGENTS.md) · [PROJECT_RULES.md](../PROJECT_RULES.md) | Обязательные правила работы |

### Справочники

| Файл | О чём |
|---|---|
| [UI_KIT.md](UI_KIT.md) | Готовые классы и компоненты (кнопки, карточки, тосты) |
| [COMPONENTS.md](COMPONENTS.md) | Из чего собраны экраны |
| [MCP_SETUP.md](MCP_SETUP.md) | MCP-сервер (Cursor/GitHub) |

### Архив (историческое, не руководство к действию)

`docs/archive/` — старые отчёты и планы: `STATUS.md`, `FRONTEND_REPORT.md`,
`CONTENT_*`, `5MB2_ENHANCEMENT_PLAN.md`. Читать можно, опираться — нет.

## Как проверять изменения

```bash
# юнит/интеграционные тесты web (нужна тестовая БД на 5433)
cd /opt/ai-helper/neobrain/services/web
TEST_DATABASE_URL="postgresql://neobrain:neobrain@127.0.0.1:5433/neobrain_test?schema=public" \
TEST_REDIS_URL="redis://127.0.0.1:6379/15" npx jest --runInBand --forceExit

# e2e против живого прода
cd /opt/ai-helper/e2e && npx playwright test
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
