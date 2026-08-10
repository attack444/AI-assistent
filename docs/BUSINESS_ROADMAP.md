# Бизнес-архитектура платформы — август 2026

Цель: **три отдельных продукта на одном VPS**, максимум автоматизации, минимум расходов на токены.

## Продукты

| Продукт | Домен | Аудитория | Задача |
|---------|-------|-----------|--------|
| **5mb2** | `5mb2.ru` | Игроки, инвесторы | Игровая студия: каталог, релизы, блог, CMS |
| **NeoBrain** | `neobrain.ru` | B2B-клиенты | SaaS: сайты, SEO-автоматизация, IDE, обучение |
| **Панель сервера** | IP / `panel.*` | Только владелец | Хостинг, деплой, мониторинг, агент с tools |

## Два интерфейса

```
┌─────────────────────────────────────────────────────────────┐
│  ПАНЕЛЬ СЕРВЕРА (owner)          │  STUDIO (client)        │
│  /overview, /sites, /health       │  /studio                │
│  Полный доступ к VPS              │  Проекты, файлы, чат    │
│  DeepSeek + tools + MCP           │  Агент по проекту       │
│  WordPress → миграция             │  GitHub, деплой         │
└─────────────────────────────────────────────────────────────┘
```

| Интерфейс | URL | Auth | LLM |
|-----------|-----|------|-----|
| Панель | `/` | `PANEL_PASSWORD` | DeepSeek + tools (ремонт) |
| Studio | `/studio` | Email + тариф | Ollama → DeepSeek fallback |
| 5mb2 сайт | `5mb2.ru` | Публичный | Виджет Ollama |
| NeoBrain SaaS | `neobrain.ru` | SSO | Gateway: local → cloud |

## VPS 4 CPU / 6 GB / 60 GB — бюджет RAM

| Сервис | RAM | Примечание |
|--------|-----|------------|
| nginx | ~50 MB | |
| API (Python) | ~400 MB | |
| Next.js (панель + studio) | ~350 MB | |
| Ollama + qwen2.5:3b | ~2 GB | Основная локальная модель |
| PostgreSQL (neobrain) | ~400 MB | После миграции с MySQL |
| Redis | ~100 MB | |
| NeoBrain web + worker | ~500 MB | |
| **Итого** | ~3.8 GB | Запас ~2 GB |
| ~~MySQL + PHP~~ | ~~-1.2 GB~~ | Убрать после миграции 5mb2 с WP |

**Правило маршрутизации LLM:**

1. FAQ, виджет, meta-gen, черновики → **Ollama** (бесплатно)
2. SEO-аудит, простые правки → **Ollama 3b** или DeepSeek
3. Агент (архитектура, сложный код) → **DeepSeek** (платно, с quote до запуска)
4. Владелец в панели → DeepSeek + tools (приоритет качества)

## Источники дохода

| Направление | Продукт | Автоматизация |
|-------------|---------|---------------|
| SEO-услуги | NeoBrain SaaS | Авто-аудит, meta-gen, отчёты |
| Создание сайтов | Studio + deploy | ZIP/HTML → live, агент правит |
| Игры | 5mb2 студия | CMS релизов, анонсы |
| Обучение программированию | NeoBrain Learn | Уроки + sandbox + AI-наставник |
| Хостинг проектов | Тарифы Free/Starter/Pro | Лимиты в `public_plans.py` |

## Фазы реализации

### Фаза 0 — Стабилизация (неделя 1)
- [x] Консолидация веток (PR #27)
- [ ] Merge → main, обновить VPS
- [x] Security PR #13, #17–19
- [ ] DNS, ЮKassa, SMTP (ручные)

### Фаза 1 — Архитектура и фундамент
- [x] Документ бизнес-архитектуры
- [x] Ollama в NeoBrain gateway (локальные модели)
- [x] MCP-сервер (обёртка agent tools)
- [x] Studio IDE — клиентский интерфейс `/studio`
- [x] Docker overlay + nginx шаблон + `setup-neobrain.sh`
- [x] GitHub PAT в Studio

### Фаза 2 — Миграция 5mb2 на игровую студию (код готов, деплой позже)
- [x] `docker-compose.neobrain.yml` — общий Postgres/Redis/Ollama
- [x] `nginx-platform.conf.template` — panel / neobrain / 5mb2
- [x] `DEPLOY_LATER_RU.md` — команды для VPS
- [ ] Запуск на VPS (`setup-neobrain.sh`)
- [ ] 5mb2.ru → NeoBrain games (убрать WP SEO-тему)
- [x] SEO-услуги → продукт NeoBrain SaaS (не 5mb2.ru) — `/neobrain/uslugi` + заявки
- [x] Контент: каталог игр, релизы, CMS

### Фаза 3 — Автоматизация SEO
- [x] `seo_automation.py` — robots, sitemap, аудит HTML
- [x] `seo-auto-audit.py` — cron для client sites
- [x] Worker: расширенный SEO-аудит (viewport, canonical)
- [ ] Cron на VPS
- [ ] Интеграция Search Console / Вебмастер

### Фаза 4 — GitHub + MCP
- [x] MCP-сервер + `MCP_SETUP.md`
- [x] GitHub PAT в Studio (подключение/отключение)
- [ ] GitHub OAuth (опционально)
- [x] Агент Studio с tools для Pro-тарифа

### Фаза 5 — Обучение программированию
- [x] Модели Course/Lesson в Prisma + миграция
- [x] Страницы `/neobrain/learn` + seed «Веб с нуля»
- [x] Интерактивные задания в Studio

### Фаза 6 — Монетизация
- [ ] ЮKassa live
- [x] Тарифы: Free (Ollama) / Pro (DeepSeek + GitHub) — Studio(игры) не тариф, отдельный продукт 5mb2
- [x] Биллинг токенов NeoBrain — агент/мета-ген пишут TokenLog, дашборд `/neobrain/admin`, личная история `/neobrain/reports`

## Рекомендуемый стек обучения

| Курс | Формат | Модель |
|------|--------|--------|
| Веб с нуля | HTML/CSS/JS + deploy в Studio | Ollama |
| Python для автоматизации | Уроки + задачи в sandbox | Ollama → DeepSeek |
| Разработка игр | Godot 4 (web export) + 5mb2 портфолио | DeepSeek для кода |
| SEO для разработчиков | Практика на своём сайте в Studio | Авто-аудит worker |

## Технические решения

| Вопрос | Решение | Почему |
|--------|---------|--------|
| Два интерфейса | Next.js: `(panel)` + `(studio)` | Один деплой, общий API |
| Клиентский IDE | `/studio` + VS Code extension | Web для всех, VS Code для pro |
| MCP | `project/mcp_server.py` stdio | Cursor/Claude подключаются к вашим tools |
| GitHub | OAuth + `gh` CLI в агенте | PR/issues из чата |
| Локальные модели | Ollama qwen2.5:3b на VPS | 6 GB хватает, качество лучше 1.5b |
| Игровая студия | NeoBrain `games/*` + CMS | Уже в коде, без WP |
| SEO-агентство | NeoBrain SaaS, не 5mb2.ru | Разделение брендов |

## Следующий шаг после Фазы 1

Деплой NeoBrain на VPS параллельно с панелью → переключить 5mb2.ru на игровую студию.
