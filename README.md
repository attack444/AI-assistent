# AI-assistent — репозиторий экосистемы

Два продукта в одном репозитории, работают на VPS как **2 слоя**:

- **AI Helper** — единая панель управления сервером (`/console`)
- **NeoBrain** — публичный/клиентский слой (`neobrain.site`, `5mb2.ru` в games-режиме)

## Актуальная архитектура (2 слоя, 2026-08)

| Слой | Что это | URL / порт | Стек |
|------|---------|------------|------|
| **AI Helper** | Панель управления | `https://IP/console`, `:3000` | Python API `:8502` + Next.js (`project/web`, basePath=/console) |
| **NeoBrain** | Публичный слой | `neobrain.site`, `5mb2.ru`, `:8080` | Node.js/Express + EJS + PostgreSQL |

WordPress 5mb2 и `neobrain-web-ui` **выпилены из активного стека**.
Данные WP сохранены архивом на VPS: `/var/ai-helper/backups/` (дамп БД + tar.gz сайта)
и volume `deploy_mysql_data`. Из git/GitHub WP и web-ui удалены. Подробно:
[`project/deploy/WORDPRESS.md`](project/deploy/WORDPRESS.md).

## Структура

| Папка | Что это | Статус |
|-------|---------|--------|
| [`project/`](project/) | AI Helper: Python API + Next.js панель `/console` | **Production на VPS** |
| [`neobrain/`](neobrain/) | NeoBrain SaaS + игровая студия 5mb2 (Node.js, Docker, PostgreSQL) | **Production на VPS** |

Подробности и актуальный статус задач: [`STATUS.md`](STATUS.md).

## E2E-тесты

Полный набор Playwright: **34 passed / 1 skipped** (на сервере `/opt/ai-helper/e2e`,
baseURL `https://neobrain.site`). Отчёт и находки №1–5 — у владельца (`E2E-REPORT.md`).

## Быстрый старт (локально)

### AI Helper (`project/`)

```bash
cd project
./START.sh          # Linux/macOS
# или START.bat     # Windows
```

Панель на VPS: см. [`project/deploy/ACCESS.md`](project/deploy/ACCESS.md).

### NeoBrain (`neobrain/`)

```bash
cd neobrain
cp .env.example .env
docker compose up -d --build
```

Архитектура: [`neobrain/README.md`](neobrain/README.md).

## Ветки

| Ветка | Назначение |
|-------|------------|
| `main` | **Актуальная** — то, что на VPS `/opt/ai-helper` (коммиты из прода) |
| прочие `cursor/*` | Исторические ветки разработки (могут отставать от `main`) |

## Документация

- **Бизнес-роадмап:** [`docs/BUSINESS_ROADMAP.md`](docs/BUSINESS_ROADMAP.md)
- **Статус задач:** [`STATUS.md`](STATUS.md)
- **MCP (Cursor + GitHub):** [`docs/MCP_SETUP.md`](docs/MCP_SETUP.md)
- План VPS: [`project/deploy/PLAN.md`](project/deploy/PLAN.md)
- WordPress (архив): [`project/deploy/WORDPRESS.md`](project/deploy/WORDPRESS.md)
- Продуктовый цикл 5mb2: [`project/deploy/PRODUCT_CYCLE_RU.md`](project/deploy/PRODUCT_CYCLE_RU.md)
- Отложенные задачи: [`project/deploy/GROWTH_AND_REMINDERS_RU.md`](project/deploy/GROWTH_AND_REMINDERS_RU.md)
- Системный отчёт: [`project/deploy/SYSTEM_REPORT_RU.md`](project/deploy/SYSTEM_REPORT_RU.md)
