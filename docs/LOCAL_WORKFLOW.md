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
bash project/deploy/from-git.sh     # = делегирует в deploy.sh
```

`from-git.sh` — тонкая обёртка: вся логика теперь в `deploy.sh`
(`git pull` → сборка **трёх** образов → **миграции с дампом** → stack deploy →
smoke). Раньше у него была своя ветка кода, из-за чего gateway оставался
старым, а миграции не применялись — этот рассинхрон убран 2026-10-30.

Обычно руками на сервере ничего запускать не нужно: пуш в `main` делает это
через GitHub Actions.

## Проверка после деплоя

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://neobrain.site/
docker service ps neobrain_web --no-trunc | head -2
docker service ps neobrain_worker --no-trunc | head -2
```

Ожидаемо: `200` на `/`, задачи `Running`. `/neobrain` отдаёт **301** — это норма.

## Что реально работает локально

Проверено на этой машине 2026-10-30 (без Docker, без Postgres/Redis):

| Проверка | Работает? |
|---|---|
| `node --check` по любому JS | ✅ 243 файла проходят |
| `npm install` в `services/web` | ✅ ~650 пакетов, ~3 мин |
| `prisma generate` | ✅ **через зеркало** (см. ниже) |
| Загрузка приложения | ✅ `require("./src/app")` не падает |
| Юнит-тесты без БД | ✅ **8 файлов / 39 тестов** |
| `api.test.js` | ❌ нужна PostgreSQL |
| Playwright e2e | ❌ гоняются против живого прода |

Команды:

```bash
# 0. Один раз: сгенерировать Prisma Client (локально нужен обходной путь)
cd neobrain/services/web
PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma \
  npx prisma generate --schema=../../prisma/schema.prisma

# 1. Юнит-тесты без БД (8 файлов / 39 тестов)
NODE_ENV=test npx jest tests/agentBudget.test.js tests/agentModelRouter.test.js \
  tests/robokassa.test.js tests/agentTrace.test.js tests/agentVerification.test.js \
  tests/agentOrchestrator.test.js tests/learnChecks.test.js \
  tests/learnGamification.test.js --runInBand

# 2. Аудит конфигурации и схемы (из корня репозитория)
node scripts/env-audit.js
node scripts/sql-table-audit.js
```

### Про Prisma и почему зеркало

`binaries.prisma.sh` локально отдаёт `ECONNRESET`, поэтому `prisma generate`
без зеркала падает. Тот же приём уже используется в
`services/web/Dockerfile` (`PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma`).
Задайте переменную один раз — Prisma Client сгенерируется, и приложение
перестанет падать с «did not initialize yet».

Windows: npm 11 не запускает postinstall-скрипты (allow-scripts), поэтому
`prisma generate` после `npm install` нужно вызывать руками.

### Как получить БД без установки Docker

На сервере есть **тестовая** база в отдельном контейнере `test-pg`
(`127.0.0.1:5433`, БД `neobrain_test`) и `test-redis` (`127.0.0.1:6379`).
Прод-базу это не затрагивает:

```bash
# терминал 1 — держим туннель
ssh -N -L 5433:127.0.0.1:5433 root@77.91.94.29

# терминал 2 — полный набор тестов против тестовой БД
cd neobrain/services/web
TEST_DATABASE_URL='postgresql://neobrain:neobrain@127.0.0.1:5433/neobrain_test?schema=public' \
TEST_REDIS_URL='redis://127.0.0.1:6379/15' \
UPLOADS_ROOT=/tmp/u SITES_ROOT=/tmp/s npx jest --runInBand --forceExit
```

Альтернатива без сервера — Docker Desktop и
`docker compose -f neobrain/docker-compose.yml up postgres redis`.

## Важно

- `project/.env` и секреты в Git не коммитим. `.env.example` — наоборот,
  обязан быть в git (исправлено в `.gitignore` 2026-10-30).
- Файлы с кириллицей в имени подпадают под правило `.gitignore`
  `*[А-Яа-я]*` — например `AI-HELPER-заметка.txt` в корне существует только
  локально. Если файл нужен в репозитории — переименуйте латиницей.
- Старые временные скрипты (`verify_kb.py`, `diag_kb.sh`) лежат в
  archive-ветке; в `main` их нет.
