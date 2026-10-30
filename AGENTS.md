# AGENTS.md — инструкции для агента в этом репозитории

Этот файл — обязательные правила работы над проектом. Следуй им для КАЖДОЙ
задачи, независимо от того, кто её ставит и как коротко она описана.

## ⛔ НИКОГДА не смотри на изображения «глазами»

Прямой визуальный просмотр картинок для анализа/оценки ЗАПРЕЩЁН. Никогда
не открывай и не «смотри» изображения (обложки, скриншоты, превью, PDF,
картинки в ответах пользователя и т.п.) — это даёт субъективную и
ненадёжную оценку. Анализируй изображения ТОЛЬКО программно через
ImageMagick/ffmpeg/скрипты по объективным метрикам:

- геометрия/размер: `identify -format "%wx%h %[colorspace]" file`;
- яркость/контраст/размах: `convert file -colorspace Gray -format
  "mean=%[fx:mean] std=%[fx:standard_deviation] min=%[fx:minima]
  max=%[fx:maxima] colors=%k" info:`;
- цветовая палитра: `convert file -colors Gray -format %c histogram:info:-`;
- сравнение/похожесть: `compare -metric RMSE a b null:`;
- повреждения/метаданные: `identify -verbose`, EXIF (Orientation), `file`.

Пользователь явно запретил просмотр изображений «глазами» (правило введено
из-за задачи про обложку 5mb2). Нарушение правила недопустимо.

## Что это за проект

Монорепо из двух частей:

- **`neobrain/`** — основная production-платформа (Node.js/Express + EJS +
  PostgreSQL/Prisma + Redis + BullMQ). Два публичных сайта на одном бэкенде и
  одной БД: `neobrain.site` (SaaS: ИИ-агент, деплой, SEO-аудит) и `5mb2.ru`
  (игровая студия: каталог, блог, CMS).
  **SSO между доменами НЕТ:** клиенты NeoBrain — модель `User`, игроки 5mb2 —
  `GameUser`/`GameSession` с host-only кукой (`middleware/authGame.js`).
  `.site` и `.ru` — разные registrable-домены, одна кука их не покрывает.
  - `services/web` — веб-сервер (страницы + REST API).
  - `services/worker` — BullMQ-обработчики (деплой проектов, публикация релизов игр).
  - `services/llm-gateway` — прокси к LLM-провайдеру для ИИ-агента.
  - `services/web/tests/api.test.js` — интеграционные тесты (Jest + Supertest).
  - `e2e/` (корень репозитория) — Playwright-тесты на **живом** проде
    (`https://neobrain.site` по умолчанию), не на моках. См. `e2e/README.md`.
- **`project/`** — старая инфраструктура (Python AI Helper, деплой-скрипты,
  архив бывшего WordPress-сайта, который уже заменён
  `neobrain/`), **плюс действующие деплой-скрипты** `project/deploy/`.
  Не удаляй молча — если что-то похоже на мёртвый код, спроси
  или явно опиши в ответе, что нашёл и что предлагаешь.

## Прод-топология: Docker Swarm, НЕ Compose

Production — **Docker Swarm**, стек `neobrain`
(`project/deploy/deploy.sh` → `docker stack deploy -c docker-stack.yml neobrain`):

| Сервис Swarm | Имя контейнера | Образ |
|---|---|---|
| `neobrain_web` | `neobrain_web.1.<hash>` | `deploy-neobrain-web:latest` |
| `neobrain_worker` | `neobrain_worker.1.<hash>` | `deploy-neobrain-worker:latest` |
| `neobrain_gateway` | `neobrain_gateway.1.<hash>` | `deploy-neobrain-gateway:latest` |

PostgreSQL (`ai-helper-db`), Redis (`ai-helper-redis`) и pgbouncer остаются в
Compose и подключены к overlay-сети. Файлы `docker-compose.prod.yml` /
`docker-compose.neobrain.yml` описывают **эту** инфраструктуру и локальный
запуск — для web/worker/gateway в проде они **не используются**.

Следствия, на которых легко обжечься:

- контейнера с именем `neobrain-web` в проде **нет** → `docker logs neobrain-web`
  не работает. Нужно `docker service logs neobrain_web` или
  `docker logs $(docker ps -q -f name=neobrain_web)`;
- `docker compose up -d <service>` **не обновляет** Swarm-сервис → нужен
  `docker service update --force <service>` (это уже делает `deploy.sh`);
- Swarm не пересоздаёт задачи, если тег образа не изменился (`:latest`) —
  force-update обязателен, иначе «задеплоили, а ничего не изменилось».

Стек, версии, порты и переменные — [docs/STACK.md](docs/STACK.md).

## ⚠️ Секреты: ДВА разных места, не путать

- **Cursor Secrets** (Cloud Agents → Secrets) — попадают ТОЛЬКО в переменные
  окружения ЭТОЙ cloud-агент сессии (`env | grep ...` в песочнице). Они
  **не долетают** до продакшн-контейнеров на VPS автоматически.
- **`.env` на сервере** (`/opt/ai-helper/project/.env`, а
  `project/deploy/.env` — симлинк на него) — вот что реально читают
  контейнеры/сервисы `neobrain_web`/`neobrain_worker` в проде.

Если пользователь говорит "я добавил ключ X" — сначала проверь ОБА места
(`env | grep X` здесь и `ssh ... grep X /opt/ai-helper/project/.env`
на сервере) прежде чем полагаться на то, что ключ реально работает. Если
ключ есть только в Cursor Secrets — сообщи об этом прямо и добавь его в
серверный `.env` сам (значение бери из локального `env`), затем примени
изменение к нужному сервису. **Важно:** `docker compose up -d` в проде
ничего не обновит (прод — Swarm). Применение env/секретов:
`docker service update --force neobrain_web` (или `deploy.sh` целиком).
Если переменная читается не из файла-секрета, а из `process.env`, её
обязательно надо добавить в `environment:` сервиса в
`project/deploy/docker-stack.yml` — иначе в контейнере она будет пустой.

## Обязательный процесс для КАЖДОЙ новой фичи

Запрещено писать изолированные UI-элементы без бэкенда, `onClick={() =>
console.log(...)}`-заглушки или код "на глаз". Двигайся по шагам ниже —
не переходи к следующему, пока не убедился в работоспособности предыдущего
(реальным запросом/тестом, а не предположением).

### Шаг 1. Внешняя конфигурация

Если фиче нужны сторонние токены/ключи/OAuth-приложения/платёжные реквизиты
или новые переменные `.env` — СНАЧАЛА напиши пользователю чёткую пошаговую
инструкцию (где зарегистрироваться, что скопировать, куда вставить — в
Cursor Secrets и/или в серверный `.env`, см. раздел про секреты выше) и
только затем продолжай ту часть работы, которая не зависит от этих ключей
(схему БД, эндпоинты с валидацией, UI с заглушкой на месте вызова внешнего
API). Если фича не может работать НИКАК без ключа — сделай это явным в UI
(предупреждение, а не тихий провал), как в `/neobrain/oferta` при пустых
`LEGAL_*`, или как email/VK/Telegram в `mailer.js`/`vk.js`/`telegram.js`,
где отсутствие ключа явно логируется и не выдаёт fake "успех".

### Шаг 2. Схема БД (PostgreSQL/Prisma)

Проверь `neobrain/prisma/schema.prisma`. Если нужны новые таблицы/колонки —
отредактируй schema.prisma И создай миграцию вручную в
`neobrain/prisma/migrations/<timestamp>_<name>/migration.sql` (см. существующие
как образец: используй `ADD COLUMN IF NOT EXISTS`/`CREATE TABLE IF NOT
EXISTS`, чтобы миграция была идемпотентна). Локально проверь миграцию с
нуля на чистой БД (см. "Тестирование" ниже) — `db push` для локальной
разработки ОК.

⚠️ **Миграции в проде применяются автоматически, но только через `deploy.sh`**
(шаг 3 из 5: проверка статуса → дамп → `migrate deploy`, до пересоздания
контейнеров). Подробности — в разделе «Деплой на прод» ниже. Если применяете
вручную, помните: у сервиса `web` в `docker-stack.yml` нет `command:` —
при старте контейнера миграции не запускаются.

### Шаг 3. Бэкенд (Express)

Реальные эндпоинты с zod-валидацией (`middleware/validate.js`), try/catch
через `asyncHandler` (`utils/asyncHandler.js` — ОБЯЗАТЕЛЕН для всех async
роутов, иначе необработанный reject завалит весь процесс для всех
пользователей, не только текущий запрос). Добавляя роуты с параметрами
(`/:id`) — проверь порядок регистрации: более специфичные литеральные пути
(`/announcement`, `/:id/publish`) должны стоять ДО общего `/:id` (Express
матчит по порядку регистрации; это уже ловило реальный баг — см. историю
коммитов `fix(admin): route order bug`).

После изменений перезапусти сервер (см. "Тестирование" ниже) и убедись, что
он поднялся без синтаксических ошибок (`node --check <file>` — быстрая
проверка перед перезапуском) и что новый роут отвечает не 404/500 на
базовый запрос (`curl`).

### Шаг 4. Фронтенд (EJS + vanilla JS, НЕ React)

Несмотря на формулировку задач через "React/Tailwind" — фактический стек
сайтов `neobrain.site`/`5mb2.ru` — server-rendered EJS
(`services/web/src/views/`) + обычный JS без сборки
(`services/web/src/public/*/js/`). React в этом репозитории **нет**:
упоминавшийся раньше прототип `neobrain/web-ui/` в git не входит (каталог
в `.gitignore` и локально отсутствует) — не ищи его и не считай частью
продакшн-роутинга. React есть только в легаси-панели `project/web/`,
которая в прод-стек не входит.

Правила интерфейса:
- Никаких заглушек — только реальные `fetch()` к эндпоинтам с Шага 3.
- CSRF: все изменяющие запросы (`POST/PUT/DELETE`) требуют заголовок
  `X-CSRF-Token` со значением из куки `csrf` (см. `nbFetch()` в
  `public/neobrain/js/common.js` — уже это делает, используй его).
- Кнопки отправки форм — `disabled` + текст-индикатор на время запроса,
  сообщение об ошибке — видимым текстом на странице (`.msg`/toast), не
  только в `console.error`.
- Адаптивность под мобильные — проверяй вручную (`computerUse` с эмуляцией
  узкого экрана) для нового UI, а не только "на глаз".

### Шаг 5. Сквозная самодиагностика

Не считай задачу готовой без ФАКТИЧЕСКОЙ проверки:

1. Синтаксис: `node --check <изменённый файл>` на каждый тронутый JS-файл
   (быстро, без зависимостей; проходит даже там, где нет БД).
2. Юнит/интеграционные тесты: из `neobrain/services/web` —
   ```bash
   UPLOADS_ROOT=/tmp/test-uploads SITES_ROOT=/tmp/test-sites \
   TEST_DATABASE_URL='postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public' \
   TEST_REDIS_URL='redis://127.0.0.1:6379/15' \
   npx jest --runInBand --forceExit
   ```
   Это **единый** рецепт для CI: в `ci.yml` Postgres поднимается сервис-контейнером
   на 5432. **На сервере** тестовая БД — отдельный контейнер `test-pg`,
   опубликованный на `127.0.0.1:5433`, и тестовый Redis `test-redis` на
   `127.0.0.1:6379`. Поэтому в проде/на сервере используйте:
   ```bash
   TEST_DATABASE_URL='postgresql://neobrain:neobrain@127.0.0.1:5433/neobrain_test?schema=public'
   ```
   Порт зависит от окружения: **5432 — CI, 5433 — сервер**. Оба варианта
   рабочие, не путайте.

   Если БД/Redis недоступны (например, локальная копия без Docker),
   прогоняй только юнит-тесты, которым БД не нужна:
   ```bash
   NODE_ENV=test npx jest tests/agentBudget.test.js tests/agentModelRouter.test.js \
     tests/robokassa.test.js tests/agentTrace.test.js tests/agentVerification.test.js \
     tests/agentOrchestrator.test.js tests/learnChecks.test.js --runInBand
   ```
   Это 7 файлов / 33 теста. `learnGamification.test.js` и `api.test.js`
   требуют сгенерированный Prisma Client и БД.
   Если тестовой БД нет — создай (`createdb`/`psql ... CREATE DATABASE`) и
   примени миграции (`DATABASE_URL=... npx prisma migrate deploy`) ДО
   первого запуска тестов; при путанице версий схемы — надёжнее дропнуть
   тестовую БД и накатить миграции с нуля, чем гадать.
   Добавляй тесты на новую логику в `tests/api.test.js` — не оставляй
   новые эндпоинты без покрытия, если они меняют деньги/пароли/доступ.
3. Ручная проверка через реальный `curl`/браузер (`computerUse` для UI) —
   с реальными данными, не только "код выглядит правильно".
4. Если ошибка (500/404/SyntaxError/CORS) — читай реальный лог
   (`docker logs <container>` в проде, вывод сервера в dev-сессии), находи
   причину, точечно правь, повторяй проверку. Не сдавай задачу с
   "наверное, заработает".
5. Если фича — сквозной пользовательский путь (регистрация → оплата,
   логин → чат и т.п.) — рассмотри добавление Playwright-теста в `e2e/`
   против настоящего окружения, по образцу `register-chat.spec.ts`.

## Деплой на прод

**CD реализован:** `.github/workflows/deploy.yml` на push в `main` (и вручную
через `workflow_dispatch`) заходит по SSH и запускает на сервере
`/opt/ai-helper/project/deploy/deploy.sh`. Нужны GitHub-секреты `SSH_HOST`,
`SSH_USER`, `SSH_KEY`, `SSH_PORT` (порт **2222**, не 22).

Ручной деплой с локальной машины:

```bash
# SSH-порт 2222 (в workflows он же); ключ — в ~/.ssh или Cursor Secrets
ssh -p 2222 root@77.91.94.29 "bash /opt/ai-helper/project/deploy/deploy.sh"
```

Что реально делает `deploy.sh` (5 шагов): загружает `.env` построчно
(fail-closed на `POSTGRES_*`/`REDIS_PASSWORD`) → `[1/5] git pull origin main`
→ `[2/5]` собирает **три** образа (`web`, `worker`, `gateway`) →
`[2.5/5]` создаёт overlay-сеть и раскладывает nginx-snippets →
`[3/5]` **миграции БД** (статус → дамп → `migrate deploy`) →
`[4/5]` `docker stack deploy -c docker-stack.yml neobrain` +
`docker service update --force` для web/gateway/worker →
`[5/5]` ждёт `1/1` и гоняет smoke (`/health`, `/`, `/neobrain`,
`/neobrain/ai-agent` — 200 или 301).

`redeploy-neobrain.sh` — **сокращённый** путь: только `stack deploy` +
force-update `web` и `worker`. Он **не** собирает образы, не делает
`git pull` и **не** обновляет gateway. Годится, когда образ уже собран, и
только для web/worker. Для полного деплоя — `deploy.sh`.

Секреты — только в `/opt/ai-helper/project/.env` (perms 600).
`project/deploy/.env` — симлинк на него (см. `setup.sh`), НЕ редактируй
как отдельный файл и не создавай реальный файл на этом пути.

### Миграции

`deploy.sh` применяет их **автоматически**, шагом 3 из 5 — до пересоздания
контейнеров:

1. `prisma migrate status` внутри образа → если неприменённых нет, шаг
   пропускается («неприменённых миграций нет»);
2. если есть — сначала `pg_dump` в `/var/backups/neobrain/pre-migrate-<ts>.sql.gz`;
3. затем `prisma migrate deploy`.

Если миграция падает, деплой останавливается, а **работающий стек остаётся
нетронутым** (контейнеры живут на старом коде и старой схеме). В логе будет
путь к дампу и команда восстановления.

⚠️ Это работает только через `deploy.sh` (его вызывает CD). Сокращённые пути —
`redeploy-neobrain.sh` и `from-git.sh` — миграции не применяют: `from-git.sh`
теперь просто делегирует в `deploy.sh`, а `redeploy-neobrain.sh` предназначен
для случая «образ уже собран, схема не менялась».

Ручной запуск (если нужно отдельно от деплоя) — в
[docs/RUNBOOK.md](docs/RUNBOOK.md), раздел «Миграции БД».

### Откат и инциденты

[docs/RUNBOOK.md](docs/RUNBOOK.md): откат спеки (`docker service rollback`),
откат кода, типовые 500/NOAUTH/ENOTFOUND, ротация Redis и секретов.

## Ветки и коммиты

Модель релиза (согласована 2026-10-30):

- **`dev`** — рабочая ветка. Пушить туда можно свободно: деплоя нет, но
  прогоняется CI. Здесь идёт вся разработка.
- **`main`** — **прод**. Пуш в `main` = релиз: GitHub Actions сначала гоняет
  тесты (job `test`), и только при зелёном результате запускается `deploy`
  (`needs: test`). Сломанный коммит физически не доедет до сервера.
- **Релиз = merge `dev` → `main`.** Это и есть «я решил, что пора».

```bash
# обычная работа
git checkout dev
git commit -am "..." && git push origin dev

# выпуск
git checkout main && git pull
git merge --no-ff dev
git push origin main      # ← здесь стартуют тесты, потом деплой
```

Коммить логическими шагами. В `main` не работаем напрямую — только слиянием
из `dev` (иначе теряется смысл гейта и истории). Отдельные feature-ветки
можно, но вливать их следует в `dev`.
