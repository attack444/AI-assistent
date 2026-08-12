# NeoBrain Web UI

> **Статус: референс, не подключён к продакшену.** `/admin` и `/ide` в живом
> nginx (`neobrain-site.conf`) сейчас 301-редиректят на уже существующие,
> более полные страницы: `/neobrain/admin` (CMS, заявки, отзывы, подписки,
> поддержка) и `/console/studio` (настоящий клиентский IDE, интегрированный
> с разделом «Обучение»). Дизайн-язык (Tailwind + shadcn, тёмная/светлая/
> фиолетовая тема, Inter) перенесён напрямую в EJS/Next.js той версии —
> см. коммиты `feat(console): retheme panel/Studio...` и
> `feat(neobrain): full copy pass + 3-theme system...`.
>
> Код здесь сохранён нетронутым на случай, если понадобится вернуться к
> отдельному React-фронтенду для admin/IDE — компоненты (Button, Card,
> Progress, file-tree, code-editor) можно переиспользовать.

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

## Продакшн (VPS neobrain.site)

Платформа собирается overlay-файлами `project/deploy/`. UI подключён как
отдельный сервис-контейнер, `/api` идёт в существующий `neobrain-web`:

1. Сервис `neobrain-web-ui` в `project/deploy/docker-compose.neobrain.yml`
   (build `../../neobrain` + `web-ui/Dockerfile`, порт `127.0.0.1:3001:3000`,
   `API_PROXY_TARGET=http://neobrain-web:8080`, сеть `ai-net`).
2. Host-nginx `sites-available/neobrain-site.conf` (443, `neobrain.site`):
   `location /admin`, `/ide`, `/_next/` → `http://127.0.0.1:3001`;
   `/` и `/api/` остаются на `neobrain-web:8080`, `/console/` — Studio.

Деплой/обновление:
```bash
cd /opt/ai-helper/project/deploy
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml \
  up -d --build neobrain-web-ui
nginx -t && systemctl reload nginx
```

`/admin` защищён: `AuthGate` пускает только `role=admin` (SSO-кука
`nb_sess`). Карточки здоровья берут реальные данные из
`/api/admin/resources`; список пользователей — демо, пока на сервере нет
`/api/admin/users`.
