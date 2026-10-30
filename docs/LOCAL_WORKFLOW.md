# Локальная разработка

## Где репозиторий

`D:\Рабочая\ai-helper-work` (локальная копия прод-состояния `/opt/ai-helper`).

- ветка разработки: `main`
- remote: `https://github.com/attack444/AI-assistent.git`
- старый локальный срез от 20.08.2026 — ветка `archive/local-2026-08-20-wip`
  и bundle `D:\Рабочая\ai-helper-work-archive-2026-08-20.bundle`.

## Правило

Код меняется **только локально**. Сервер не редактируем вручную.

## Цикл

1. Правим код локально.
2. Проверяем (см. «Что реально работает локально» ниже).
3. Коммитим и пушим: `git push origin main`.
4. На сервере — деплой из Git:

```bash
cd /opt/ai-helper
bash project/deploy/from-git.sh     # git pull --ff-only + сборка web/worker + stack deploy
```

`from-git.sh` собирает **web и worker** и вызывает `redeploy-neobrain.sh`.
Gateway он не пересобирает — если меняли `services/llm-gateway`, собирайте
и обновляйте его отдельно (см. `docs/RUNBOOK.md`).

Полный путь со сборкой всех трёх образов и smoke-тестом —
`bash project/deploy/deploy.sh` (его же вызывает CD на push в `main`).

## Проверка после деплоя

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://neobrain.site/
docker service ps neobrain_web --no-trunc | head -2
docker service ps neobrain_worker --no-trunc | head -2
```

Ожидаемо: `200` на `/`, задачи `Running`. `/neobrain` отдаёт **301** — это норма.

## Что реально работает локально

Локальная копия **без Docker, PostgreSQL и Redis**. Из этого следует:

| Проверка | Работает? |
|---|---|
| `node --check` по любому JS | ✅ да, 243 файла проходят |
| Юнит-тесты без БД (7 файлов / 33 теста) | ✅ да |
| `api.test.js`, `learnGamification.test.js` | ❌ нужны Postgres + сгенерированный Prisma Client |
| Playwright e2e | ❌ гоняются против живого прода |
| `npx prisma generate` | ❌ упирается в `binaries.prisma.sh` (`ECONNRESET`) |
| `npm install` в `services/web` | ✅ да (650 пакетов, ~3 мин) |

Команды:

```bash
# юнит-тесты без БД
cd neobrain/services/web
NODE_ENV=test npx jest tests/agentBudget.test.js tests/agentModelRouter.test.js \
  tests/robokassa.test.js tests/agentTrace.test.js tests/agentVerification.test.js \
  tests/agentOrchestrator.test.js tests/learnChecks.test.js --runInBand

# аудит конфигурации и схемы (из корня репозитория)
node scripts/env-audit.js
node scripts/sql-table-audit.js
```

### Про Prisma на локальной машине

`npm install` под Windows не запускает postinstall-скрипты (npm 11,
allow-scripts), поэтому `@prisma/client` остаётся неинициализированным.
Плюс `prisma generate` пытается скачать движки с `binaries.prisma.sh`, а он
недоступен. Итог: **любой** код, который делает `require("@prisma/client")`,
локально падает с «did not initialize yet».

В Docker этой проблемы нет: `services/web/Dockerfile` задаёт
`PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma` и повторяет
`prisma generate` до 5 раз.

Если нужен локальный сервер целиком — поднимайте через Docker
(`neobrain/docker-compose.yml`), а не «голым» `node src/index.js`.

## Важно

- `project/.env` и секреты в Git не коммитим. `.env.example` — наоборот,
  обязан быть в git (исправлено в `.gitignore` 2026-10-30).
- Файлы с кириллицей в имени подпадают под правило `.gitignore`
  `*[А-Яа-я]*` — например `AI-HELPER-заметка.txt` в корне существует только
  локально. Если файл нужен в репозитории — переименуйте латиницей.
- Старые временные скрипты (`verify_kb.py`, `diag_kb.sh`) лежат в
  archive-ветке; в `main` их нет.
