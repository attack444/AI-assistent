# NeoBrain Web UI

React-интерфейс экосистемы, **встроенный в стек** `neobrain/` (Docker + nginx).

## Маршруты в проде

| URL | Куда | Что |
|-----|------|-----|
| `/admin` | `web-ui:3000` | Хостинг-админка |
| `/ide` | `web-ui:3000` | ИИ-IDE (neobrain.site) |
| `/api/*` | `web:8080` | Express API (health, users, agent, auth) |
| `/neobrain/*`, `/games/*` | `web:8080` | EJS-сайты |

Nginx: `nginx/neobrain.conf`. Сервис: `web-ui` в `docker-compose.yml`.

## API (роль admin)

- `GET /api/admin/health` — CPU / RAM / диск
- `GET /api/admin/users` — последние пользователи + статус подписки
- `GET /api/admin/docker` — online/offline платформы
- `GET /api/admin/billing` — расходы токенов (legacy дашборд `/neobrain/admin`)

Чат IDE → `POST /api/agent/run` (нужна сессия + баланс).

## Локально без Docker

Терминал 1 — Express (нужны Postgres/Redis):
```bash
cd neobrain/services/web && npm install && npm run dev
```

Терминал 2 — UI (проксирует `/api` на `:8080`):
```bash
cd neobrain/web-ui && npm install && npm run dev
# http://localhost:3000/admin · http://localhost:3000/ide
```

Без сессии admin в development UI пускает с баннером; данные падают на моки, если API недоступен.

## Docker

```bash
cd neobrain
cp -n .env.example .env
docker compose up -d --build
# http://neobrain.local/admin  (пропиши hosts)
# http://neobrain.local/ide
```

Демо-логин после seed: `admin@neobrain.local` / `password123`.
