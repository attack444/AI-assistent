# Архитектура NeoBrain

**Обновлено:** 2026-10-30. Версии, порты и переменные — в [STACK.md](STACK.md);
деплой и аварии — в [RUNBOOK.md](RUNBOOK.md).

## Что это

Один Express-процесс отдаёт **два сайта**: `neobrain.site` (SaaS) и `5mb2.ru`
(игровая студия). Сайт выбирается по заголовку `Host`
(`middleware/resolveSite`-подобная логика `isGamesHost` в `app.js`), плюс всегда
доступны явные префиксы `/neobrain` и `/games` — удобно локально без двух
доменов.

```
                 ┌──────────── nginx (хост) ────────────┐
   neobrain.site ─┤                                      ├─ 5mb2.ru
                 └───────────────┬──────────────────────┘
                                 │ :8080
                         ┌───────▼────────┐
                         │  neobrain_web  │  Express + EJS
                         │  (Swarm)       │  страницы + REST API
                         └───┬────────┬───┘
              ┌──────────────┘        └──────────────┐
      ┌───────▼────────┐                     ┌───────▼─────────┐
      │ PostgreSQL 16  │                     │ Redis 7         │
      │ (Prisma)       │                     │ кэш/сессии/очереди
      └───────▲────────┘                     └───────▲─────────┘
              │                                      │
      ┌───────┴─────────┐                  ┌─────────┴────────┐
      │ neobrain_worker │── BullMQ ───────▶│ neobrain_gateway│──▶ DeepSeek / Claude
      │ (Swarm)         │                  │ (Swarm)         │
      └─────────────────┘                  └──────────────────┘
```

## Сервисы

### `services/web` — единственный публичный сервис

- Express 4 + EJS (SSR, без сборки фронтенда), `app.js` собирает всё.
- Порядок middleware: JSON/urlencoded → security-заголовки + CSRF-кука →
  `loadUser` (сессия) → аналитика → статика `/static/*` → прокси `/p/*` →
  health/sitemap → API (`/api`, `/api/admin`, `/games-api`) → страницы
  `/neobrain`, `/games`, `/s` → корневой catch-all по домену → 404 → error
  handler.
- Роуты: `routes/neobrain.js` (API, 125 роутов, глобальный `csrfCheck`),
  `routes/neobrain-routes/pages.js` (46 страниц), `routes/games.js` (23 роута
  студии), `routes/admin.js` (43 роута, каждая мутация под `csrfCheck`),
  `routes/siteRoutes.js` (`/s/:slug/*`).
- Логика — в `controllers/` (~30 файлов), интеграции — `mailer.js`, `vk.js`,
  `telegram.js` (**мёртвый**, Telegram отключён 2026-10-22), `notify.js`,
  `robokassa.js`, `github.js`, `vk-oauth.js`, `yandex-oauth.js`, `seoOAuth.js`.

### `services/worker` — фоновые задачи

BullMQ-очереди `deploy`, `seoAudit`, `gameRelease`. Деплой: клон репозитория →
сборка → проверка кода → публикация → поддомен. Воркер **не** исполняет чужой
код сам: он просит демон Docker поднять контейнер (DooD через
`/var/run/docker.sock`), см. `DEPLOY_SANDBOX.md`.

После каждой задачи воркер зовёт web (`/api/webhook/task-done`), чтобы тот
отправил письмо владельцу. Адрес — `WEB_INTERNAL_URL`, токен —
`TASK_NOTIFY_TOKEN`; **оба обязаны быть заданы в `docker-stack.yml`** (иначе
в Swarm уведомления молча не работают — так было до 2026-10-30).

### `services/llm-gateway` — единственный вход к LLM

Выбор модели по типу задачи, подсчёт токенов, стоимость в рублях (курс +
наценка), fallback между провайдерами. Web и worker ходят только сюда,
с bearer-токеном `GATEWAY_AUTH_TOKEN` (Docker secret).

## Сайты клиентов: два разных механизма

Это место, где старая документация врала — фиксируем как есть.

| Тип проекта | Как обслуживается | Изоляция |
|---|---|---|
| `static` (≈90%) — **опубликованный** | **nginx на хосте**: для каждого сайта генерируется vhost в `/etc/nginx/sites-enabled/<slug>.conf` (свой SSL-сертификат, `location /` → файлы с диска) | процесса-приложения нет; изоляция — на уровне vhost |
| `static` — **превью** `/p/<id>/` | процесс **web** отдаёт файлы через `express.static` (`deployProxy.js`) | CSP `sandbox` на ответе |
| `dynamic` | отдельный контейнер `app-<id>` в сети `neobrain_sandbox_overlay`, web проксирует в него | контейнерная: `cap-drop`, лимиты памяти/CPU, отдельная сеть |

Публикация: `static` → атомарная замена папки + поддомен `<slug>.neobrain.site`
(+ nginx-vhost и SSL через certbot); `dynamic` → пересоздание контейнера.
Превью (черновик) всегда доступно на `/p/<projectId>/` и закрыто CSP
`sandbox` — без него пользовательский JS получил бы доступ к cookie кабинета
(это был реальный XSS, см. `AUDIT_2026-10-28.md`).

Подробности — `neobrain/DEPLOY_SANDBOX.md` (читая, помните: контейнерная часть
относится к `dynamic`).

## Данные

Одна БД `neobrain` на оба сайта, 45 таблиц. Границы:

- **SaaS:** `users`, `projects`, `sessions`, `subscriptions`, `payments`,
  `token_logs`, `seo_*`, `agent_*`, `leads`, `reviews`, `support_*`, `courses`,
  `lessons`, `analytics_events`, `audit_events`.
- **Игровой контур:** `game_users`, `game_sessions`, `game_wallets`,
  `game_payments`, `game_scores`, `game_plays`, `game_achievements`,
  `game_events` (телеметрия, добавлена 2026-10-30).
- **Контент обоих сайтов:** `games`, `game_releases`, `pages_static`.

Клиенты NeoBrain (`User`) и игроки (`GameUser`) — **разные модели и разные
сессии**. SSO между `neobrain.site` и `5mb2.ru` нет: `.site` и `.ru` — разные
registrable-домены, одна cookie их не покроет (`middleware/authGame.js`).

## ИИ-агент

19 инструментов в `agentTools.js`: чтение/запись/правка файлов, поиск,
`run_command`, `deploy_site`, `publish_site`, `site_care`, `web_search`,
`remember`, `verify_code` и др.

Слой вокруг: `agentOrchestrator.js` (единый цикл), `agentModelRouter.js`
(fast/smart/code), `agentBudget.js` (лимит стоимости шага), `agentTrace.js`
(трейс шагов), `agentVerification.js` (eslint + html-validate +
`code_validator`), `agentReviewer.js` (второй агент-ревьюер после правки кода).
Вызовы LLM идут через gateway; списание — `llm.js` (`balanceRub.decrement`).

⚠️ Известная дыра (открыта): часть платных роутов не проверяет баланс —
см. [AUDIT_2026-10-30.md](AUDIT_2026-10-30.md), п. 3.8.1.

## Платежи

Robokassa: создание счёта → подпись → Result URL
(`POST/GET /api/payments/robokassa/result`, без CSRF) → атомарное списание
(защита от двойного зачисления через `updateMany({status:"pending"})`) →
баланс/подписка. Плюс VK-платежи для игр (`/api/payments/vk/notify`).
Инвариант InvId — из последовательности `robokassa_inv_id_seq` (существует
только в миграции, см. аудит).

## Безопасность

- CSRF — double-submit cookie (`csrf` + `X-CSRF-Token`), проверка на уровне
  роутеров; исключены только внешние callback'и (Robokassa, VK, webhook,
  beacon'ы) — список в `middleware/security.js`.
- CSP + `X-Frame-Options` в `securityHeaders`; для игр `frame-ancestors`
  разрешает VK/OK (иначе Mini Apps дают белый экран).
- SSRF-защита — `utils/ssrf.js` (`fetchPublic`), используется для проверки
  доменов и uptime.
- Секреты — Docker secrets (/run/secrets) с fallback на env.
- Публичные API-ключи — `api_keys`, bearer вместо куки (`/api/integrations/*`).

## Связанные документы

- [STACK.md](STACK.md) — версии, сервисы, порты, переменные.
- [RUNBOOK.md](RUNBOOK.md) — деплой, откат, миграции, инциденты.
- [PROJECT_RULES.md](../PROJECT_RULES.md) — правила разработки (⚠️ написаны
  в Compose-эпоху: инфраструктурную часть сверяйте со STACK.md).
- `neobrain/DEPLOY_SANDBOX.md` — песочница `dynamic`-сайтов.
