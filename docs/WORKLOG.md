# NeoBrain — WORKLOG (журнал работ)

**Обновлён:** 2026-10-27
**Как пользоваться:** в начале сессии — «Сейчас в работе» + «Что осталось». В конце — обнови статусы + добавь в «Историю». Коммит: `docs(worklog): <что>`. **Не коммитить рутинные проверки** — только реальные сдвиги.

---

## 🎯 Сейчас в работе

*Ничего активного. **Всё критичное закрыто:** безопасность (Swarm+Secrets+overlay+autolock), 152-ФЗ (РКН №100470887), почта, OAuth (VK+Yandex), Robokassa, Preview/Publish. Стратегический план — [`docs/ROADMAP.md`](ROADMAP.md). Следующие P1: (1) UX-онбординг (guided tour); (2) worker isolation; P2: (3) Vercel-style preview.*

---

## 🔴 Блокеры (без этого нельзя клиенту)

| # | Что | Где | Статус |
|---|-----|-----|--------|
| 1 | **SMTP** — ждём модерацию домена в SMTP.BZ (порт открыт HostKey'ем, код готов) | `mailer.js`, `project/.env` | ⏳ ждём 1-3ч |
| 2 | **Юр. документы** — проверить финальные тексты оферт/политик для обоих сайтов | `docs/legal/` | ✅ все 200 (NeoBrain + 5mb2 оферта создана) |
| 3 | **Онбординг** — 3 шага в чате | `chat.js` | ✅ WELCOME_HTML |

**Блокеров не осталось** — все закрыты. Пункт 1 — внешняя зависимость (ждём).

---

## 🟡 Важно (для первых клиентов)

| # | Что | Где | Осталось |
|---|-----|-----|----------|
| 5 | **«ИИ для сайта»** на 5mb2-главной — ссылка или текст? | `games/home.ejs` | ⏳ проверить |
| 6 | **«Подробнее →»** для Neon Racer — куда ведёт (игра dev) | `games/home.ejs` | ⏳ |
| 7 | **Форма отзыва** — e2e-тест | `e2e/tests/review-form.spec.ts` | ✅ 2 passed (пустое состояние + отправка) |
| 8 | **5mb2-каталог** — 4 игры, фильтры | `/games/catalog` | ✅ проверено (фильтры кликаются, счётчик, JSON-LD, 4/4 игры 200) |
| 9 | **5mb2-релизы** — 9 записей | `/games/releases` | ⏳ не проверено |
| 10 | **5mb2-блог** — 5 news (после чистки) | `/games/blog` | ⏳ не проверено |
| 11 | **5mb2-о студии** | `/games/about` | ⏳ не проверено |
| 12 | **5mb2 юр.** (terms/privacy/credits/requisites) | `/games/{terms,privacy,credits,requisites}` | ⏳ не проверено |

---

## 🟢 Улучшения (после запуска)

- **Cloudflare** — прокси/кэш/DDoS
- **Figma-редизайн** — единый стиль (ждём макет)
- **Uptime %** в карточке проекта
- **Аналитика для клиента** — посещения, конверсии
- **CI/CD** — авто-деплой на сервер из GitHub Actions
- **Sub-agents** — параллельные агенты (code + review)

---

## ⏸ Отложено (и почему)

| Что | Почему | Когда вернёмся |
|-----|--------|----------------|
| **Figma-редизайн** | Ждём макет от тебя | Когда будет дизайн |
| **Cloudflare Proxy** | Пока разрабатываем — не критично; включим при 100+ клиентах | После запуска |
| **Sub-agents** | Приоритет ниже, чем постраничная проверка | Когда платформа стабильна |
| **Тарифы/биллинг UI** | Robokassa работает, но нужен UI для управления тарифом | После первых клиентов |

---

## ✅ Готово (по модулям)

### 🏗️ Инфраструктура
- **Offsite-бэкапы** — Cloudflare R2 (3 уровня: БД, локально, R2), cron 4:00
- **Nginx** — статика (`/p/<id>/` alias), поддомены (SSL через certbot), логи `clients.log`
- **Cron** — 12 задач: metrics, circuit-breaker, sync-uptime, visits, backup, auto-fix и т.д.
- **SMTP.BZ** — порты открыты, домен на модерации

### ⚙️ Функционал
- **Phase 1-7** (все закрыты):
  - 1: static/dynamic fork в worker
  - 2: `deployDynamicContainer` (Node.js)
  - 3: dynamic поддомены + SSL
  - 4: Python stack + `run_command` + sub-agent Reviewer
  - 5: поддомены + SSL + UI домена
  - 6: runtime (лимиты по тарифу, quotas, circuit breaker, metrics)
  - 7: авто-создание Uptime-Kuma мониторов

### 🎨 UX
- **Онбординг в чате** — 3 шага (Создать → Описать → Опубликовать) + CTA
- **ZIP в модалке деплоя** — для готового сайта
- **CodeMirror** — редактор файлов с подсветкой, ✏️/💾/←
- **⟳/↗** — обновить/открыть в новой вкладке preview
- **История деплоев** — `DeployLog` → API → UI («N депл. · последний X»)
- **Посещения** — `visits.py` → Redis → UI («📊 N сегодня»)
- **5mb2-главная** — бейдж 🔔 только авторизованным, «Избранное» → «Игры студии»

### 📄 Юр. документы
- **NeoBrain** — оферта, privacy, возврат, реквизиты (все 200)
- **5mb2** — оферта (создана), terms, privacy, credits, requisites (все 200)

### 🧪 Тесты и CI
- **e2e** — 31 passed + 4 skipped (Playwright)
- **CI** — GitHub Actions: 212 прогонов, все зелёные (verify-tools исправлен)
- **Pre-commit hook** — аудит кнопок (блокирует CRITICAL)
- **audit-all.py** — 7 проверок (buttons, routes, static, duplicate, env, require, db_field)
- **content-audit.spec.ts** — 31 страница, 0 проблемных

---

## 📄 Постраничная проверка (для клиентов)

| Страница | Проверено | Найдено | Починено | Осталось |
|----------|-----------|---------|----------|----------|
| **5mb2-главная** | ✅ | 🔔 гостю, «Избранное», 2 E2E-новости, 5 фейк-отзывов, Cube Lab не в featured | ✅ бейдж, «Игры студии», E2E удалены, отзывы удалены, Cube Lab (dev) в блоке | «ИИ для сайта», «Подробнее →» Neon Racer |
| 5mb2-каталог | ✅ | нет CTA у dev/soon на `/games/game/:slug` | CTA «Следить за разработкой»/«Узнать первым» + якорь #releases | — |
| 5mb2-релизы | ✅ | нет lead-описания; сырой `<%- it.body.slice %>` ломал разметку (3 записи + home.ejs) | lead добавлен; excerpt через strip-HTML + trim (как в blog.ejs) | — |
| 5mb2-блог | ✅ | нет lead; нет пустого состояния при 0 новостей | lead + пустое состояние; 5 статей 200, blog-post ок | — |
| 5mb2-о студии | ✅ | дубль «Контакты» (в БД + в шаблоне), нет lead | «Контакты» убраны из html в БД; форма отзыва e2e-тест 2 passed | — |
| 5mb2-оферта | ✅ | дата публикации = today (менялась ежедневно) | `legal.publishedAt` из config/env (фиксированная) | — |
| 5mb2-terms | ✅ | дата = today | фиксированная | — |
| 5mb2-privacy | ✅ | дата = today | фиксированная | — |
| 5mb2-credits | ✅ | дата = today | фиксированная | — |
| 5mb2-requisites | ✅ | дата = today | фиксированная; реквизиты подставлены (ИНН 522402377462, банк) | — |
| NeoBrain-главная | ✅ | `/neobrain/tariffs` → 404 (правильно `/plans`) | e2e: якорь `#how-it-works`, FAQ, мобильный 375px; 3 JSON-LD; 10 CTA | — |
| NeoBrain-тарифы | ✅ | «Войти и оплатить» на `/login` без возврата; `auth.js` жёстко на `/cabinet` | `?next=` в 2 CTA + поддержка `next` в `auth.js` (с защитой от open redirect); калькулятор и Product-JSON-LD проверены | — |
| NeoBrain-кабинет | ⏳ | — | — | — |
| NeoBrain-проекты | ⏳ | — | — | — |
| NeoBrain-интеграции | ⏳ | — | — | — |
| NeoBrain-услуги | ✅ | lead начинался с пустой строки | whitespace убран; 3/3 e2e (FAQ-аккордеон `.faq-item` + форма `#leadForm` + mobile) | — |
| NeoBrain-seo-tools | ✅ | — | **Комплексный SEO-аудит одной кнопкой** (20+ параметров + оценка 0–100), 4 ручных инструмента свёрнуты в аккордеон; 2/2 e2e (валидный URL → дашборд, невалидный → понятная ошибка) | — |
| NeoBrain-agent | ✅ | — | 200, h1+lead, ссылки 200/302 | — |
| NeoBrain-deploy | ✅ | — | 200, h1+lead, ссылки 200/302 | — |
| NeoBrain-examples | ✅ | — | 200, h1+lead, ссылки 200/302 | — |
| NeoBrain-faq | ✅ | — | 200, h1+lead, ссылки 200/302 | — |
| NeoBrain-about | ✅ | — | 200, h1+lead, ссылки 200/302 | — |
| NeoBrain-guides/first-apk | ✅ | — | 200, h1+lead, ссылки 200/302 | — |
| NeoBrain-юр | ✅ | дата = today (тот же баг, что в 5mb2) | `legal.publishedAt` в 4 шаблонах; 5/5 e2e (4 страницы + mobile); `undefined` — только `typeof ym` | — |
| NeoBrain-блог | ✅ | — | 10 постов, JSON-LD ItemList×10 + BlogPosting; 2/2 e2e (переход в пост, mobile) | — |
| NeoBrain-learn | ✅ | — | 20 курсов + 75 уроков с content; 4 JSON-LD; 3/3 e2e (урок+prev/next, 20 курсов, mobile) | — |

---

## 📅 История сессий

### 2026-10-28 — Мониторинг очередей
- `/api/admin/queues`: waiting/active/failed/delayed по 4 очередям + последние ошибки деплоя.
- Админка «Мониторинг VPS»: блок очередей, обновление раз в 10 секунд.
- `/health/deploy` теперь отдаёт counts очереди.
- Сторож: waiting ≥ 10 или старейшая > 10 мин → VK-алерт (троттлинг 30 мин).
- Проверено: health отдаёт очередь, админка показывает «0 ждёт / failed 1» и причину упавшего деплоя.

### 2026-10-28 — Справочный центр /help
- 11 статей по 4 разделам: старт, сайты/хостинг, оплата/документы, безопасность; поиск по заголовкам и описаниям, страницы статей, «Читайте также».
- Ссылки из футера («Справочный центр») и из кабинета («Помощь»), страницы в sitemap (индексируются).
- Проверено: /help 200, статья 200, поиск «домен» оставляет 1 карточку, статья содержит инструкцию по A-записи.

### 2026-10-28 — Тестовая копия сайта
- API `/api/projects/:id/staging`: статус, создание снимка (`<id>-stage`), публикация (замена live + передеплой).
- В кабинете блок «Тестовая копия»: «Создать копию» → ссылка `/p/<id>-stage/` → «Опубликовать».
- Проверено: копия создаётся, превью отдаёт 200, публикация заменяет live и оставляет его доступным.

### 2026-10-28 — SSL-перевыпуск и алерты 5xx
- Кнопка «Перевыпустить SSL» в модалке домена: API ставит `action=reissue_ssl` в meta, cron `process-pending-domains` делает `certbot renew --force-renewal` и возвращает статус.
- Алерт админу (VK) при 5xx с троттлингом 5 минут на тип ошибки — через Redis SET NX + notify.sendAdminAlert.
- Проверено: кнопка есть, при отсутствии домена отдаёт понятное «домен ещё не настроен»; cron подхватывает скрипт каждую минуту.

### 2026-10-28 — Реквизиты, НПД и авто-бэкап
- Реквизиты: Сундуков В. А., ИНН 522402377462; опубликованы рабочий email hello@neobrain.site и телефон +7 996 018-37-43; добавлено «НДС не облагается (НПД)» на странице реквизитов и в футере. Тёмные хардкоды страницы заменены на переменные темы.
- `.env`: LEGAL_EMAIL/LEGAL_PHONE, OWNER_EMAIL/ADMIN_EMAIL → hello@neobrain.site; секреты не тронуты.
- Авто-бэкап перед деплоем (deploy/deploy-zip/deploy-local) — проверено: после deploy-local появился второй бэкап.

### 2026-10-28 — Бэкапы сайта в UI
- `GET/POST /api/projects/:id/backups`, `POST .../backups/:name/restore`: tar.gz в `<sitesRoot>/.backups/<projectId>`, хранение 7 дней, восстановление заменяет папку сайта и передеплоит, если сайт опубликован.
- На странице сайта — блок «Бэкапы»: создать, список с датой/размером, восстановить с подтверждением.
- Проверено на реальном проекте: бэкап создан (1 КБ), восстановлен, файл на месте; ошибок нет.

### 2026-10-28 — Жизненный цикл тарифа хостинга
- Баннер в кабинете, если тариф истекает ≤ 7 дней: «Тариф «Профи» истекает через 3 дн.» + «Продлить».
- Уведомление в колокольчике об окончании тарифа.
- `docs/TAXES.md`: НПД (4/6 %, лимит 2,4 млн, без НДС/взносов), что проверить в Robokassa (кто формирует чек, режим, возвраты) и какие данные нужны для оферты/реквизитов.

### 2026-10-28 — Проверка домена и SSL
- API `GET /api/projects/:id/domain-status`: A-запись (dns.resolve4), совпадение с `SERVER_IP`, HTTPS/SSL (HEAD с таймаутом).
- В модалке домена — кнопка «Проверить домен и SSL» с человеческим результатом. Проверено на draft-сайте: DNS → 77.91.94.29, HTTPS → self-signed (SSL ещё не выпущен) — ровно то, что нужно показывать клиенту.

### 2026-10-28 — Хостинг-биллинг и лимиты
- Тарифы хостинга оплачиваются через Robokassa: **Профи 490 ₽ / Агентство 1 490 ₽** на 30 дней (продукты `hosting_starter`/`hosting_agency`), активируют подписку и лимиты.
- Лимиты сайтов: **Старт 1 · Профи 5 · Агентство 25**; при превышении — 403 с понятным текстом. Проверено: на free-тарифе второй сайт не создаётся.
- Кабинет: блок «Хостинг» показывает реальный тариф, лимит и дату окончания; на тарифах — кнопки оплаты.

### 2026-10-28 — Создание сайта в одном окне
- Модалка «Новый сайт»: три режима — **Сделать с ИИ** (переход в онбординг), **Загрузить ZIP** (создаёт проект и сразу открывает выбор архива), **Из GitHub** (repo/domain/type).
- Проверено переключение режимов: ИИ-панель видна, форма показывается для ZIP/Git, поля Git скрываются для ZIP; ошибок нет.
- 🧹 Заодно: цифры статистики больше не показываются при выборке <100 (медиана), калькулятор — формула; GA на 5mb2; кнопка «Опубликовать» в IDE.

### 2026-10-27 — GA на 5mb2, честная статистика, публикация из IDE
- **GA4 для 5mb2** (`G-9ZMXY6PZTE`) подключён по той же схеме: после согласия на cookies, отдельный consent-ключ. Проверено: на neobrain грузится G-J8TP6DKHX7, на 5mb2 — G-9ZMXY6PZTE.
- **Убрали цифры «с потолка»:** калькулятор на /plans показывает сумму только при выборке ≥ 100 задач (медиана за 30 дней), иначе — формулу «токены × 1.5». Из баланса убрано «хватит на N правок» (было из выдуманных 70 ₽). Средняя 0.05 ₽ больше не показывается как «месячный расход».
- **Публикация из IDE:** кнопка «Опубликовать» в шапке чата — проверяет проект, вызывает `/publish`, пишет результат в чат (draft → live).

### 2026-10-27 — GA4, гибкое пополнение, реальный калькулятор
- **Google Analytics 4** (`G-J8TP6DKHX7`) подключён на neobrain: грузится только после согласия на cookies, домены добавлены в CSP. Проверено: `gtag` активен, `collect` уходит.
- **Пополнение любой суммой** (100–50 000 ₽), 1:1 на баланс, без бонусов и подписок. В модалке — поле суммы и быстрые кнопки; бэкенд `balance_topup` принимает любую сумму.
- **Калькулятор на /plans — по реальным данным:** средняя стоимость задачи из `TokenLog` за 30 дней (наценка 1.5 уже в `costRub`). Убраны выдуманные 2 ₽ и подписки; страница теперь «токены по факту + фикс-хостинг».
- Проверено: средняя 0.05 ₽/задача (по фактическим списаниям), калькулятор считает от неё; подписок на странице нет.

### 2026-10-27 — Этап A: онбординг и включённый ИИ
- **ИИ был выключен в UI:** в `chat.js` стоял жёсткий блок «ИИ временно недоступен» — баннер показывался, поле и кнопка отключались. Убран; баланс/лимиты проверяет сервер. Проверено реальным запросом к DeepSeek: ответ пришёл, ошибок нет.
- **Онбординг 3 шага:** `/neobrain/onboarding` — выбор типа → название/описание → создание проекта → IDE с предзаполненной задачей (`?project=&prompt=`). Регистрация теперь ведёт в онбординг.
- **IDE принимает контекст:** `chat.js` читает `project` и `prompt` из URL, выбирает проект и подставляет задачу.
- Проверено end-to-end: регистрация → онбординг → «Кофейня Тест» → создание → IDE → ответ агента (без баннера, 0 ошибок).

### 2026-10-27 — Функциональность зафиксирована
- `docs/FUNCTIONAL_SPEC.md` — полный набор функций конечного продукта: роли, публичные страницы, онбординг, кабинет, IDE, SEO, биллинг, настройки, поддержка, команда, админка, сквозные функции, состояния и ошибки, интеграции, данные, порядок реализации.
- `docs/FEATURES.md` — матрица «есть / частично / нет» с приоритетами P0–P2.
- Решено: сначала функциональность (кнопки/окна), затем дизайн и полировка. Дизайн-основа — текущий app-shell (скриншоты 1–2) для кабинета и текущий лендинг (скриншот 3) для публичной части; на главную добавить блок «Примеры» из прототипа.

### 2026-10-27 — Финальная версия: прототип и спецификация
- Собрал **кликабельный прототип** конечного продукта (9 экранов): лендинг, прайс (агент/хостинг + калькулятор), онбординг, дашборд, IDE, «Мои сайты», страница хостинга сайта, биллинг, SEO, обучение. Живёт на `/static/neobrain/prototype/index.html` (noindex), проверен: 8 маршрутов, 0 ошибок, 0 горизонтального скролла на 390px.
- `docs/FINAL_PRODUCT.md` — спецификация финальной версии: роли, объекты данных, публичные и app-экраны, сценарии (первый сайт, правка, домен, SEO→фикс, оплата, агентство), админка, нефункциональные требования, чего не хватает, этапы и критерии запуска.
- Решение по оплате: **без подписок за задачи**, только баланс (токены × 1.5, пакеты с бонусом) + фикс-хостинг.

### 2026-10-27 — Поиск, уведомления, меню аккаунта, честные цифры
- **Поиск в топбаре не работал:** `input[readonly]` без обработчика. Сделан API `GET /api/search` (сайты, отчёты, история агента, разделы) и модалка ⌘K/Ctrl+K с клавиатурной навигацией.
- **Колокольчик и аватар были декоративными.** Добавлены `GET /api/notifications` (деплои + платежи) и меню аккаунта (настройки/баланс/тарифы/помощь/выход).
- **Убраны выдуманные данные:** «Студия / Pro», «ИИ-кредиты 5000» (= баланс × 12,4), KPI «Доступность 100%». Теперь реальный баланс ₽ и ссылка на пополнение.
- **Документы:** `docs/PRICING.md` (модель: токены × 1.5 + фикс-хостинг, тарифы и add-ons), `docs/UI_AUDIT.md` (что ещё мертво: публичный поиск, alert()-диалоги, админка).
- Проверено Playwright: поиск (⌘K, результаты), уведомления (5 событий), меню аватара, 0 ошибок в консоли.

### 2026-10-27 — Светлая тема, контраст и структура меню кабинета
- **Причина «нечитаемого» кабинета:** «premium»-правила в `style.css` жёстко задавали тёмные фоны сайдбара/шапки (`rgba(10,10,15,.6)`, `rgba(20,20,25,.85)`) с `!important`, а тема по умолчанию днём — `nb-light`. Тёмный текст на тёмном фоне давал контраст 1.1–2.5:1 (пункты меню почти не видны).
- **Фикс:** theme-aware оверрайды для `.app-sidebar/.app-topbar/header/.site-nav`, таблиц тарифов, бейджей и панелей IDE; `--danger` для инлайновых ошибок; активное состояние переключателя тарифов. Итог аудита: dashboard — 0 нарушений контраста, projects — только градиентная кнопка (ложное), plans/chat — остались градиенты.
- **Меню кабинета перестроено:** Платформа (Обзор / ИИ-агент / Мои сайты) · Сайт (Хостинг / Аналитика) · Инструменты (SEO-аудит / Отчёты / Обучение / Интеграции) · Аккаунт (Баланс и тариф / Тарифы / Настройки / Помощь) · Админка свёрнута и только для admin. Хлебные крошки — «Сайты / Все сайты».
- **Проверка ссылок:** 71 внутренняя ссылка с ключевых страниц — битых нет.
- **Документ:** `docs/SITE_STRUCTURE.md` — целевая карта URL, навигация, редиректы, монетизация (токены × наценка, фикс-хостинг, add-ons), этапы P0–P4.

### 2026-10-27 — UI-полировка мобилки и IDE
- **Ripple ломал позиционирование:** `.ripple { position: relative !important }` навешивался на все кнопки, из-за чего крестик drawer'а и кнопка «вниз» в чате уезжали за экран. Теперь ripple не ставится на `position:absolute/fixed` (и на известные кнопки-иконки).
- **`[data-tooltip] { position: relative !important }`** перебивал `position:absolute` у `.scroll-bottom-btn` — кнопка «вниз» была на x=-177. Для позиционированных кнопок правило исключено.
- **Таблица тарифов:** `.plans-table-wrap` на мобиле резался `overflow:hidden !important` — правая колонка была недоступна. Теперь `overflow-x:auto`, таблица скроллится.
- **Мелочи:** крестик drawer'а 40×40; `<h1>` на странице входа (a11y); подпись проекта в IDE 12px; превью «Кофейни Утро» локальное (внешний Unsplash с сервера недоступен и вешал `networkidle`).
- Кэш: `style.css?v=42`, `ui.js?v=4`, `app-shell.css?v=3`.

### 2026-10-27 — Изоляция проверок Learn в worker + ротация Redis
- **Проверки Python вынесены в worker.** Очередь `learn-check`: web кладёт `{code}`,
  worker запускает `docker run --network none --memory 128m --cpus 0.5 --user nobody`
  и возвращает `{status, stdout, stderr}`. `runChecks` стал async и принимает
  `pythonRunner`; при недоступности очереди — локальный fallback, чтобы урок не падал.
  Проверено: ответ 0.6–0.7 с, `while True` — таймаут 6.5 с, контейнеры/каталоги не остаются.
- **REDIS_PASSWORD ротирован.** `project/deploy/rotate-redis.sh`: бэкап env →
  новый пароль → пересоздание redis → переподключение к `neobrain_swarm_enc`
  с алиасом `redis` → redeploy → проверки. Нюанс: compose подключает redis только
  к `deploy_ai-net`, без алиаса в swarm web/worker получают `ENOTFOUND redis`.
  После переподключения понадобился рестарт web (старый ioredis не переехал).
- **Проверено:** Jest 95/95; login 200; `/` 200; worker `learn-check` 629 мс;
  в логах web/worker/gateway — 0 `NOAUTH/ENOTFOUND`.
- `docs/RUNBOOK.md` дополнен процедурой ротации и ловушкой с сетью.

### 2026-10-27 — Порядок: лендинг на `/`, вход, IDE, документация
- **Вход/регистрация не работали вообще:** `splash.ejs` подключал только `auth.js`, а `nbFetch/tmrGoal/safeYmGoal` живут в `common.js` → submit падал в `catch` с «Сервер недоступен». Добавлен `common.js`, проверено: `POST /api/auth/login` → 200, редирект в кабинет.
- **Главная:** `/` теперь лендинг (`home.ejs`), вход/регистрация — `/neobrain/login` (splash-шаблон, noindex); `/neobrain` → 301 `/`; `/neobrain/ai-agent` → `/`.
- **IDE схлопывался в 2px:** у внешнего `main.container` оставался `transform` от `pageFadeIn` → он становился containing block для `position:fixed`, и `.ide-layout` считался от 56px. Убрал transform из keyframes, добавил страховку в `chat.ejs`, заменил вложенный `<main class="ide-main">` на `<div>`. Теперь 1440×900: layout 68..900, высота 832, панели 400/280/1fr.
- **Мелочи:** кнопка «История» больше не обрезается (100×32 вместо 32×32); убран второй `#top-loading-bar` из `ui.js`; `?v=` для style.css/ui.js поднят до 40/2.
- **Деплой:** `docker stack deploy` не пересоздаёт задачи при том же теге — в `redeploy-neobrain.sh` и `deploy-stack.sh` добавлен `docker service update --force`.
- **Документация наведена в порядок:** `docs/README.md` — единая точка входа; добавлены `RUNBOOK.md` (деплой/откат/инциденты/ротация), `PRODUCT.md` (видение), `UI.md` (правила вёрстки), обновлён `CURRENT_STATE.md`; устаревшее (STATUS.md, FRONTEND_REPORT, CONTENT_*, 5MB2-план, BUSINESS_ROADMAP, ARCHITECTURE_VISION, PRODUCT_OVERVIEW) перенесено в `docs/archive/`; корневой `README.md` переписан.
- **Проверено:** Jest 95/95; `/` 200 (862 слова, H1, canonical `/`), `/neobrain` 301, `/neobrain/login` 200 с `#loginForm` и `common.js`; 5mb2 200, 404 — 404; логи без ошибок.

### 2026-10-27 — Прод-инцидент: пустые креды БД/Redis + зависание проверок Learn
- **Симптом:** `5mb2.ru` и `/games/*` → 500; в логах `User was denied access on the database`, `NOAUTH Authentication required`, `ReferenceError: games is not defined` на 404.
- **Причина 1:** `docker stack deploy` запускали без экспорта `project/.env` → `${POSTGRES_USER}/${POSTGRES_PASSWORD}/${REDIS_PASSWORD}` подставились пустыми, сервисы перезапустились с `postgresql://:@db...`.
- **Фикс 1:** `project/deploy/redeploy-neobrain.sh` — построчно грузит `.env`, fail-closed на пустые креды, затем `docker stack deploy`. В `docker-stack.yml` те же переменные теперь `${...:?...}`: деплой без env падает с ошибкой, а не подставляет пустые креды. Стек передеплоен, 5mb2 → 200.
- **Причина 2:** `learnChecks` (фикс C17) запускал `docker run -i` из web-контейнера, где нет docker.sock → все `python_stdout` падали; а там, где docker есть, `spawnSync` зависал на таймауте (контейнер держал унаследованный пайп) — `while True` вешал HTTP-запрос.
- **Фикс 2:** `learnChecks.js` — `-i` + detached-запуск с `docker wait` и `docker rm -f`; fallback на локальный `python3` с ulimit/пустым env, когда docker недоступен.
- **Причина 3:** `games/404.ejs` использовал `games` без `typeof` (500 при недоступном каталоге) и содержал битую карту HTML-энтити в `esc()` (`'''` → SyntaxError, поиск на 404 не работал).
- **Проверено:** Jest 95/95; `/games/nonexistent` → 404 с каталогом; python-проверка (успех/таймаут) в контейнере; ключевые страницы 200.

### 2026-10-24 — Рефакторинг роутов (модульная структура) — ФИНАЛ
- **Что было:** `routes/neobrain.js` = 625 строк, всё в одном файле (pages + 9 групп API).
- **Что стало:** 11 модулей в `routes/neobrain-routes/` + главный = 52 строки (только подключения).
- **Модули:**
  - `_shared.js` — общие импорты, middleware, хелперы
  - `pages.js` — все router.get (31 страница)
  - `api-onboarding.js` (2 роута)
  - `api-auth.js` (12: email × 7 + VK × 2 + Yandex × 3)
  - `api-github.js` (10: OAuth + repos + push)
  - `api-games.js` (2: leaderboard)
  - `api-projects.js` (24: CRUD + deploy + files + domain)
  - `api-agent.js` (9: compress + quote + run + stream + settings + tasks + templates)
  - `api-seo.js` (6: quick-check + audit + meta + reports + pdf + tasks)
  - `api-integrations.js` (7: keys + audit/deploy/fix/status)
  - `api-learn.js` (6: courses + check + mentor + progress + profile)
  - `api-misc.js` (11: leads + reviews + reports + subscription + payments + support + faq + track)
- **Фикс `audit-all.py`:** `ROUTE_GET` теперь видит `(router|pages|api)` + все методы. Иначе аудит не находил роуты после переименования `router` → `pages`.
- **Багфикс по пути:** `GATEWAY_AUTH_TOKEN` в gateway через Docker Secrets (quote не работал — теперь 200).
- **Проверка:** 45/45 → 200 (19 публичных + 6 защищённых + 16 API + 5mb2 4/4 + 1 redirect).
- **Экспорт:** `{ pages, api }` — `app.js` не менялся (обратная совместимость).

### 2026-10-23 — «Первый сайт готов!» (celebration)
- **Миграция:** `users.firstSiteCelebrated` (Boolean, default false). Ставится при **закрытии** модалки (не при показе — если юзер закроет вкладку, поздравление покажется ещё раз).
- **API:** `GET /api/onboarding/status` (shouldCelebrate, site), `POST /api/onboarding/celebrate-first-site` (идемпотентно).
- **UI:** модалка в `cabinet.ejs`: 🎉 Поздравляем + URL сайта + «Открыть» + «Скопировать».
- **Условие показа:** projectCount >= 1 + есть live-проект + `!firstSiteCelebrated`.
- **e2e:** `e2e/tests/neobrain-celebration.spec.ts` — 1 passed: показалась, «Скопировать» не закрывает, клик по фону закрывает, reload — не появляется.
- **Решение по UX:** флаг ставится **только при закрытии** (клик по фону / кнопки), не при показе. Это правильно: если юзер не увидел — увидит в следующий раз.

### 2026-10-23 — UX-онбординг (v1)
- **Кабинет `/neobrain/cabinet`:** для нового юзера (0 проектов) — **onboarding hero** с 3 шагами (Опишите → Агент напишет → Опубликуйте) + 2 CTA («🤖 Открыть ИИ-агента», «Примеры»). Для опытного — быстрые CTA сверху («Продолжить в ИИ-агенте», «Мои сайты (N)»).
- **`/neobrain/projects`:** пустое состояние — большое карточка с emoji 🚀, CTA «Создать первый сайт» (ведёт в чат) вместо одной строки текста.
- **Сервер:** `projectCount` в render cabinet + projects (`prisma.project.count`).
- **e2e:** `e2e/tests/neobrain-onboarding.spec.ts` — 2 passed (новый юзер → hero+пустое, demo → CTA).
- **Чат:** уже был хороший welcome (3 шага, шаблоны, контекстные подсказки) — не трогали.

### 2026-10-22 — Аудит критических сценариев (OAuth + Robokassa)
- **VK ID OAuth:**
  - SDK `@vkid/sdk@2.6.8` загружается с unpkg (200)
  - Кнопка «Войти с VK ID» рендерится (12 элементов в `#vkIdContainer`)
  - Клик → popup `id.vk.ru/auth?app_id=54726102&code_challenge=...` (полный PKCE flow)
- **Yandex OAuth:**
  - `/api/yandex/auth-url` → 200 с валидным URL
  - Клик → `passport.yandex.ru` → `oauth.yandex.ru` с правильным `client_id` и `redirect_uri`
- **Robokassa (боевой режим, ROBOKASSA_TEST_MODE=0):**
  - `/api/payments/checkout` → 200, `paymentUrl` на `auth.robokassa.ru` с валидной подписью
  - Симулирован вебхук `Result URL` с правильной MD5-подписью → **200 OK10031** (формат, который Robokassa ожидает)
  - `fulfillPayment` отработал: `payment.status` → `succeeded`, `subscription.status` → `active`, `plan=starter`, `expiresAt` +30 дней
  - VK-алерт админу отправлен (лог)
  - **Тестовые данные откачены:** demo → inactive/free, платежи 10029-10031 удалены
- **Порядок роутов в app.js:** `adminRoutes` теперь ПЕРЕД `neobrain.api`, чтобы `/api/admin/*` не перехватывались общим API.
- **Админка подписок:** показывает «Robokassa: боевой режим», блок «Последние платежи», ручная выдача помечена как fallback.

**Вывод:** все критические сценарии для реальных клиентов работают end-to-end. Продакшен готов к приёму клиентов.

### 2026-10-22 — Восстановление env-переменных в stack.yml
- **Найден и исправлен баг:** при генерации `docker-stack.yml` были **пропущены** 12 переменных из `.env`: `YANDEX_*` (8), `ROBOKASSA_PASSWORD1/2`, `VK_SERVICE_ACCESS_KEY`, `VK_SERVICE_ACCESS_KEY`.
- **Последствия (до фикса):** пропала кнопка «Войти через Яндекс», не рендерилась Яндекс.Метрика и верификация Вебмастера, **Robokassa не могла сформировать подпись** (платежи не работали).
- **Фикс:** все 12 переменных добавлены в `environment:` сервиса `web` в `docker-stack.yml`.
- **Проверено после деплоя:**
  - YANDEX_* → 8/8 в контейнере, кнопка на `/login`, Метрика рендерится, Вебмастер-верификация на месте.
  - ROBOKASSA_PASSWORD1/2 → 2/2 в контейнере, `/api/payments/checkout` → 200, `paymentUrl` с валидной подписью (`InvId=10030`, `OutSum=490.00`).
  - VK_SERVICE_ACCESS_KEY → в контейнере.
  - `/neobrain` → 200, `/health` → 200.
- **Урок:** при добавлении переменных в `.env` — **всегда** проверять `grep "K ключ" docker-stack.yml`, что она там. Иначе — тихий регресс (приложение работает, но фича отключена).

### 2026-10-22 — Preview deployments (Draft → Published)
- **Новая UX-парадигма:** деплой ≠ публикация. Каждый деплой создаёт черновик (`published=false`), доступный по `/p/<id>/` (preview). Публикация (кнопка) создаёт поддомен `<slug>.neobrain.site`.
- **Миграция БД:** `projects.published` (Boolean, default false) + `publishedAt` (DateTime). Существующие live → published=true (backward compat).
- **API:** `POST /api/projects/:id/publish`, `POST /api/projects/:id/unpublish` — оба через очередь `deploy` с `action: "publish"/"unpublish"`.
- **Worker:**
  - Деплой больше не вызывает `autoProvisionSubdomain` — это делает только publish
  - Добавлены action-хендлеры `publish` (published=true + реанимация поддомена) и `unpublish` (published=false + disabled)
  - `deactivateSubdomain` — ставит meta `disabled` (cron отключает)
  - `autoProvisionSubdomain` — реанимация: `suspended/disabled/error → pending`
- **Cron `process-pending-domains.sh`:** обработка `disabled` → удаляет симлинк nginx, ставит `suspended`.
- **UI:**
  - Бейдж `badge-draft` (📝 Черновик) для live+!published
  - Кнопки «📢 Опубликовать» / «Снять с публикации»
  - Для черновика — «👁 Открыть черновик» (/p/<id>/); для published — «🚀 Открыть сайт» (поддомен)
  - Cache busting: `projects.js?v=7`, `style.css?v=37`
- **Проверено end-to-end:** unpublish → meta `disabled` → publish → meta `pending` → cron (60 сек) → meta `live` → поддомен 200.
- **Деплой:** `deploy.sh` с `docker service update --force` для web/gateway/worker (Swarm не видит обновление `:latest` без registry).

### 2026-10-22 — 152-ФЗ: уведомление в РКН подано
- **Уведомление об обработке ПДн** подано через портал Роскомнадзора с использованием ЕСИА.
- **Регистрационный номер:** 100470887
- **Ключ:** 30163092
- **Что указано:** Самозанятый Сундуков В.А., обработка для продвижения услуг и исполнения договора, категории ПДн (ФИО, email, телефон, метрики), меры защиты (TLS, bcrypt, Docker Secrets, бэкапы), отсутствие трансграничной передачи.
- **Технически закрыто ранее:** галочки `consent` на 4 формах + логирование `consent_given` в `audit_events`.
- **Итог:** Полное соответствие 152-ФЗ. Юридический фундамент для работы с реальными клиентами заложен.

### 2026-10-22 — 152-ФЗ: согласие на ПДн (технически закрыт)
- **5 форм получили галочку consent:**
  - `/neobrain/login` (регистрация NeoBrain)
  - `/games/register` (регистрация 5mb2)
  - `/neobrain/uslugi` — заявка + отзыв
  - `/games/about` — отзыв
- **4 zod-схемы:** `consent: z.preprocess(v => v===true||v==='on'||v==='true'||v==='1', z.literal(true))` — принимает JSON-bool и HTML-«on»
- **4 контроллера** — логирование `audit.recordAsync({kind:"security", action:"consent_given", details:{source, policy_url}})` с IP/UA/timestamp
- **Клиентский JS:** `auth.js` и `games/register.ejs` шлют `consent: f.consent.checked`; `lead-mini.js`/`reviews.js` — через `FormData` (автоматически)
- **Проверено:**
  - Без consent → **400** на всех 4 формах
  - С consent → **200/201** (регистрация, games, заявка, отзыв)
  - В `audit_events` все 4 источника: `register` (2), `register_game` (1), `lead` (1), `review` (1)
- **deploy.sh:** `docker service update --force` для web/gateway/worker — лечит проблему «Swarm не видит обновление локального образа без registry»
- **Осталось:** уведомление в РКН (юридическое, вручную).

### 2026-10-22 — Autolock + backup-тест (безопасность закрыта)
- **Swarm autolock:** включён, ключ ротирован (старый был скомпрометирован в чате → новый сгенерирован, сохранён владельцем в менеджере паролей).
- **Backup-тест (восстановление из бэкапа):**
  - Изолированный Postgres 16-alpine на `--network none`, восстановление из `db_20261022-040001.sql.gz`
  - Все 35+ таблиц создались, данные прочитались
  - Сравнение с прод 1:1: `users`=26, `projects`=4, `games`=4, `agent_tasks`=4, `subscriptions`=2, `email_logs`=69, `game_releases`=10
  - Платёжные таблицы: `payments`, `game_payments`, `game_wallet_transactions`
  - Cleanup: контейнер + данные удалены, прод не тронут (200/200)
- **3 уровня бэкапов работают:** локально (3:00 + 4:00), R2 (4:00), catchup (каждые 30 мин)
- **Итог по безопасности:** Docker Secrets + encrypted overlay (IPSec) + autolock + проверенный backup → **можно запускать реальных клиентов**.
- **Осталось:** 152-ФЗ / РКН (юридическое), worker isolation (P1).

### 2026-10-22 — Encrypted overlay + autolock prep
- **Encrypted overlay network:** `neobrain_swarm` → `neobrain_swarm_enc` с `--opt encrypted` (IPSec между контейнерами)
  - Все 5 контейнеров (db, redis, web, gateway, worker) в новой сети
  - Старая сеть отключена и удалена
  - Трафик к БД/Redis теперь зашифрован даже если кто-то перехватит на уровне overlay
- **Проверено:** HTTPS 4/4, логин demo 200, health 200 обоих доменов

### 2026-10-22 — Docker Secrets (первая тройка)
- **Принцип:** «Код не должен знать, откуда данные — только что они есть». Архитектура через контракты.
- **Хелпер `secrets.js`** (web + worker): `readSecret(name)` — читает `/run/secrets/<lower>`, fallback на `process.env`. Код приложения **не меняется**, меняется только источник.
- **3 секрета перенесены из env в Docker Secrets:**
  - `session_secret` (было `SESSION_SECRET`) — от него зависит аутентификация
  - `gateway_auth_token` (было `GATEWAY_AUTH_TOKEN`) — доступ к LLM-шлюзу
  - `smtp_pass` (было `SMTP_PASS`) — пароль почтового сервиса
- **Изменено:** `config.js`, `mailer.js`, `worker/src/index.js` → `readSecret()`.
- **`docker-stack.yml`:** секреты в `secrets:` (external), из `environment:` убраны.
- **Проверено:**
  - `/run/secrets/` — 3 файла (tmpfs, read-only)
  - `docker inspect` env — **секретов НЕТ** ✅
  - Логин demo → 200 (SESSION_SECRET работает)
  - Email → `sent: true` (SMTP_PASS работает)
  - HTTPS: 3/3 страницы → 200
- **Что осталось в env (P1):** `DATABASE_URL`, `REDIS_URL` — Prisma/Redis читают напрямую, переписывать рискованно. Плюс API-ключи (DEEPSEEK/ANTHROPIC/GITHUB/VK/ROBOKASSA) — следующий этап.

### 2026-10-22 — Docker Swarm миграция (zero-downtime деплой)
- **Стек переведён с docker-compose на Docker Swarm:**
  - 3 сервиса: `neobrain_web`, `neobrain_gateway`, `neobrain_worker` (1/1 healthy)
  - db/redis остались в compose (с данными), подключены к overlay-сети `neobrain_swarm` с алиасами `db`/`redis`
- **`docker-stack.yml`** (217 строк): все env-переменные явно (Swarm игнорирует `env_file:`), volumes external, `deploy.update_config` с `order: start-first` + `failure_action: rollback`
- **`deploy.sh`** переписан на Swarm:
  - Безопасная загрузка `.env` (без source — пробелы/скобки не ломают)
  - `git pull` + `docker build` + `docker stack deploy`
  - Ожидание 1/1 + smoke-test
  - Флаг `--rollback` для отката
- **`proxy_next_upstream`** в nginx (upstream для 8080+8081 backup)
- **Staging-тест rolling update:** 60/60 запросов вернули 200 во время update — zero-downtime подтверждён
- **iptables:** 8080 закрыт от внешнего мира (`DOCKER-USER` chain), доступ только с localhost
- **`docker swarm init`** уже был выполнен ранее (нода `localhost`, Leader)

### 2026-10-22 — Почта: отправка + приём
- **SMTP.BZ:** работает (тест доставлен). Welcome/reset/nudge/upsell — все уходят.
- **Cloudflare Email Routing:** настроен для `neobrain.site` и `5mb2.ru`. Правила: `hello@*` → `slavasundukov887@gmail.com`. MX и SPF-записи добавлены (SPF объединён с SMTP.BZ).
- **Код:** `notify.js` переведён на VK (Telegram убран). `authController` — красивый шаблон для Reset Password через `shell()`. `taskNotifyController` — лог очищен от Telegram.

### 2026-10-21 — SEO-аудит одной кнопкой
- **UX-редизайн `/neobrain/seo-tools`:** вместо 8 карточек — 1 инпут + 1 кнопка + дашборд. Остальные инструменты (UTM, ИИ-мета, OG) свёрнуты в аккордеон «Дополнительные инструменты»
- **Бэкенд `seoPageAudit.js`:** 5 → **20+ параметров** + `evaluate()` с оценкой 0–100 по 5 категориям (meta, headings, social, content, tech) + robots.txt + sitemap.xml
- **API `quick-check`:** возвращает `score`, `grade` («отлично» / «хорошо» / «средне» / «плохо»), `categories`, `counts` (ok/warn/error)
- **Дашборд:** круговая оценка (цвет по порогу), 5 карточек категорий с прогресс-барами, список проблем (❌ критичные / ⚠️ предупреждения), «🎉 Серьёзных проблем не найдено» если всё ок
- **Фикс:** на недоступный URL — «❌ Не удалось проверить сайт» с понятной причиной, а не «🎉 отлично»
- **e2e** (`e2e/tests/neobrain-seo-audit.spec.ts`): 2 passed — валидный (5mb2 → 90/100, 5 категорий) + невалидный (понятная ошибка)
- **Кэш:** ключи `cache:seo-quickcheck:*` в Redis DB 1
- **Метрики:** 5mb2 каталог → **90/100** «отлично»; neobrain.site → **95/100** «отлично»

### 2026-10-21 — NeoBrain прочие публичные + регрессия
- **6 доп. публичных NeoBrain:** `/agent`, `/deploy`, `/examples`, `/faq`, `/about`, `/guides/first-apk` — 200, title+h1+lead, ссылки 200/302
- **Полная регрессия:** 5mb2 (19 страниц) + NeoBrain (28) — все 200/301/302, битых нет
- **e2e полный прогон:** **63 passed / 11 skipped** (5.8 мин). Было 31/4 до сессии → +32 теста, +9 скипов (защищённые: chat/panel/payment/register)
- **Итог сессии:** 5mb2 каталог, CTA dev/soon, releases (excerpt-баг), blog, about, 5 юр. (дата), NeoBrain главная, тарифы (+next), услуги, seo-tools, learn, blog, 4 юр., 6 доп.
- **Открытые задачи:** `proxy_next_upstream` (502 при rebuild), защищённые e2e с реальным аккаунтом, `/neobrain/chat` deep e2e

### 2026-10-21 — NeoBrain юр. страницы
- **4 юр. страницы** (`/neobrain/{oferta,privacy,refund,requisites}`): 200, 62–404 слова, реквизиты подставлены (ФИО, НПД, ИНН, банк)
- **Тот же баг, что в 5mb2:** `<%= new Date().toLocaleDateString('ru-RU') %>` — дата публикации менялась ежедневно. Заменено на `legal.publishedAt` (уже был в `config.js` после 5mb2-фикса)
- **e2e** (`e2e/tests/neobrain-legal.spec.ts`): 5 passed — 4 страницы (h1 + >200 симв. + дата `21.10.2026` + нет `undefined`) + mobile 375px
- **`undefined` в тексте:** 0. Единственное вхождение — `typeof ym !== "undefined"` (защита Яндекс.Метрики)

### 2026-10-21 — NeoBrain блог
- **`/neobrain/blog`:** 10 постов, все 200, JSON-LD ItemList на 10, lead, h1
- **Пост** (`kak-ya-delal-i-deployal-okean-2048`): h1 + 4 h2, 231 слово, JSON-LD **BlogPosting** + BreadcrumbList + Organization
- **e2e** (`e2e/tests/neobrain-blog.spec.ts`): 2 passed — переход в пост (>500 симв.), mobile 375px
- **Уборка:** удалены 3 временных теста `_tmp_plans*.spec.ts` (не коммитились)

### 2026-10-21 — NeoBrain learn
- **`/neobrain/learn`:** 135 КБ, 9 h2, 4 JSON-LD (Organization + ItemList + BreadcrumbList + FAQPage), 20 курсов
- **`/neobrain/learn/:course`:** описание курса + список уроков (245–357 симв. — норма для course-страницы)
- **`/neobrain/learn/:course/:lesson`:** 75 уроков в БД, **все 75 с `content`** (проверено). Пример: `python-start/hello-print` — 1048 симв. markdown → HTML, prev/next работают
- **e2e** (`e2e/tests/neobrain-learn.spec.ts`): 3 passed — урок + контент + prev/next, 3 случайных курса из 20 → 200, mobile 375px
- **Данные:** `neobrain/scripts/data/learn-curriculum.json` (20 курсов × ~4 урока) → seed `seed-learn-curriculum.js` → таблицы `courses`/`lessons`

### 2026-10-21 — NeoBrain seo-tools
- **`/neobrain/seo-tools`:** 93 КБ, 9 h2, 8 h3, 3 JSON-LD, 4 инструмента:
  - 🔍 быстрая проверка URL → `/api/seo/quick-check` (публичный, CSRF)
  - 📋 пакетный аудит → `/api/seo/audit` (requireAuth)
  - 📈 мета-теги + OG + ИИ → `/api/seo/meta` (requireAuth + balance)
  - 🔗 UTM-генератор (клиентский)
- **e2e** (`e2e/tests/neobrain-seotools.spec.ts`): 3 passed — быстрая проверка URL выдаёт результат, UTM собирается (`utm_source=vk`), mobile 375px без overflow
- **Проверка:** прямой curl → 403 CSRF (корректно, форма шлёт токен через `nbFetch`)

### 2026-10-21 — NeoBrain услуги
- **`/neobrain/uslugi`:** 92 КБ, 6 h2, 10 h3 (5 услуг + 4 шага + заявка), 3 JSON-LD (Organization + BreadcrumbList + FAQPage), FAQ на 5 вопросов
- **3 формы:** `#reviewForm` (отзыв), `#leadForm` (заявка: name/contact/service/message), `#supportForm` (виджет)
- **Фикс:** lead начинался с пустой строки — убран whitespace в шаблоне
- **e2e** (`e2e/tests/neobrain-uslugi.spec.ts`): 3 passed — FAQ-аккордеон на `.faq-item` (не на селекторе из шапки), поля формы заявки, mobile 375px без overflow
- **Заметка:** `.faq-item` был уже на /neobrain/plans, здесь та же разметка — тест закрывает оба

### 2026-10-21 — NeoBrain тарифы
- **`/neobrain/plans`:** 3 тарифа (Free/Starter/Pro), калькулятор с range-слайдером, 26 plan-элементов, 2/2 e2e (desktop+mobile, overflow 0)
- **Product JSON-LD:** AggregateOffer (0–1490₽, 3 оффера, availability) — валиден
- **Найден и исправлен UX-баг:** «Войти и оплатить» вёл на `/neobrain/login` без return-url, `auth.js` жёстко редиректил на `/cabinet` → после логина пользователь терял контекст оплаты
- **Патч:** `plans.ejs` — 2 CTA получили `?next=/neobrain/plans`; `auth.js` — поддержка `?next=` с проверкой `/^\/neobrain\/[a-z0-9/_.-]*$/` (open redirect `//evil.com` → `/cabinet`)
- **e2e:** `e2e/tests/neobrain-plans.spec.ts` — 2 passed (next-редирект + защита от open redirect через мок API)
- **Калькулятор:** 60 → Starter (≈120₽ токены), 500 → Pro (≈1000₽) — расчёт корректный

### 2026-10-21 — NeoBrain главная
- **`/neobrain`:** 8 h2, 3 JSON-LD (Organization + FAQPage + SoftwareApplication), 10 CTA, canonical/OG/desc, 86 КБ
- **e2e** (`e2e/tests/neobrain-home.spec.ts`): 2 passed — якорь `#how-it-works` + FAQ-аккордеон + мобильный 375px (нет overflow)
- **Исправление в WORKLOG:** `/neobrain/tariffs` → 404, правильно — `/neobrain/plans`. Также `/neobrain/seo` защищённая (302), не публичная
- **Карта NeoBrain:** публичные — `/neobrain`, `/plans`, `/agent`, `/about`, `/blog`, `/blog/*`, `/deploy`, `/examples`, `/faq`, `/seo-tools`, `/uslugi`, `/learn`, `/guides/first-apk`, `/login`, юр (`/oferta`/`/privacy`/`/refund`/`/requisites`); защищённые (302) — `/cabinet`, `/projects`, `/integrations`, `/seo`; `/chat` — публичный

### 2026-10-21 — 5mb2 юр. страницы
- **5 юр. страниц** (`/games/{oferta,terms,privacy,credits,requisites}`): все 200, объём 183–642 слова, h3-разделы, перелинковка 5/5
- **Найден и исправлен баг:** `<%= new Date().toLocaleDateString('ru-RU') %>` — дата публикации менялась каждый день. Заменено на `legal.publishedAt` из config/env (`LEGAL_PUBLISHED_AT=21.10.2026`)
- **Подстановки проверены:** `LEGAL_FULL_NAME/STATUS/INN/BANK_*` подставляются, «undefined» в контенте нет (только `typeof ym !== "undefined"` — защита Яндекс.Метрики, ложное срабатывание)
- **Перелинковка:** все 5 страниц ссылаются друг на друга (footer), `/games/cabinet → 302` (требует логина — норма)

### 2026-10-21 — 5mb2-о студии + e2e формы отзыва
- **`/games/about`:** дубль «Контакты» — в БД `pages_static.html` уже был `<h2>Контакты</h2>`, шаблон добавлял свой (правильный, со ссылками). Убрали из html в БД, шаблон = обёртка
- **API отзывов:** `/api/reviews?source=games` → 200, пустое состояние рендерится
- **e2e формы отзыва** (`e2e/tests/review-form.spec.ts`): 2 passed — пустое состояние + успешная отправка (honeypot, reset полей). Тестовый отзыв удалён из БД
- **Пункт 7 WORKLOG** («e2e формы отзыва») закрыт

### 2026-10-21 — 5mb2-блог
- **5mb2-блог (`/games/blog`):** 5 news, все 200; blog-post (h1, breadcrumbs, share, prose) рендерится
- **Lead** добавлен в `blog.ejs` + пустое состояние при 0 новостей

### 2026-10-21 — 5mb2-релизы + фикс excerpt
- **5mb2-релизы (`/games/releases`):** 3 release (патчей пока 0 — ожидаемо), 0 битых ссылок, статусы 200
- **Найден и исправлен баг excerpt:** `releases.ejs` (×2) и `home.ejs` (×1) использовали `<%- it.body.slice(0,140) %>` — сырой HTML, обрезанный по середине тега → `<p><p>`, `<ul><li>...` без закрытия. Заменено на `String(it.body||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,160)` (паттерн уже был в `blog.ejs`)
- **Lead добавлен** в `releases.ejs` (h1 → h2 без вводного текста плохо для SEO)
- **Разделение:** releases=3, blog=5 news, updates=9 (все) — WORKLOG «9 записей» относилось к updates
- **Замечание:** `/games → /` — осознанный 301 (`app.js:321`), главная 5mb2 на корне
- **Деплой:** rebuild `neobrain-web`, grep в контейнере, curl 9 страниц — все 200 (после momentary 502 во время rebuild)

### 2026-10-21 — 5mb2-каталог + CTA для dev/soon
- **5mb2-каталог:** проверен E2E (`/games/catalog`) — 4 игры, фильтры (all/released/dev/soon) кликаются, счётчик «Всего игр: N» с плюрализацией, JSON-LD (Organization + BreadcrumbList + ItemList×4), все 4 ссылки на игры отдают 200
- **5mb2-game:** исправлен UX-тупик на `/games/game/:slug` — у `dev` (Cube Lab) и `soon` (Neon Racer) не было CTA. Добавлены «Следить за разработкой →» / «Узнать первым →» на якорь `#releases` + «Все релизы», плюс fallback для `released` без `playUrl`
- **Деплой:** rebuild `neobrain-web`, grep в контейнере, curl-проверка cube-lab / neon-racer / ocean-2048

### 2026-10-21 — Основная работа
- **5mb2-главная:** бейдж 🔔 скрыт для гостя, «Избранное» → «Игры студии», Cube Lab добавлен (featured=true, лимит 10), E2E-новости + 5 фейк-отзывов удалены
- **Бэкапы:** offsite в Cloudflare R2 (3 уровня)
- **Юр. документы:** создана оферта 5mb2, обновлены NeoBrain
- **Онбординг:** 3 шага в чате + контекстная подсказка
- **Метрики:** `visits.py` + `DeployLog` → API → UI
- **5mb2-главная:** бейдж 🔔, «Избранное» → «Игры студии», чистка E2E-новостей и фейк-отзывов
- **Тесты:** `content-audit` (31 страница, 0 проблемных), `pages-audit`, `content-dump`
- **Инфраструктура:** SMTP.BZ (порты открыты, домен на модерации)

### 2026-10-20 — Dynamic + Runtime
- Phase 4-7: Python, `run_command`, sub-agent Reviewer, runtime-оркестрация, monitoring
- Robokassa end-to-end, healthcheck, metrics, circuit breaker

### 2026-10-19 — Старт
- Phase 1-3: static/dynamic fork, `deployDynamicContainer`, поддомены + SSL
