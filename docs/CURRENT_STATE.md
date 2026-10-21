# NeoBrain — текущее состояние (карта платформы)

**Обновлено:** 2026-10-21

## 🎯 Что это

Гибридная платформа (Vercel + Railway): ИИ-агент пишет код → платформа публикует.
Два типа проектов: **Website** (статика, Nginx) и **Web Application** (Docker-контейнер).

## 👥 Пользователи

| Email | Роль | Проекты | Зачем |
|-------|------|---------|-------|
| slavasundukov887@yandex.ru | **admin** | 0 | Основной (Яндекс). Пароль: password123 (тест) |
| slavasundukov887@gmail.com | client | 0 | Второй (регистрация) |
| demo@neobrain.site | client | 4 | Витрина (демо-сайты) |

## 📦 Проекты (все на demo@neobrain.site)

| Название | Тип | URL | Статус |
|----------|-----|-----|--------|
| Барбершоп «Классика» | static | barbershop-klassika.neobrain.site | live |
| Кофейня «Утро» | static | kofeinia-utro-sait-vizitka.neobrain.site | live |
| Пекарня «Зерно» | static | pekarnia-zerno.neobrain.site | live |
| Фитнес-клуб «Импульс» | static | fitnes-klub-impul-s.neobrain.site | live |

## 🗺️ Страницы (пользовательские)

| URL | Что | Кому |
|-----|-----|------|
| https://neobrain.site/neobrain | Главная | Все |
| https://neobrain.site/neobrain/chat | ИИ-агент | Все |
| https://neobrain.site/neobrain/projects | Мои проекты | Авториз. |
| https://neobrain.site/neobrain/cabinet | Кабинет | Авториз. |
| https://neobrain.site/neobrain/admin | Админка | admin |
| https://status.neobrain.site | Мониторинг | Все |

## 🔧 Серверные команды

    docker ps                          # контейнеры
    docker logs neobrain-web --tail 50 # логи web
    docker logs neobrain-worker --tail 50
    docker exec ai-helper-db psql -U aihelper -d neobrain
    python3 neobrain/scripts/audit-all.py

## 🔄 Cron (автоматика)

| Расписание | Что | Лог |
|-----------|-----|-----|
| * * * * * | process-pending-domains (nginx + SSL) | /var/log/ai-helper/domains.log |
| */2 * * * * | metrics.py (CPU/RAM → Redis) | /var/log/ai-helper/metrics.log |
| */5 * * * * | circuit-breaker | /var/log/ai-helper/circuit-breaker.log |
| */5 * * * * | sync-uptime-monitors | /var/log/ai-helper/uptime-sync.log |
| 0 3 * * * | backup_neobrain (локальный) | /var/log/ai-helper/backup_neobrain.log |
| 0 4 * * * | backup-offsite (Cloudflare R2) | /var/log/ai-helper/backup-offsite.log |

## 💾 Бэкапы (3 уровня)

| Уровень | Что | Куда | Когда |
|---------|-----|------|-------|
| 1 | Работающая БД | Postgres | — |
| 2 | Локальный дамп | /var/backups/neobrain/ | 3:00 + каждые 30 мин |
| 3 | Offsite | Cloudflare R2 neobrain-backups | 4:00 |

Восстановление из R2:

    rclone copy r2:neobrain-backups/db/db_XXX.sql.gz /var/backups/neobrain/
    gunzip /var/backups/neobrain/db_XXX.sql.gz
    docker exec -i ai-helper-db psql -U aihelper -d neobrain < /var/backups/neobrain/db_XXX.sql

## 📁 Ключевые файлы

| Файл | Что |
|------|-----|
| neobrain/services/web/src/ | Web (Express, контроллеры, routes) |
| neobrain/services/worker/src/ | Worker (BullMQ) |
| neobrain/scripts/audit-all.py | Аудит кода (7 проверок) |
| e2e/tests/ | Playwright (31 passed) |
| docs/ARCHITECTURE.md | Архитектура |
| PROJECT_RULES.md | Критичные правила |

## ⚠️ Правила

1. Перед миграцией БД — всегда pg_dump.
2. Никогда не передавать боевой DATABASE_URL в --shadow-database-url.
3. 5mb2.ru не трогать без разрешения.
4. .env не source — только grep.
5. После правки — rebuild + grep в контейнере.
