# AI-assistent — репозиторий экосистемы

Два продукта в одном репозитории. **На VPS сейчас работает `project/`**; `neobrain/` — целевая платформа следующего этапа.

## Структура

| Папка | Что это | Статус |
|-------|---------|--------|
| [`project/`](project/) | AI Helper: Python API + Next.js панель + WordPress 5mb2.ru (SEO-агентство) | **Production на VPS** |
| [`neobrain/`](neobrain/) | NeoBrain SaaS + игровая студия 5mb2 (Node.js, Docker, PostgreSQL) | Разработка, не на проде |

Подробности и актуальный статус задач: [`STATUS.md`](STATUS.md).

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
# http://localhost/neobrain   http://localhost/games
```

Архитектура: [`neobrain/README.md`](neobrain/README.md).

## Ветки

| Ветка | Назначение |
|-------|------------|
| `main` | Стабильная база (отстаёт от production) |
| `cursor/complete-ai-helper-17f9` | **Production-ветка** — то, что на VPS `/opt/ai-helper` |
| `cursor/neobrain-ecosystem-7a6a` | NeoBrain + CMS студии + тесты |

## Документация

- **Бизнес-роадмап:** [`docs/BUSINESS_ROADMAP.md`](docs/BUSINESS_ROADMAP.md)
- **Статус задач:** [`STATUS.md`](STATUS.md)
- **MCP (Cursor + GitHub):** [`docs/MCP_SETUP.md`](docs/MCP_SETUP.md)
- План VPS: [`project/deploy/PLAN.md`](project/deploy/PLAN.md)
- Продуктовый цикл 5mb2: [`project/deploy/PRODUCT_CYCLE_RU.md`](project/deploy/PRODUCT_CYCLE_RU.md)
- Отложенные задачи: [`project/deploy/GROWTH_AND_REMINDERS_RU.md`](project/deploy/GROWTH_AND_REMINDERS_RU.md)
- Системный отчёт: [`project/deploy/SYSTEM_REPORT_RU.md`](project/deploy/SYSTEM_REPORT_RU.md)
