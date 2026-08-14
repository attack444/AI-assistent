# План: автономный ИИ-инженер в песочнице (генерация мини-игр и веб-страниц)

Документ описывает, **что и где создать в нашем проекте `neobrain/`**, чтобы встроить в бэкенд логику автономного ИИ-инженера (как OpenHands/Devin): пользователь пишет задачу → агент в изолированной песочнице генерирует мини-игру или веб-страницу, сам себя проверяет и публикует результат.

Модель: **DeepSeek** (уже подключена) через наш `llm-gateway`. Стек: Node.js (Express) + BullMQ (worker) + PostgreSQL + Redis + Docker.

---

## 1. Три паттерна и как они ложатся на наш стек

| Паттерн (источник) | Суть | Куда кладём у нас |
|---|---|---|
| **Runtime/Sandbox + Action Execution Server** (OpenHands) | Агент шлёт *actions*, изолированный воркспейс исполняет и возвращает *observations*. Внутри Docker-контейнера крутится HTTP-сервер `POST /execute_action`. | Новый сервис **`sandbox-runtime`** (эфемерный контейнер на задачу) + оркестратор в **worker**. |
| **Append-only EventLog** (OpenHands) | Все взаимодействия — неизменяемые события; единый источник правды, реплей, стрим в UI. | Таблица **`agent_events`** + SSE-эндпоинт. |
| **RepoMap: tree-sitter + PageRank + бюджет токенов** (Aider) | Компактная карта проекта: символы + ранжирование по важности, «влезающее» в бюджет. | Модуль **`agent-core/repomap`** (экономит токены DeepSeek на мультифайловых проектах). |
| **Граф самопроверки** (LangGraph) | Цикл plan → generate → run → verify → reflect → retry с условными переходами и чекпоинтами. | Оркестратор **`agent-core/graph`** (лёгкая машина состояний). |

**Ключевая идея разделения ответственности:** LLM-вызовы (DeepSeek) делает **worker на хосте** (там ключи и деньги), а **сгенерированный код исполняется только в песочнице без сети**. Песочница ничего не знает про ключи и не ходит в интернет.

---

## 2. Что уже есть и переиспользуем (не пишем с нуля)

- **`services/llm-gateway`** — роутинг моделей, подсчёт токенов, цена в ₽, fallback, провайдер `deepseek`. Агент ходит к моделям только сюда.
- **`services/worker`** (BullMQ) — фон для тяжёлых задач. Добавим очередь `agent-build`.
- **`services/web/src/queue.js`**, **`utils/diff.js`**, **`middleware/{quota,cache}.js`** — очереди, diff-режим, квоты/баланс, кэш ответов.
- **`services/web/src/controllers/agentController.js`** — уже есть «агент по diff» + кэш; расширяем до автономного билда.
- **Legacy `project/agent.py` + `project/tools.py`** — готовый ReAct-цикл (`AgentEvent`: text/tool_call/tool_result/error/done, `MAX_STEPS=12`) и набор инструментов (`read_file/write_file/list_dir/search_code/run_command/git_run/str_replace/apply_edits`). Это прямой прототип нашего tool-слоя и event-модели — **переносим логику/промпты в Node**.

---

## 3. Архитектура

```mermaid
flowchart TB
  U[Пользователь: «сделай мини-игру про змейку»] -->|POST /api/build| WEB[web API]
  WEB -->|enqueue| Q[(Redis: очередь agent-build)]
  WEB -->|SSE /events| U

  Q --> ORCH[worker: agent-core оркестратор<br/>граф: plan→generate→act→verify→reflect]
  ORCH -->|LLM DeepSeek| GW[llm-gateway]
  ORCH -->|repomap контекст| RM[repomap: tree-sitter + PageRank]
  ORCH -->|actions: write/run/build/preview| RT[sandbox-runtime<br/>Docker без сети + Action Exec Server]
  RT -->|observations| ORCH
  ORCH -->|append events| EV[(Postgres: agent_events)]
  EV -->|stream| WEB

  ORCH -->|артефакты| ART[(Postgres: artifacts + файлы)]
  ART -->|publish| PUB[games-каталог / pages_static / статик-хостинг]
  RT -->|preview| PROXY[sandbox preview proxy<br/>sandboxed iframe + CSP] --> U
```

Поток одной генерации:
1. `POST /api/build {prompt, kind: game|page}` → создаём `Generation`, кладём задачу в очередь, отдаём `generationId`.
2. UI подписывается на `GET /api/build/:id/events` (SSE) — видит мысли/действия агента в реальном времени.
3. Worker поднимает **эфемерную песочницу**, запускает **граф**: планирует → генерирует файлы → исполняет (`npm i`/build) в песочнице → **проверяет** (lint + headless-рендер, ловим ошибки консоли) → при провале **рефлексирует и повторяет** (лимит шагов).
4. Каждый шаг — событие в `agent_events` (реплей/аудит/стрим).
5. Успех → артефакты сохраняются, доступен **preview**; по кнопке — **publish** в каталог игр 5mb2 или в `pages_static`.

---

## 4. Новый сервис `sandbox-runtime` (паттерн OpenHands)

Изолированное исполнение недоверенного кода. **Одна задача = один эфемерный контейнер.**

```
services/sandbox-runtime/
├─ Dockerfile               # базовый образ песочницы: node + npm + статик-сервер + headless chromium (для verify)
├─ package.json
└─ src/
   ├─ server.js             # Action Execution Server (Express) ВНУТРИ контейнера
   ├─ actions/
   │  ├─ fsWrite.js         # запись файла в /workspace (только внутри воркспейса)
   │  ├─ fsRead.js  fsList.js
   │  ├─ shellRun.js        # выполнение команды (белый список: npm, node, npx build) с таймаутом
   │  ├─ buildRun.js        # сборка проекта (vite/статик) → /workspace/dist
   │  └─ previewStart.js    # поднять статик-сервер превью на внутреннем порту
   ├─ verify/
   │  ├─ headless.js        # рендер в headless chromium: скриншот + сбор console errors
   │  └─ lint.js            # быстрый линт (eslint/htmlhint)
   └─ safety.js             # проверка путей (нельзя выйти из /workspace), лимиты
```

Контракт (как в OpenHands): бэкенд шлёт **action**, получает **observation**:
```
POST /execute_action  { "type": "fs.write", "path": "index.html", "content": "..." }
→ { "observation": "ok", "path": "index.html" }

POST /execute_action  { "type": "shell.run", "cmd": "npm run build" }
→ { "exitCode": 0, "stdout": "...", "stderr": "", "ms": 4200 }

POST /execute_action  { "type": "verify.headless", "url": "http://localhost:5173" }
→ { "ok": true, "consoleErrors": [], "screenshot": "data:image/png;base64,..." }
```

**Изоляция контейнера (обязательно):** `--network none` (нет интернета), non-root user, `--read-only` rootfs + writable `/workspace` (tmpfs), `--cpus`, `--memory`, `--pids-limit`, drop capabilities, seccomp, жёсткий таймаут и авто-удаление. LLM-ключи в контейнер **не попадают**.

---

## 5. `agent-core`: оркестратор с самопроверкой (паттерн LangGraph)

Лёгкая машина состояний (без тяжёлых фреймворков; при желании — `@langchain/langgraph` для JS).

```
services/worker/src/agent-core/
├─ graph.js                 # раннер графа: узлы + условные переходы + лимит шагов
├─ state.js                 # состояние: prompt, files[], events[], lastError, step, budget
├─ nodes/
│  ├─ plan.js               # LLM: разбить задачу на файлы/шаги
│  ├─ generate.js           # LLM: сгенерировать/поправить файлы (через diff когда можно)
│  ├─ act.js                # применить actions в sandbox-runtime (write/build/preview)
│  ├─ verify.js             # запустить verify (lint + headless) → ok/errors
│  └─ reflect.js            # LLM: по ошибкам решить, что править; иначе finish
├─ tools/                   # обёртки над actions песочницы (порт из project/tools.py)
├─ prompts/                 # системные промпты (плагин-скиллы как markdown, стиль OpenHands)
└─ runner.js                # входная точка воркера очереди agent-build
```

Граф (условные переходы):
```
plan → generate → act → verify → (ok? → finish : reflect → generate)   # с лимитом step ≤ MAX_STEPS
```
Состояние графа чекпоинтим в Redis/Postgres → **pause/resume и восстановление** после сбоя. Каждый узел пишет событие в `agent_events` (стрим в UI).

---

## 6. `repomap`: контекст без раздувания токенов (паттерн Aider)

Для мультифайловых проектов не суём весь код в DeepSeek — строим карту.

```
services/worker/src/agent-core/repomap/
├─ index.js                 # collectRepoMap(files, budgetTokens): вернуть компактную карту
├─ parse.js                 # tree-sitter: извлечь символы (defs/refs) для js/ts/html/css
├─ graph.js                 # граф: файлы=узлы, ссылки=рёбра (вес выше для конкретных длинных имён)
├─ pagerank.js              # personalized PageRank (ngraph.pagerank / graphology)
└─ budget.js                # бинарный поиск: набрать топ-символы под бюджет (~1k токенов)
```
Зависимости: `web-tree-sitter` (WASM-парсеры) + `graphology`/`ngraph.pagerank`. Это прямая экономия денег на DeepSeek на итерациях правок.

---

## 7. Модель данных (Prisma)

Добавить в `prisma/schema.prisma` (переиспользуем `users` для квот/баланса, `token_logs` для расходов):

```prisma
enum GenKind   { game page component }
enum GenStatus { queued running verifying done failed canceled }

model Generation {           // одна задача генерации
  id        String    @id @default(uuid())
  userId    String
  kind      GenKind   @default(page)
  prompt    String
  status    GenStatus @default(queued)
  sandboxId String?
  previewUrl String?
  costRub   Decimal   @default(0) @db.Decimal(12,4)
  createdAt DateTime  @default(now())
  events    AgentEvent[]
  artifacts Artifact[]
  @@index([userId]) @@index([status])
}

model AgentEvent {           // append-only лог (единый источник правды)
  id           String   @id @default(uuid())
  generationId String
  seq          Int                       // порядковый номер (реплей)
  type         String                    // message | action | observation | error | done
  role         String?                   // user | agent | environment
  payload      Json                      // текст/action/observation
  promptTokens Int      @default(0)
  outputTokens Int      @default(0)
  createdAt    DateTime @default(now())
  generation   Generation @relation(fields:[generationId], references:[id], onDelete: Cascade)
  @@unique([generationId, seq]) @@index([generationId])
}

model Artifact {            // файлы результата
  id           String @id @default(uuid())
  generationId String
  path         String                    // "index.html", "game.js"
  bytes        Int
  storageKey   String                    // путь в хранилище/БД/объектном сторе
  generation   Generation @relation(fields:[generationId], references:[id], onDelete: Cascade)
  @@index([generationId])
}

model Sandbox {             // жизненный цикл контейнера
  id           String   @id @default(uuid())
  generationId String   @unique
  containerId  String?
  status       String                    // creating | ready | stopped
  expiresAt    DateTime
  createdAt    DateTime @default(now())
}
```

---

## 8. Бэкенд-эндпоинты (создать в `services/web`)

Файл `services/web/src/routes/build.js` (+ `controllers/buildController.js`), смонтировать в `app.js`:

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/build` | старт генерации `{prompt, kind}` → `generationId` (ставит задачу в очередь `agent-build`) |
| GET | `/api/build/:id` | статус + метаданные + список артефактов |
| GET | `/api/build/:id/events` | **SSE**-стрим `agent_events` (мысли/действия агента вживую) |
| POST | `/api/build/:id/message` | вмешательство/уточнение от пользователя (human-in-the-loop) |
| POST | `/api/build/:id/cancel` | отмена (стоп графа + удаление песочницы) |
| GET | `/api/build/:id/files` | дерево файлов результата |
| GET | `/api/build/:id/files/*` | содержимое файла артефакта |
| GET | `/api/build/:id/preview` | превью (proxy на песочницу / отдача статики) в **sandboxed iframe** |
| POST | `/api/build/:id/publish` | опубликовать: игра → каталог 5mb2 (`Game`+`game-release`), страница → `pages_static`/статик-хостинг |
| GET | `/api/build/quote` | предварительная цена задачи (переиспользуем `llm-gateway /quote`) |

Все изменяющие — под текущими `csrfCheck`, `requireAuth`, `requireBalance`, `enforceQuota`, `rateLimit`.

---

## 9. Файлы и папки — итоговое дерево (что создать)

```
neobrain/
├─ prisma/schema.prisma                      # + Generation, AgentEvent, Artifact, Sandbox (миграция)
├─ services/
│  ├─ web/src/
│  │  ├─ routes/build.js                      # ← новые роуты
│  │  ├─ controllers/buildController.js       # ← старт/статус/SSE/preview/publish
│  │  ├─ sse.js                               # ← хелпер Server-Sent Events
│  │  └─ views/neobrain/builder.ejs + public/neobrain/js/builder.js   # ← UI: чат + live-preview
│  ├─ worker/src/
│  │  ├─ agent-core/ (graph.js, state.js, nodes/*, tools/*, prompts/*, repomap/*)  # ← мозг агента
│  │  └─ runners/agentBuild.js                # ← BullMQ Worker очереди agent-build
│  └─ sandbox-runtime/ (Dockerfile, src/server.js, actions/*, verify/*, safety.js)  # ← песочница
├─ docker-compose.yml                          # + сервис sbx-builder (Docker-in-Docker/сокет) + права
└─ docs/AI_ENGINEER_PLAN.md                    # этот документ
```

---

## 10. Безопасность и лимиты (критично)

- **Изоляция кода**: `--network none`, non-root, read-only rootfs + tmpfs `/workspace`, `--cpus/--memory/--pids-limit`, seccomp, drop caps, hard-timeout, авто-удаление. На проде — **gVisor** или отдельная микро-ВМ.
- **Секреты**: DeepSeek-ключ только на хосте (worker), в песочницу не передаётся.
- **Превью**: только через `sandboxed` iframe + строгий CSP, отдельный поддомен/порт, без cookie основного домена.
- **Экономика/абуз**: переиспользуем `requireBalance`/`enforceQuota`/`rateLimit`; лимит `MAX_STEPS`, лимит размера проекта, таймаут генерации.
- **Docker-in-Docker на VPS**: нужен доступ к docker-сокету у worker (или rootless/sysbox). Это единственное инфраструктурное решение, которое нужно подтвердить.

---

## 11. Пошаговый план внедрения (фазы)

- **Фаза 0 — MVP «prompt → одна страница» (без песочницы).** Очередь `agent-build`, модели `Generation`/`AgentEvent`, SSE, генерация ОДНОГО `index.html` через `llm-gateway` (DeepSeek), превью в sandboxed iframe. Быстро доказывает петлю и стрим событий. Переиспользует существующий `agentController`.
- **Фаза 1 — sandbox-runtime.** Docker-образ песочницы + Action Execution Server; worker шлёт actions (write/build/preview); мультифайловые проекты; статик-сборка.
- **Фаза 2 — самопроверка (LangGraph).** Узлы verify (lint + headless-рендер, ловим console errors) → reflect → retry с лимитом шагов и чекпоинтами.
- **Фаза 3 — repomap (Aider).** tree-sitter + PageRank для компактного контекста на итерациях (экономия токенов DeepSeek).
- **Фаза 4 — publish + human-in-the-loop.** Публикация игры в каталог 5mb2 / страницы в `pages_static`; уточняющие сообщения пользователя; шаблоны.
- **Фаза 5 — hardening/scale.** Warm-pool песочниц, gVisor, наблюдаемость (метрики очередей/токенов), автоскейл worker.

---

## 12. Экономика (переиспользуем)

Рутина (генерация статики) → дешёвый DeepSeek; **repomap + кэш ответов** режут токены на итерациях; каждый шаг пишем в `token_logs`; цену показываем заранее через `llm-gateway /quote`. Дашборд расходов уже есть.

---

## 13. Что нужно от тебя

1. Подтвердить инфраструктуру песочницы на VPS: доступ worker к docker-сокету (или ставим rootless/sysbox/gVisor).
2. DeepSeek-ключ — уже подключён (ок).
3. Приоритет: рекомендую начать с **Фазы 0** (MVP за минимальные изменения, сразу видимый результат), затем Фаза 1–2.
