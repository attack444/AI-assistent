# 🔒 NeoBrain — Аудит безопасности и качества

**Дата:** 2026-10-26 · **Раунд:** 2 (глубокий аудит)

> **Обновление 2026-10-27.** С17 (learnChecks) закрыт по-настоящему: код ученика
> исполняется в worker-контейнере через `docker run --network none`, web только
> ставит задачу в очередь `learn-check` (у web нет docker.sock — раньше проверки
> падали, а «изоляция» была фиктивной). `REDIS_PASSWORD` ротирован, процедура —
> в `docs/RUNBOOK.md`.

## 📊 Сводка

| Уровень | Кол-во |
|---------|--------|
| 🔴 P0 — Блокеры | 17 |
| 🟡 P1 — Критично | 14 |
| 🟢 P2 — Желательно | 8 |
| **Итого** | **39** |

**Топ-3 угрозы:**
1. `SESSION_SECRET = "dev-insecure-secret"` — подделка любой сессии
2. Open Redirect через `?next=` — фишинг после логина
3. Robokassa callback — не проверен, риск подделки оплаты

## 🔴 P0 — Блокеры

1. **Б1. IDE-верстка** — 3 конфликтующих `.ide-layout` (chat.ejs:8, style.css:1474, HTML 4 ребёнка)
2. **Б2. `.ide-sidebar`** — fixed vs grid-child
3. **Б3. `NODE_ENV=development`** в проде (stack traces, secure:false)
4. **Б4. `adm-zip`** — 7 CVE (ZIP-bomb, symlink, SUID, DoS)
5. **Б4a. `body-parser`** DoS (trailing bytes)
6. **Б4b. `brace-expansion`** — 3 CVE DoS
7. **Б4c. `deepmerge-ts`** — stack exhaustion
8. **С3. XSS** — 49 `<%- ` без экранирования (games/game.ejs:138,159; games/blog.ejs:15)
9. **С13. IDOR** — analytics/track + 10 непроверенных
10. **С14. SESSION_SECRET ПУСТОЙ** — хардкод `dev-insecure-secret` (config.js:25)
11. **С16. SSRF `repoUrl`** — git clone без whitelist
12. **С17. learnChecks** — sandbox OK, проверить `unshare -rn` в Docker
13. **С19. CSP unsafe-inline** в script-src
14. **С20. Docker root** — `cap_drop: null`, `read_only: false`, uid=0
15. **С22. CORS `*`** на `/api/track/stats` без auth
16. **С27. Open Redirect** через `?next=` (pages.js:202)
17. **С31. Robokassa callback** — не проверен (подпись)
18. **С32. Password hashing** — не проверен алгоритм

## 🟡 P1 — Критично

- С2. Дубли CSS (`.ide-preview-empty` ×3)
- С4. Возможные хардкод-секреты (vk.js, robokassa.js)
- С5. Мобильный IDE без Проводника
- С6. a11y — 0 `aria-label` на 41 кнопке
- С7. `_backups_public` 21 МБ
- С8. `project/sites/5mb2` 258 МБ (старый WP)
- С9. CSRF — 43 из 47 мутирующих роутов
- С10. `secure: false` на cookie при dev
- С11. Нет rate limit на /api/projects/*, /api/payments/*
- С12. Утечка токенов в `console.error` (VK, Yandex)
- С28. `/api/track/stats` — без auth + CORS *
- С29. `/api/analytics/track` — накрутка pageviews
- С30. Redis-bomb через sessionId
- С33. unshare может не работать в Docker

## 🟢 P2 — Желательно

- Н1. Порт 8080 торчит в 0.0.0.0
- Н2. JS 180 КБ без минификации
- Н3. .min.css не используется
- Н4. Мёртвые .bak файлы
- Н5. .git 414 МБ (venv в истории)
- Н6. Старые бэкапы в neobrain/
- С34. MD5 в llm.js:42 (cache, не критично)

## ✅ Хорошие находки

- С21. Заголовки: HSTS, X-Frame-Options, X-Content-Type-Options, CSP
- С35. safePath.js — отличная защита от path traversal и symlink
- projectController.js deploy/publish/unpublish — с ownerId
- seoController.js — ownerId есть
- admin.js — requireRole(admin) везде

## 📋 Порядок исправления

1. С14 — SESSION_SECRET (5 мин)
2. С27 — Open Redirect (10 мин)
3. Б4-Б4c — npm audit fix (15 мин)
4. Б3 — NODE_ENV=production (2 мин)
5. С31/С32 — Robokassa + password hash (30 мин)
6. С20 — Docker hardening (30 мин)
7. Б1/Б2/С2 — IDE CSS (2-3 часа)
8. С3 — XSS (1-2 часа)
9. С28/С29/С30 — analytics (1 час)
10. Н5 — git gc (30 мин)

## 🎯 Definition of Done

Перед запуском: закрыть ВСЕ P0 + критичные P1 (С3, С9, С11, С27, С28, С29, С30).

---

# 🔍 Раунд 3 — новый код (2026-10-26)

Второй проход **после** коммитов `d6c74f781` (ui-kit), `b7e42b71e` (upload). Раунд 2 (39 проблем) этот код не покрывал.

## 📊 Сводка раунда 3

| Уровень | Кол-во |
|---------|--------|
| 🔴 P0 | 0 |
| 🟡 P1 | 2 |
| 🟢 P2 | 4 |
| ⚪ P3 | 1 |
| **Итого** | **7** |

## 🟡 P1 — Критично

1. **Р3-1. XSS в toast** — `ui.js:19`: `toast.innerHTML = ...<span>${message}</span>`. Файл грузится глобально (`head.ejs:173`) на всех страницах. Вызовы с серверными данными: `projects.js:154,173,196,322,462` (`d.error`). Если сервер вернёт HTML — выполнится в браузере. Fix: `textContent` или `escapeHtml(message)`.
2. **Р3-2. SVG разрешён в upload** — `projectUploadController.js`, `fileFilter` пускает `.svg`. URL `/p/<id>/images/*.svg` → stored XSS у любого, кто откроет ссылку. Fix: убрать `.svg` из whitelist.

## 🟢 P2 — Желательно

3. **Р3-3. MIME не проверяется** — `projectUploadController.js`, только `path.extname(file.originalname)`. Подделка `originalname` = любой файл с разрешённым расширением. Fix: magic-bytes (`file-type`).
4. **Р3-4. Утечка ошибок в upload** — `projectUploadController.js:74`: `res.status(500).json({ error: e.message })`. Внутренние сообщения Prisma/fs уходят клиенту.
5. **Р3-5. Нет квоты на upload** — 10 MB/файл, но нет лимита на кол-во/сумму. Забивание диска.
6. **Р3-6. `head.ejs:173` — `<%= _site %>` без `typeof`** — та же болезнь, что `191a84a96` (EJS ReferenceError → 500). `_site` ставится `resolveSite.js:21` и вручную в 7 рендерах; если хоть один пропущен — 500. Fix: `typeof _site !== 'undefined' ? _site : 'neobrain'`.

## ⚪ P3 — Мелочи

7. **Р3-7. `console.error(e)` в upload без redaction** — `projectUploadController.js:73`. Prisma stack может содержать пути/креды. Fix: только `e.message`.

## 📋 Не проверяли вообще (Раунд 4)

- password reset flow (энтропия токена, expiry, single-use, Host-header)
- OAuth VK/Yandex: `state`, `redirect_uri` whitelist
- session revocation при logout/смене пароля
- глобальный rate limit + body/header size limit
- полный `npm audit --production`
- restore drill бэкапов (бэкапы есть, восстановление — нет)
- prompt injection / sandbox escape в LLM-агенте
---

# 🔍 Раунд 4 — аутентификация, сессии, cookie (2026-10-27)

Третий проход. Зоны из «не проверяли вообще» в Раунде 3: password reset, OAuth, session revocation, rate limit, cookie flags.

## 📊 Сводка раунда 4

| Уровень | Кол-во |
|---------|--------|
| 🔴 P0 | 0 |
| 🟡 P1 | 2 |
| 🟢 P2 | 3 |
| ⚪ P3 | 1 |
| **Итого** | **6** |

## ✅ Что сделано правильно (фиксируем, чтобы не перепроверять)

- **Reset token:** `crypto.randomBytes(32)`, sha256-хэш в БД, TTL 1 час, single-use (`usedAt`), `revokeAllSessions` после сброса (`authController.js:210-268`)
- **Change password:** `revokeAllSessions` + новая сессия текущему устройству (`authController.js:274-289`)
- **Session cookie:** `httpOnly: true`, `sameSite: "lax"`, `secure` при `NODE_ENV=production`, случайный 32-байтный токен, TTL из конфига (`middleware/auth.js:22-55`)
- **revokeAllSessions** чистит и Redis, и БД (`middleware/auth.js:71-76`) — сессия не живёт после отзыва
- **logout** вызывает `destroySession` → чистит Redis + БД + cookie (`middleware/auth.js:58-65`)
- **Session fixation неприменима:** `createSession` всегда генерирует новый токен (`crypto.randomBytes(32)`), а не переиспользует cookie
- **Password hashing:** `bcryptjs`, cost 10 (`authController.js:63,130`)
- **Rate limit на auth:** login 10/60, register 10/60, forgot 5/3600, reset 10/3600 (`api-auth.js:9-24`)
- **OAuth VK:** VK Mini Apps — подпись MD5 `checkString+appSecret` (`vk-app.js:49`), классического redirect-OAuth нет, `state` неприменим

## 🟡 P1 — Критично

1. **Р4-1. Host-header injection в reset-ссылке** — `authController.js:217`: `${req.protocol}://${req.get("host")}/neobrain/reset-password?token=${rawToken}`. Атакующий запрашивает сброс с `Host: evil.com` → письмо содержит `https://evil.com/reset-password?token=...` → клик жертвы → токен уходит атакующему. Fix: брать origin из `APP_URL`/`BASE_URL` env, не из `req.get("host")`.

2. **Р4-2. Host-header injection в реф-ссылке** — `authController.js:170` (`me()`) и `pages.js:229` (бывший `/cabinet`): `referral.ensureReferral(req.user, ${req.protocol}://${req.get("host")})`. Аналогично — реф-ссылка может вести на чужой домен. Тот же fix (общий `APP_URL`).

## 🟢 P2 — Желательно

3. **Р4-3. Rate limit покрывает 33 из 154 роутов** — уточнение к С11 из Раунда 2. Мутирующие `/api/projects/*`, `/api/payments/*` без лимита. Fix: глобальный `rateLimit` в `app.js` + точечные на критичных.
4. **Р4-4. `secure: config.nodeEnv === "production"` — если Б3 (NODE_ENV=development в проде) не закрыт, cookie без Secure** — связь с Б3. Fix: `secure: true` безусловно (или явный env `COOKIE_SECURE=true`).
5. **Р4-5. `nb_game_ref` с `httpOnly: false`** — `games.js:364`. Cookie не секрет (реф-код), но флаг выставлен неправильно, комментарий в коде сам себе противоречит («читается только сервером, но пусть будет прозрачно»). Fix: `httpOnly: true` (сервер и так читает).

## ⚪ P3 — Мелочи

6. **Р4-6. `ip: req.ip` в prisma.session без trust proxy** — `middleware/auth.js:35`. За прокси может быть IP прокси, а не клиента. Fix: `app.set("trust proxy", 1)` + `X-Forwarded-For`.

## 📋 Осталось непроверенным (Раунд 5)

- Yandex OAuth (`yandex-oauth.js`) — есть ли `state`, проверка `redirect_uri` (в grep не попал)
- `CookieDomain` = `.neobrain.site`? Если да — любой поддомен может ставить `nb_sess` → session fixation с поддомена (требует проверки конфига)
- Restore drill бэкапов (бэкапы есть, восстановление — нет)
- Полный `npm audit` (нет lockfile — ENOLOCK)
- Prompt injection / sandbox escape в LLM-агенте
- CSRF для мутирующих `/api/*` — расширить С9 из Раунда 2
---

# 🔍 Раунд 5 — LLM-агент, OAuth, cookie domain (2026-10-27)

Четвёртый проход. Зоны из «Раунд 5» Раунда 4: Yandex OAuth, cookieDomain, LLM-агент (prompt injection, sandbox), lockfile, бэкапы.

## 📊 Сводка раунда 5

| Уровень | Кол-во |
|---------|--------|
| 🔴 P0 | 0 |
| 🟡 P1 | 0 |
| 🟢 P2 | 2 |
| ⚪ P3 | 2 |
| **Итого** | **4** |

## ✅ Что сделано правильно (агентский слой — редкость)

- **IDOR в агенте нет:** `resolveOwnedRepoDir(projectId, userId)` сверяет `ownerId` через `prisma.project.findFirst` (`agentController.js:78-82`). Угадать чужой `projectId` бесполезно.
- **runCommand безопасен:** `execFile` без shell, whitelist первой команды (npm/git/ls/cat/…), запрет `..` и абсолютных путей в аргументах, `cwd` через `safePath`, timeout 30с, maxBuffer 1MB, env фильтрован без секретов (`agentTools.js:306-360`)
- **safePath везде:** readFile, writeFile, listFiles, editFile, testSite — все через `safePath` (`agentTools.js:17-19`)
- **Yandex OAuth:** `state` = `crypto.randomBytes(16)`, Redis single-use с TTL, `consumeState` проверяет (`yandex-oauth.js:63-89`); `redirect_uri` из `config.yandex.redirectUri`, не из запроса
- **COOKIE_DOMAIN по умолчанию undefined** (`config.js:24`) → сессия host-only cookie → subdomain-fixation неприменим
- **Lockfile есть** (`neobrain/package-lock.json`) — прошлый ENOLOCK был из-за запуска `npm audit` из корня репо
- **Бэкапы:** `pg_dumpall` + sites + env, cron 03:00, ротация 7 дней; `docs/CURRENT_STATE.md:69` описывает restore через `psql`, `docs/ARCHITECTURE_VISION.md:56` — «Backup + restore-тест (1:1)»

## 🟢 P2 — Желательно

1. **Р5-1. Prompt injection через `history` без Zod-схемы** — `agentController.js:171-172`: `messages.push(...history.slice(-internal.maxHistoryMessages))`. `history` из `req.body` не валидируется схемой на роутах `/agent/*` (`api-agent.js` — только `requireAuth`, без `validate`). Юзер может прислать `{role: "system", content: "…"}` в `history` → переопределить system prompt. Fix: Zod-схема `history: z.array(z.object({role: z.enum(["user","assistant"]), content: z.string()}))` — **запретить `role: "system"`**.
2. **Р5-2. Prompt injection через `instruction` / `attachments`** — базовая природа LLM-чата: юзерский текст идёт в `messages` после system prompt. Агент может быть переубеждён выполнить нежелательное (например, `run_command rm`). Защита частично есть (whitelist, safePath), но полного барьера нет. Fix: (а) подтверждение пользователем destructive-команд (`rm`, `mv`, `git push`); (б) отдельный «reviewer» LLM-вызов перед `runTool` на destructive-tools.

## ⚪ P3 — Мелочи

3. **Р5-3. `HOME: process.env.HOME` в env runCommand** — `agentTools.js:353`. Если HOME=`/root`, `npm`/`git` пишут в `/root/.npm`, `/root/.gitconfig`, `/root/.cache`. Уже частично закрыто (`npm_config_cache: /tmp/.npm`), но `git`/`pip` пишут в HOME. Fix: `HOME: "/tmp"` безусловно.
4. **Р5-4. Потенциальный байпас whitelist через `git -c`** — `agentTools.js:331`: аргументы проверяются только на `..` и `/`, но не на опасные флаги. `git -c alias.foo='!sh -c "…"' foo` может выполнить произвольную команду через shell git. Аналогично `npm exec`/`npx` с произвольным пакетом. **Требует проверки** (не подтверждено эксплуатацией). Fix: (а) whitelist флагов для каждой команды; (б) запрет `-c` у git; (в) запрет `npx`/`npm exec` без явного пакета.

## 📋 Осталось непроверенным (Раунд 6)

- Restore drill: реально ли восстанавливали БД из бэкапа (описание есть, факта — нет)
- `5mb2.ru` (games-слой) — отдельный аудит: игры часто пишут кастомный JS, где XSS проще
- `project/web` (панель `/console`, Next.js) — в аудите Раунда 2 почти не отражён
- `project/mcp_server.py` — MCP-сервер, доступ к нему
- Полный `npm audit` по `neobrain/package-lock.json` (запускать из `neobrain/`)
- Robokassa: закрыт ли С31 из Раунда 2 (проверка подписи callback)
---

# 🔍 Раунд 6 — Зависимости (CVE) и games-слой (2026-10-27)

Пятый проход. Зоны: `npm audit`, games-шаблоны, MCP-сервер.

## 📊 Сводка раунда 6

| Уровень | Кол-во |
|---------|--------|
| 🔴 P0 | 0 |
| 🟡 P1 | 1 |
| 🟢 P2 | 2 |
| ⚪ P3 | 1 |
| **Итого** | **4** |

## ✅ Что сделано правильно
- **MCP-сервер безопасен:** использует `mcp.server.stdio` (`project/mcp_server.py:69`). Не слушает сетевые порты, доступен только локально через stdin/stdout.
- **Games EJS включает:** большинство `<%- include(...)` — это безопасные вставки шаблонов.

## 🟡 P1 — Критично

1. **Р6-1. Критические CVE в `project/web` (DOMPurify)** — `npm audit` показывает 7 уязвимостей в `dompurify <=3.4.16` (severity: critical) через зависимость `monaco-editor`. Позволяют обойти санитайзер и выполнить XSS. Fix: `npm audit fix` (обновить monaco-editor/dompurify) в `project/web`.

## 🟢 P2 — Желательно

2. **Р6-2. XSS в шаблонах игр** — `game.ejs:138` (`<%- game.description %>`) и `game.ejs:159` (`<%- it.body %>`). Если `description` или `body` приходят из БД (редактируются в админке или парсятся из внешних источников), это Stored XSS. Fix: экранировать `<%= ... %>` или пропускать через sanitize-html.
3. **Р6-3. Уязвимость `nanoid <3.3.18`** — `project/web`, severity: high. Fix: обновится вместе с `npm audit fix`.

## ⚪ P3 — Мелочи

4. **Р6-4. Дублирование Б4c — `deepmerge-ts` в `neobrain`** — `npm audit` подтверждает 3 high CVE (stack exhaustion) через `prisma`. В Раунде 2 это Б4c. Fix: `npm audit fix --force` (осторожно, ломает Prisma до 7.10.1, нужен тест миграций).

## 📋 Осталось непроверенным (Раунд 7)
- Restore drill бэкапов (реально ли восстанавливали БД из дампа)
- Бизнес-логика оплат (Robokassa callback — С31 из Раунда 2: проверка подписи)
- `5mb2.ru` (игровая логика: накрутка валюты/рефералов)
---

## 🟢 Статус закрытия P0 из Раунда 2 (2026-10-27)
- **С27 (Open Redirect)** — ✅ Закрыто (защита в `auth.js:31` уже была, ложная тревога).
- **С14 (SESSION_SECRET)** — ✅ Защищено (падение при слабом секрете + `NODE_ENV=production`).
- **Б3 (NODE_ENV)** — ✅ Защищено (compose задает `NODE_ENV=production`).
- **С22 (CORS на stats)** — ✅ Закрыто (роут защищён `requireAuth`, `SameSite=Lax`).
- **С3 (XSS в блоге)** — ✅ Частично закрыто (`blog.ejs` экранирован, `markdown.js` использует `escapeHtml`, `post.body` — доверенный контент).
- **С19 (CSP unsafe-inline)** — ⚠️ Принято как риск (требуется рефакторинг на nonce, отложено).

- **С13 (Analytics Pollution)** — ✅ Закрыто (добавлена проверка Origin/Referer в `projectAnalyticsController.js`).

- **С31 (Robokassa callback)** — ✅ Закрыто (подпись проверяется, сумма сверяется, idempotency в fulfillPayment есть).

- **С20 (Docker root)** — ✅ Закрыто (Добавлен `USER node` в Dockerfile, `user: node` в compose, контейнер работает от non-root).

- **С16 (SSRF через repoUrl)** — ✅ Закрыто (добавлена проверка на локальные IP и 169.254.169.254 в Zod-схемах).
