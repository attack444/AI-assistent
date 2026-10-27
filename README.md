# NeoBrain — инструмент для работы над сайтами клиентов

ИИ-агент в IDE, SEO-аудит и хостинг в одном месте: клиент описывает задачу
по-русски, агент правит код, собирает сайт и публикует его.

| | |
|---|---|
| Прод | https://neobrain.site · https://5mb2.ru (игровая студия на том же бэкенде) |
| Стек | Node.js/Express + EJS · PostgreSQL/Prisma · Redis/BullMQ · Docker Swarm |
| Репозиторий | монорепо, прод-чек `main` = `/opt/ai-helper` на VPS |

## С чего начать

- **Карта проекта и документации** — [docs/README.md](docs/README.md)
- **Деплой, откат, инциденты** — [docs/RUNBOOK.md](docs/RUNBOOK.md)
- **Продукт и принципы** — [docs/PRODUCT.md](docs/PRODUCT.md)
- **Правила вёрстки** — [docs/UI.md](docs/UI.md)
- **Журнал работ** — [docs/WORKLOG.md](docs/WORKLOG.md)

## Быстрый старт (сервер)

```bash
cd /opt/ai-helper/project/deploy
docker stack services neobrain          # что запущено
curl -s -o /dev/null -w "%{http_code}\n" https://neobrain.site/
```

Деплой после правок кода:

```bash
cd /opt/ai-helper/neobrain
docker build -t deploy-neobrain-web:latest -f services/web/Dockerfile .
bash /opt/ai-helper/project/deploy/redeploy-neobrain.sh
```

## Структура

| Папка | Что это | Статус |
|---|---|---|
| `neobrain/` | Платформа: web, worker, llm-gateway | **активно** |
| `e2e/` | Playwright-тесты против живого прода | **активно** |
| `project/` | Старый AI Helper (Python + Next.js), деплой-скрипты | легаси/инфра |
| `docs/` | Документация | — |

Правила для агентов и людей: [AGENTS.md](AGENTS.md), [PROJECT_RULES.md](PROJECT_RULES.md).
