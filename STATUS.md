# Статус проекта — август 2026

Обновлено при наведении порядка в репозитории. Источники: git, PR, `project/deploy/*.md`.

## Сейчас в production (VPS)

- **5mb2.ru** — WordPress SEO-агентство (тема `5mb2-dark`, кабинет, инструменты, виджет Ollama)
- **AI Helper** — панель `/`, API `:8502`, витрина `/sites/ai/`
- Ветка на сервере: `cursor/complete-ai-helper-17f9` (не `main`)

## Готово

| Блок | Статус |
|------|--------|
| Сайт 5mb2 (услуги, кабинет, оферта, виджет) | Готово |
| HTTPS 5mb2.ru | Готово |
| AI Helper панель + публичный деплой | Готово |
| Watchdog + health-check | Готово |
| NeoBrain монорепо в git | База в `neobrain/` |
| Критические фиксы деплоя (staging ZIP, safe flatten) | В ветке `cursor/repo-cleanup-10c9` |

## Не сделано / не влито

### Критично (код)

- [ ] Смержить `cursor/repo-cleanup-10c9` → `main` (консолидация production + NeoBrain + фиксы)
- [ ] Security PR [#13](https://github.com/attack444/AI-assistent/pull/13) — уязвимости панели
- [ ] Data loss / auth bypass [#19](https://github.com/attack444/AI-assistent/pull/19)
- [ ] SQL import safety [#18](https://github.com/attack444/AI-assistent/pull/18)
- [ ] MySQL/HTTPS deploy safety [#17](https://github.com/attack444/AI-assistent/pull/17)
- [ ] Тесты: [#10](https://github.com/attack444/AI-assistent/pull/10), [#16](https://github.com/attack444/AI-assistent/pull/16), [#20](https://github.com/attack444/AI-assistent/pull/20)

### NeoBrain (следующая платформа)

- [ ] PR [#25](https://github.com/attack444/AI-assistent/pull/25) — CMS студии, каталог игр, CI (в cleanup-ветке)
- [ ] PR [#14](https://github.com/attack444/AI-assistent/pull/14) — launch: console, OAuth, ЮKassa (**конфликт**)
- [ ] PR [#22](https://github.com/attack444/AI-assistent/pull/22) — хаб NeoBrain (**конфликт**)
- [ ] PR [#21](https://github.com/attack444/AI-assistent/pull/21) — SUNDUK студия
- [ ] Деплой `neobrain/` на VPS вместо/рядом с `project/`

### Ручные задачи (владелец)

- [ ] DNS: NS с hosting.reg.ru → ns1/ns2.reg.ru
- [ ] ЮKassa: выпустить полный API-ключ, проверить оплату
- [ ] Реквизиты НПД в WP
- [ ] SMTP для заявок
- [ ] Сменить пароль БД (утёк в удалённом `wp-config.php.bak-aihelper`)

### Маркетинг

- [ ] Первые клиенты 5mb2 (см. `GROWTH_AND_REMINDERS_RU.md`)
- [ ] Кейсы: VitrA, учебные разборы
- [ ] Cron авточерновиков новостей

## Направления (обновлено)

1. **Три продукта:** 5mb2 (игры) · NeoBrain (SaaS) · Панель (owner)
2. **Два интерфейса:** Панель `/` · Studio `/studio` (клиентский IDE)
3. **Локальные модели:** Ollama qwen2.5:3b — рутина бесплатно
4. **MCP + GitHub:** `project/mcp_server.py` + `gh` CLI
5. **Авто-SEO:** NeoBrain worker (фаза 3)

Подробный план: [`docs/BUSINESS_ROADMAP.md`](docs/BUSINESS_ROADMAP.md)

### Фаза 1 (в работе)

- [x] BUSINESS_ROADMAP.md
- [x] Ollama в NeoBrain gateway
- [x] MCP-сервер
- [x] Studio IDE `/studio`
- [x] NeoBrain overlay Docker + nginx шаблон
- [x] SEO automation + cron script
- [x] GitHub в Studio (PAT)
- [x] NeoBrain Learn (курсы + интерактивные задания в Studio)
- [x] Studio Pro agent (scoped file tools)
- [x] Security PR #13 + #19 (влиты в ветку `cursor/business-platform-10c9`)
- [x] SEO-услуги: лендинг `/neobrain/uslugi` + заявки + личная история расходов
- [ ] Merge PR #27 + #28, обновить VPS (когда будете готовы — см. `project/deploy/DEPLOY_LATER_RU.md`)

Все код-задачи текущей фазы закрыты. Что осталось — доступ владельца (VPS, DNS, ЮKassa,
SMTP) и запуск `setup-neobrain.sh`/`update.sh` на сервере по `DEPLOY_LATER_RU.md`.

## Открытые PR (сводка)

| # | Название | Состояние |
|---|----------|-----------|
| 9, 15 | Фиксы деплоя (затирает сайт) | Закрыть после merge cleanup |
| 13–19 | Security + data loss | Draft, не влиты |
| 10, 16, 20 | Тесты | Draft |
| 14, 22 | NeoBrain launch/hub | Конфликт с main |
| 21 | SUNDUK | Draft |
| 23 | Cloud Agent environment | Draft |
| 25 | NeoBrain CMS + CI | В cleanup-ветке |
