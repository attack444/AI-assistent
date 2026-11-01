# Режим техработ (закрыть сайт от клиентов)

Включён 2026-11-01 на время доработки и тестов ИИ-агента (модель работает
за реальные деньги). Цель — не пускать посторонних в чат/API агента и превью,
оставив доступ разработчикам и мониторингу.

## Включить / выключить

Флаг — файл на общем томе хоста и web-контейнера:

```bash
# включить (закрыть сайт)
ssh -p 2222 root@77.91.94.29 'touch /opt/neobrain/deployed-sites/.maintenance'

# выключить (открыть сайт)
ssh -p 2222 root@77.91.94.29 'rm -f /opt/neobrain/deployed-sites/.maintenance'
```

Рестарт/деплой не нужен: `middleware/maintenance.js` проверяет файл на каждом
запросе (`/data/sites/.maintenance` внутри контейнера).

## Что закрыто

- все публичные страницы `neobrain.site` (503 + страница «Идут технические работы»);
- API, включая `/api/agent/*` (503 JSON `{code:"maintenance"}`) — **деньги на
  модель не тратятся**;
- `/p/<id>/` — опубликованные сайты и превью для посторонних;
- регистрация, восстановление пароля, OAuth.

## Что работает

- `/health` — 200 (мониторинг и CD);
- `/static/*`, favicon;
- вход/выход/`/api/auth/me`;
- сотрудники: роль `admin`, `OWNER_EMAIL`, `ADMIN_EMAIL`,
  `MAINTENANCE_ALLOW_EMAILS`, а также домен из `MAINTENANCE_ALLOW_DOMAINS`
  (по умолчанию `neobrain.site` — наши тестовые аккаунты `t11-…`, `acceptance-…`);
- `5mb2.ru` (игровой сайт) не закрывается. Закрыть и его:
  `MAINTENANCE_INCLUDE_GAMES=1` в окружении web.

Новые тестовые аккаунты во время техработ не регистрируются: используйте
существующие (`NB_EMAIL`/`NB_PW`), они проходят по домену.

## Деплой в режиме техработ

`deploy.sh` видит флаг и проверяет: `/health` = 200, `/` = 503. CD остаётся
зелёным. GitHub-шаг healthcheck тоже смотрит только `/health`.

## Проверка

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://neobrain.site/          # 503
curl -s -o /dev/null -w '%{http_code}\n' https://neobrain.site/health    # 200
curl -s https://neobrain.site/api/agent/run -X POST -H 'Content-Type: application/json' -d '{}'  # 503 maintenance
```
