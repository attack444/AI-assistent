# NeoBrain — STATUS (архив)

> ⚠️ **Это архив от 16.08.2026.** Актуальный журнал работ — [`docs/WORKLOG.md`](docs/WORKLOG.md).
> Здесь остались исторические заметки, но для новых задач используй WORKLOG.

---

# Статус проекта — август 2026

Обновлено после архитектурной чистки «2 слоя» (2026-08-15). Источники: git, E2E,
`project/deploy/*.md`. На VPS работает ветка `main` `/opt/ai-helper`.

## Архитектура (2 слоя)

| Слой | Что | Как работает |
|------|-----|--------------|
| **AI Helper** | Панель управления `/console` | Next.js `project/web` (:3000, basePath=/console) + Python API `:8502`; PostgreSQL, Redis, Ollama |
| **NeoBrain** | Публичный слой `neobrain.site` + `5mb2.ru` (games) | Express/EJS `neobrain-web` (:8080) + gateway + worker; PostgreSQL, Redis |

**Выпилено из активного стека (2026-08-15):** WordPress 5mb2 (`php`/`mysql`) и
`neobrain-web-ui`. Данные WP — архив на VPS: `/var/ai-helper/backups/`
(`wp-mysql-20260815-204550.sql` + `sites-5mb2-20260815-204550.tar.gz`) + volume
`deploy_mysql_data`. Из git/GitHub WP и web-ui удалены (`git rm --cached` +
`.gitignore`). Подробно: [`project/deploy/WORDPRESS.md`](project/deploy/WORDPRESS.md).

## Проверено (E2E, 2026-08-15)

- **34 passed / 1 skipped** (Playwright, baseURL=`https://neobrain.site`).
- Покрыто: логин/восстановление/регистрация/кабинет, формы услуг, админка NeoBrain,
  панель AI Helper (вход, файловый менеджер, health, overview, чат SSE), мобильные
  viewport (iPhone 13 / Pixel 7), SEO-инструменты.
- Находки №1–5 — в `E2E-REPORT.md` у владельца (баги исправлены, остальное — намеренное поведение).

## Готово

| Блок | Статус |
|------|--------|
| Архитектура 2 слоя (AI Helper + NeoBrain) | Готово |
| Панель AI Helper `/console` (вход, файлы, health, overview, чат) | Готово |
| NeoBrain публичный слой: `neobrain.site` + `5mb2.ru` (games) | Готово |
| Админка NeoBrain `/neobrain/admin` (CMS, заявки, отзывы, billing) | Готово |
| Watchdog + health-check (cron каждые 2 мин) | Готово |
| Бэкапы: `pg_dumpall` + данные (cron 03:00) | Готово |
| Бэкапы: ротация на 7 дней (датированные файлы + `*_latest` симлинки) | Готово |
| Бэкапы: секреты `.env` в архив (`env_*.tar.gz`, права 600) | Готово |
| Робокасса: код, реквизиты, Result URL; сервер проверен (invId=10001 pending) | Готово, ждём активацию магазина |
| WordPress 5mb2 → архив на VPS, убран из git/GitHub | Готово |
| E2E-набор 34/1 | Готово |
| Обновление ОС: apt upgrade (apparmor, cloud-init, libapparmor1, ubuntu-helper-virt-hwe) | Готово |
| Swap 4G (`/swapfile`, fstab, `vm.swappiness=10`) | Готово |
| logrotate для `/var/log/ai-helper/*.log` (daily, rotate 14, copytruncate) | Готово |
| Фронтенд: живая проверка (все страницы 200, title, редиректы 301/308) | Готово |
| Фронтенд: ревью кода панели и NeoBrain (отчёт `FRONTEND_REPORT.md`) | Готово |
| Фронтенд: исправления применены и задеплоены (`escapeHtml` в `projects.js`/`seo.js`/`seo-tools.js`, текст «HTTPS уже активен», футер Sidebar, hints SitesPanel) | Готово (коммит `962759f55`, deploy `deploy-neobrain-web` + `deploy-web`) |
| UI-UX: полировка публичных страниц под конверсию (6 пунктов: главная, услуги, тарифы, SEO-аудит, навигация, каталог 5mb2) — EJS + CSS | Готово (16.08.2026, rebuild `neobrain-web`; проверено: страницы 200 + контент-маркеры) |
| UI-UX этап 2: навигация с иконками + CTA, полноценный футер (grid + bottom), reveal-анимации и hover-свечения, тема по времени суток `auto/dark/light` вместо `default/nb-dark/nb-violet` | Готово (16.08.2026, 9 файлов, rebuild `neobrain-web`; `/tmp/verify_uiux2.sh` → PASS=10 FAIL=0) |
| UI-UX этап 3: унификация CTA → login, H2-заголовки главной, 404 по домену (5mb2 → games-тема), счётчик каталога + пустое состояние, «Как это работает» + CTA в чате, FAQ на услугах | Готово (16.08.2026, 9 файлов, rebuild `neobrain-web`; `/tmp/verify_uiux3.sh` → PASS=11 FAIL=0) |

## Осталось / в работе

### Ручные задачи (владелец)

- [ ] DNS: NS с hosting.reg.ru → ns1/ns2.reg.ru
- [ ] Панель: убрать WP-слой (WordpressSetup, `/wp/*` API, ChatPanel wp_* tools) — отдельная задача, затронет серверную логику
- [ ] Робокасса: дождаться активации магазина, подключить способ оплаты, тестовая оплата
- [ ] SMTP для заявок (Яндекс 360: 535 — пароль приложения не принят, задача отложена)
- [x] Бэкапы на VPS с ротацией 7 дней (внешний носитель не требуется)
- [x] Плановое обновление: certbot dry-run OK; postgres/redis/ollama обновлены, контейнеры пересозданы (все 200)

### СТОП-ТОЧКА (2026-08-16, 03:15 МСК) — продолжить отсюда

Применённые исправления **задеплоены и проверены**:
- `neobrain-web` и панель `web` пересобраны через deploy compose
  (`cd /opt/ai-helper/project/deploy && docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build <service>`).
  ⚠️ В `/opt/ai-helper/neobrain` свой `docker-compose.yml` — это локальный dev-дубликат, его на проде **не запускать** (конфликт имён).
- Проверено: `projects.js` содержит `escapeHtml` (7 вхождений), `/console` отдаёт «HTTPS уже активен», контейнеры `ai-helper-web`/`ai-helper-app` Up, главные страницы `neobrain.site/` и `/console` и `5mb2.ru/` → 200.

**Осталось:**
1. ✅ Разобрано (2026-08-16): маршруты `/uslugi`, `/plans`, `/chat` живут под префиксом `/neobrain`
   (см. `app.js` `app.use("/neobrain", ...)`) — `/neobrain/uslugi`, `/neobrain/plans`, `/neobrain/chat` → 200.
   404 на верхнем уровне — ожидаемое поведение, не баг.
2. ✅ Сделано (2026-08-16): `FRONTEND_REPORT.md` обновлён под применённые исправления
   (раздел «0. Обновление от 16.08.2026», отмечены ✅/⏳ статусы).
3. ✅ Сделано (2026-08-16): направление выбрано — **UI-UX**. Аудит (6 пунктов) внедрён в EJS + CSS,
   задеплоен (rebuild `neobrain-web`) и проверен: страницы 200, `/neobrain/seo`/`/neobrain/projects`
   → 302 на логин (защищённые, ожидаемо), контент-маркеры на месте. Подробно — раздел 5
   в `FRONTEND_REPORT.md`.
4. ✅ Сделано (2026-08-16): **UI-UX этап 2** — навигация с эмодзи-иконками + CTA «Начать бесплатно»,
   полноценный футер (`.footer-grid` + `.footer-bottom`) для NeoBrain и 5mb2, reveal-анимации
   (`.js [data-reveal]` + IntersectionObserver), hover-свечения и декоративные анимации
   (`gradientShift`/`floatY`/`shine`/`chipPulse`, `prefers-reduced-motion`), замена набора тем
   `default/nb-dark/nb-violet` → **`auto/dark/light`** (авто по времени суток 07:00–20:00 + тикер
   60 с в `common.js`). 9 файлов задеплоены, `neobrain-web` пересобран, проверка
   `/tmp/verify_uiux2.sh` → **PASS=10 FAIL=0**. Подробно — раздел 6 в `FRONTEND_REPORT.md`.
5. ✅ Сделано (2026-08-16): **UI-UX этап 3** — аудит живых страниц (раздел 7 в `FRONTEND_REPORT.md`)
   и внедрение P0+P1: CTA «Начать бесплатно» → `/neobrain/login` (шапка/футер), H2-заголовки главной
   («Что умеет NeoBrain», «Почему нам доверяют», класс `.section-title`), 404 по домену
   (`5mb2.ru` → `games/404.ejs`, neobrain → `partials/404`), счётчик «Всего игр: N» + пустое
   состояние в каталоге, блок «Как это работает» + CTA-панель на тарифы в `chat.ejs`, FAQ-аккордеон
   + Schema.org FAQPage на `uslugi.ejs`. 9 файлов задеплоены, `neobrain-web` пересобран, проверка
   `/tmp/verify_uiux3.sh` → **PASS=11 FAIL=0**. Подробно — раздел 7 в `FRONTEND_REPORT.md`.

### Маркетинг

- [ ] Первые клиенты 5mb2 (см. `GROWTH_AND_REMINDERS_RU.md`)
- [ ] Кейсы: VitrA, учебные разборы
- [ ] Cron авточерновиков новостей

## Направления

1. **Два слоя:** AI Helper (панель) · NeoBrain (публичный слой: SaaS + 5mb2 games)
2. **Локальные модели:** Ollama — рутинные задачи бесплатно
3. **MCP + GitHub:** `project/mcp_server.py` + `gh` CLI
4. **Авто-SEO:** NeoBrain worker
5. **WP (архив):** восстановление при необходимости — по [`project/deploy/WORDPRESS.md`](project/deploy/WORDPRESS.md)

Подробный план: [`docs/BUSINESS_ROADMAP.md`](docs/BUSINESS_ROADMAP.md)
