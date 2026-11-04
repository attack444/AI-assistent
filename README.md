# NeoBrain — платформа для работы с файлами через ИИ-агента

ИИ-агент в IDE, SEO-инструменты и обучение в одном месте: клиент описывает
задачу по-русски, агент реально читает и меняет файлы проекта (код, тексты,
данные, документы), показывает diff и результат. Хостинг/деплой/публикация
сайтов из продукта убраны — это не конструктор сайтов и не чат с ИИ.

**Канон продукта:** [docs/SITE_IDENTITY.md](docs/SITE_IDENTITY.md) — что сайт
делает, чего не делает, термины и правила контента. Если старые документы
противоречат — прав этот файл.

| | |
|---|---|
| Прод | https://neobrain.site · https://5mb2.ru (игровая студия на том же бэкенде) |
| Стек | Node.js 22 / Express 4.22 + EJS · PostgreSQL 16 / Prisma 6.19 · Redis 7 / BullMQ 5 · Docker Swarm |
| Репозиторий | монорепо, прод-чек `main` = `/opt/ai-helper` на VPS |

Полная карточка стека (версии, порты, сервисы, переменные) — [docs/STACK.md](docs/STACK.md).

## С чего начать

- **Карта проекта и документации** — [docs/README.md](docs/README.md)
- **Канон продукта** — [docs/SITE_IDENTITY.md](docs/SITE_IDENTITY.md)
- **Стек и ключевые факты** — [docs/STACK.md](docs/STACK.md)
- **Деплой, откат, инциденты** — [docs/RUNBOOK.md](docs/RUNBOOK.md)
- **Локальная разработка** — [docs/LOCAL_WORKFLOW.md](docs/LOCAL_WORKFLOW.md)
- **Продукт и принципы (историческое)** — [docs/PRODUCT.md](docs/PRODUCT.md)
- **Правила вёрстки** — [docs/UI.md](docs/UI.md)
- **Журнал работ** — [docs/WORKLOG.md](docs/WORKLOG.md)
- **Последний аудит** — [docs/AUDIT_2026-10-30.md](docs/AUDIT_2026-10-30.md)

## Быстрый старт (сервер)

```bash
cd /opt/ai-helper/project/deploy
docker stack services neobrain          # что запущено
curl -s -o /dev/null -w "%{http_code}\n" https://neobrain.site/
```

Деплой после правок кода — полный путь (собирает **все три** образа,
`git pull`, stack deploy, force-update, smoke):

```bash
ssh -p 2222 root@77.91.94.29 "bash /opt/ai-helper/project/deploy/deploy.sh"
```

Только web, когда образ уже собран (не собирает образы, не трогает gateway):

```bash
cd /opt/ai-helper/neobrain
docker build -t deploy-neobrain-web:latest -f services/web/Dockerfile .
bash /opt/ai-helper/project/deploy/redeploy-neobrain.sh
```

> **Миграции БД применяются автоматически** шагом 3 из 5 в `deploy.sh`
> (проверка статуса → дамп → `migrate deploy`), до пересоздания контейнеров.
> Если миграция падает, работающий стек не трогается. Подробности —
> [docs/RUNBOOK.md](docs/RUNBOOK.md), раздел «Миграции БД».

## Структура

| Папка | Что это | Статус |
|---|---|---|
| `neobrain/` | Платформа: web, worker, llm-gateway + `prisma/` | **активно** |
| `e2e/` | Playwright-тесты против живого прода | **активно** |
| `project/deploy/` | **Действующие** деплой-скрипты, `docker-stack.yml`, nginx, бэкапы | **активно** |
| `project/` (остальное) | Старый Python AI Helper, Next.js-панель, VS Code-расширение, архив | легаси |
| `docs/` | Документация (вход — `docs/README.md`) | — |
| `scripts/` | Служебные утилиты: сиды, аудит env/схемы, `ui-audit.js` | — |

Правила для агентов и людей: [AGENTS.md](AGENTS.md), [PROJECT_RULES.md](PROJECT_RULES.md).
⚠️ `PROJECT_RULES.md` написан в Compose-эпоху (до перехода на Swarm 2026-10-22):
раздел про инфраструктуру сверяй с [docs/STACK.md](docs/STACK.md).
