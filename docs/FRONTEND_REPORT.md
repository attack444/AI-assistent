# Отчёт по фронтенду — экосистема «AI-assistent»

Дата: 16.08.2026 (Europe/Moscow)
Объём: живая проверка + ревью кода обоих фронтенд-слоёв

---

## 0. Обновление от 16.08.2026 — применённые исправления

Все найденные при ревью проблемы **исправлены и задеплоены**:
коммит `962759f55`, деплой `deploy-neobrain-web` + `deploy-web` (2026-08-16).

- ✅ **`projects.js`** — `p.name`/`p.repoUrl`/`p.domain`/`p.deployUrl`/`p.lastError` обёрнуты в `escapeHtml()` (подтверждено: 7 вхождений `escapeHtml` в файле).
- ✅ **`seo.js`** и **`seo-tools.js`** — URL/title/issues и UTM-ссылка `out`/`d.error` обёрнуты в `escapeHtml()`.
- ✅ **Панель `/console`** — текст «HTTPS позже» заменён на «HTTPS уже активен».
- ✅ **`Sidebar.tsx`** — футер актуализирован под два слоя (AI Helper + NeoBrain, 2 домена).
- ✅ **`SitesPanel.tsx`** — старые GitHub-ссылки актуализированы, добавлены hints.
- ⏳ **Не сделано (отдельная задача):** выпил WP-слоя из панели (`WordpressSetup`, маршруты `/wp/*`, `ChatPanel wp_*` tools) — требует правки серверной логики, заведено отдельной задачей.

Живая проверка после деплоя: `neobrain.site/` → 200, `5mb2.ru/` → 200, `/console` → 200.

---

## 1. Живая проверка страниц (VPS, реальные домены)

Проверено скриптом `/tmp/check_frontend.sh` (репозиторий `/opt/ai-helper`).

| URL | HTTP | Title | Примечание |
|---|---|---|---|
| `https://neobrain.site/` | 200 | NeoBrain — AI для деплоя и SEO | `http://` → 301 на https |
| `https://neobrain.site/console` | 200 | AI Helper — панель сервера | `/console/` → 308 на `/console` |
| `https://5mb2.ru/` | 200 | 5MB2 GAMES — инди-студия | `http://` → 301 на https |
| `https://neobrain.site/neobrain/admin` | 200 | (админка, требует вход) | — |
| `https://neobrain.site/api/payments/status` | 200 | JSON | жив |
| `https://5mb2.ru/payment/result` | 404 | — | **ожидаемо**: такого пути не существует; Result URL Робокассы живёт на `neobrain.site/api/payments/robokassa/result` |

Доп. проверка маршрутов NeoBrain (16.08.2026) — публичные пути живут под префиксом `/neobrain`, верхний уровень `/uslugi` `/plans` `/chat` законно отдаёт 404:

| URL | HTTP |
|---|---|
| `https://neobrain.site/neobrain` | 200 |
| `https://neobrain.site/neobrain/uslugi` | 200 |
| `https://neobrain.site/neobrain/plans` | 200 |
| `https://neobrain.site/neobrain/chat` | 200 |
| `https://neobrain.site/games/catalog` | 200 |

**Вывод: публичная часть и панель полностью рабочие, редиректы https и basePath корректны.**

---

## 2. Ревью кода — панель AI Helper (`project/web`, Next.js, basePath `/console`)

Файлы скопированы в `D:\server-fixes\panel-review` (26 файлов). Прочитаны полностью:
`next.config.ts`, `lib/basePath.ts`, `lib/api.ts` (782 строки), `app/layout.tsx`, `app/page.tsx`,
`app/(panel)/layout.tsx`, `app/login/page.tsx`, `components/AuthGate.tsx`, `Sidebar.tsx`,
`ThemeSwitch.tsx`, `overview`, `health`, `FileManager.tsx`, `SitesPanel.tsx`,
`lib/studio-api.ts`, `StudioWorkspace.tsx`.

### Оценка: отличное качество
- Типизированный код, нет `TODO`/`console.log`.
- `lib/api.ts`: единый `request<T>()`, авторедирект на `/console/login` при 401,
  chunked-upload (4 МБ, 3 ретрая), SSE `streamChat()` — корректно.
- `next.config.ts`: `output: "standalone"`, `basePath`, rewrite `/api/*` → Python API на `:8502`.

### Найденные проблемы (некритичные, косметические/долг)
1. ✅ **Исправлено.** Устаревший текст в `app/page.tsx` — hero-блок упоминал «HTTPS позже»; заменён на «HTTPS уже активен» (HTTPS давно активен).
2. ✅ **Исправлено.** Устаревший футер в `components/Sidebar.tsx` — актуализирован под два слоя (AI Helper + NeoBrain, 2 домена).
3. ⏳ **Осталось.** **WordPress-пласт**: `components/WordpressSetup.tsx` + маршруты `/wp/*` (всего ~29 упоминаний WP) — WP выведен из активного стека, инструментарий остался. Выпил заведён отдельной задачей (затрагивает серверную логику).
4. ✅ **Исправлено.** Старые ссылки на GitHub-скрипты в `components/SitesPanel.tsx` (`fix-5mb2-http.sh`, `install-ssl-5mb2.sh` — WP удалён, SSL установлен) — актуализированы, добавлены hints.

---

## 3. Ревью кода — публичный слой NeoBrain (`neobrain/services/web`, Express + EJS)

Файлы скопированы в `D:\server-fixes\neobrain-review` (61 файл). Прочитаны полностью:
`common.js`, `payment.js`, `auth.js`, `chat.js`, `seo-tools.js`, `seo.js`, `reviews.js`,
`projects.js`, `learn-home.js`, `learn-workspace.js`, `support-widget.js`, `diff-render.js`,
`admin/cms.js`, `admin/billing.js` и представления `head.ejs`, `plans.ejs`, `payment-result.ejs`,
`uslugi.ejs`.

### Оценка: чисто и продуманно
- `common.js` `nbFetch()` — CSRF double-submit (`X-CSRF-Token` из cookie `csrf`), `escapeHtml()`.
- `payment.js` → `/api/payments/checkout` → редирект на URL Робокассы; `plans.ejs` кнопки
  `data-pay-product="subscription_starter|pro"` — **flow оплаты согласован с настроенной Робокассой**.
- `diff-render.js`, `support-widget.js`, `learn-workspace.js` — экранирование соблюдено
  (`escapeHtml`/`textContent`/`srcdoc`).
- `admin/cms.js` — slug заморожен при редактировании, CSRF на multipart-загрузках, `escapeHtml` в списках.
- Нет `TODO`/`FIXME`/`console.log`; нет `http://` (все ссылки `https://`); нет WP/старых GitHub-скриптов.
- Grep по всему слою: hardcoded IP `80.78.248.195` не найден.

### Найденные проблемы — неэкранированные вставки в `innerHTML` (✅ ИСПРАВЛЕНЫ 16.08.2026)
**Приоритет: низкий/средний** (в основном self-XSS, т.к. данные вводит сам владелец аккаунта).
Все три места обёрнуты в `escapeHtml()` (helper из `common.js`), изменения задеплоены:

1. ✅ **`js/projects.js` (строки 22–27, 37)** — в карточку проекта в `innerHTML` попадали
   `p.name`, `p.repoUrl`, `p.domain`, `p.deployUrl`, `p.lastError` **без `escapeHtml()`**.
   Это был единственный файл, где пользовательские поля не экранировались. Сейчас 7 вхождений `escapeHtml` — экранированы все поля.
2. ✅ **`js/seo.js` (строки 21–22)** — результаты аудита: `r.url`, `r.title`, `r.issues` — обёрнуты в `escapeHtml()`.
3. ✅ **`js/seo-tools.js` (строка 93)** — UTM-ссылка `out` в `innerHTML`; строка 21 — `d.error` — обёрнуты в `escapeHtml()`.

Остальной код (`chat.js`, `reviews.js`, `cms.js`, `learn-workspace.js`) экранирует корректно.

---

## 4. Итоговая сводка

| Слой | Живой статус | Качество кода | Что починить |
|---|---|---|---|
| Панель AI Helper (`/console`) | 200, всё работает | высокое | WP-пласт (отдельная задача) |
| NeoBrain (`neobrain.site`, `5mb2.ru`) | 200, всё работает | высокое | — (innerHTML исправлен) |
| Оплата (Робокасса) | flow согласован | — | ждёт активации мерчанта (запрос отправлен) |

### Предлагаемые действия (статус)
1. ✅ **Сделано.** В `projects.js` `p.name`/`p.repoUrl`/`p.domain`/`p.deployUrl`/`p.lastError`
   заменены на `escapeHtml(...)` (helper в `common.js`).
2. ✅ **Сделано.** В `seo.js` и `seo-tools.js` URL/title/issues обёрнуты в `escapeHtml`.
3. ✅ **Частично.** В панели убраны «HTTPS позже» (→ «HTTPS уже активен»), актуализирован футер
   `Sidebar.tsx`, добавлены hints в `SitesPanel.tsx`.
4. ⏳ **Осталось (отдельная задача).** Вычистить WP-слой из панели (`WordpressSetup` + `/wp/*`
   API + `ChatPanel wp_*` tools) — затрагивает серверную логику, не входит в этот фронтенд-фикс.

---

## 5. UI-UX: полировка публичных страниц под конверсию (16.08.2026)

Направление выбрано на СТОП-ТОЧКЕ; аудит (6 пунктов) и внедрение завершены, изменения
задеплоены (rebuild `neobrain-web`) и проверены. Все правки — только копирайт/CTA/навигация/
формы в EJS + CSS, серверная логика не затронута (9 файлов).

Внедрённые правки:

1. **NeoBrain главная** (`views/neobrain/home.ejs`) — новый H1 + лид «Старт бесплатный: 100 ₽ на
   баланс, платите только за действие», CTA-ряд (`Начать бесплатно` / `Как это работает` /
   `Тарифы`), демо-блок чата `.hero-demo`, блок «Как это работает» (3 шага, `#how-it-works`),
   полоса доверия `.trust-strip` (100 ₽ / 0 ₽ / 1 аккаунт / 2 мин).
2. **Услуги** (`views/neobrain/uslugi.ejs`) — блок «Как мы работаем» (4 шага: заявка → бриф и
   фикс-цена → работа по плану → отчёт по метрикам); усилен текст формы заявки (оферта,
   фикс-цена до старта, без «топ-1 за неделю» и без магии).
3. **Тарифы** (`views/neobrain/plans.ejs`) — упрощён лид, пояснение вынесено в `.hint`, добавлен
   блок «Какой тариф выбрать» (Free/Starter/Pro) + ссылки на `/neobrain/chat` и `/neobrain/faq`.
4. **SEO-аудит** (`views/neobrain/seo.ejs`) — внизу `.cta-panel` «Нужен полный аудит и
   продвижение под ключ?» → `/neobrain/uslugi` + `#lead-form`.
5. **Навигация** (`views/partials/head.ejs`) — меню NeoBrain расширено до 6 пунктов, SEO-раздел
   свёрнут в выпадающее меню `.seo-menu` (Продвижение под ключ / SEO-инструменты / Пакетный
   аудит) с подсветкой активного раздела.
6. **5mb2 каталог** (`views/games/catalog.ejs`) — фильтр-чипы по статусу `.filter-chip`
   (Все / вышло / в разработке / скоро) + JS-фильтр; CTA-блок `.game-cta` (О студии / VK).
   Аналогичный CTA добавлен на `views/games/home.ejs`.

CSS: `public/neobrain/css/style.css` — новые классы `.hero-demo`, `.how-block/.how-grid/.how-step`,
`.trust-strip`, `.cta-panel`, `.seo-menu` (+ мобильные оверрайды на 880px);
`public/games/css/style.css` — `.filter-row/.filter-chip`, `.game-cta`.

Проверка после деплоя (скрипты `/tmp/verify_uiux.sh` + `/tmp/verify_nav.sh`):

- контейнер `neobrain-web` Up;
- `/neobrain`, `/neobrain/uslugi`, `/neobrain/plans`, `/neobrain/seo-tools`, `/neobrain/faq`,
  `/neobrain/chat`, `/neobrain/learn`, `/games`, `/games/catalog`, `/games/about` → 200;
- `/neobrain/seo`, `/neobrain/projects` → 302 на `/neobrain/login` (защищённые страницы панели —
  ожидаемо, не поломка);
- контент-маркеры на месте: home `hero-demo/how-it-works/trust-strip` (4), catalog
  `catalogFilters/game-cta` (3), plans `seo-menu` (2), новые CSS-классы в обоих стилях (17 / 6).

---

## 6. UI-UX этап 2: навигация, полноценный футер, анимации, тема по времени суток (16.08.2026)

Этап 2 выполнен по запросу владельца: «сделай удобнее меню, полноценный футер, добавь больше
оформления и анимаций; из 3 тем NeoBrain 2 были похожими — заменить одну на тему по времени суток».
Изменения **задеплоены** (9 файлов, scp → rebuild `neobrain-web` через deploy compose)
и проверены скриптом `/tmp/verify_uiux2.sh` — **PASS=10 FAIL=0**.

### 6.1. Навигация (удобнее меню) — `views/partials/head.ejs`
- Ссылки обоих меню получили **эмодзи-иконки**: games = 🏠/🎮/🚀/📰/📦/🏢,
  neobrain = 🏠/🤖/🚀/🔍 (SEO)/💎/🎓; для выравнивания иконок `display:inline-flex;gap:6px`
  (обоим CSS).
- Для NeoBrain добавлена **CTA-кнопка «Начать бесплатно»** (`.btn-cta`, только для неавторизованных)
  перед ссылкой «Вход» — ведёт на `/neobrain/plans`.

### 6.2. Полноценный футер — `views/partials/foot.ejs`
- Однорядный `.footer` заменён на **многосекционный** `.footer-grid` + `.footer-bottom`:
  - колонка бренда (`.footer-logo`, `.footer-desc`, `.footer-social` VK/e-mail);
  - 4 колонки ссылок: **games** — «Игры / Студия / Экосистема / Документы»;
    **neobrain** — «Продукт / SEO / Компания / Документы»;
  - нижняя строка `.footer-bottom`: © 2026, ООО 5MB2, ИНН, телефон, e-mail, ссылки на политику.
- Адаптив: на мобильных колонки сворачиваются (CSS в обоих стилях).

### 6.3. Оформление блоков + анимации (AI-деплой)
- **Reveal-on-scroll**: `data-reveal` на ключевых блоках `home.ejs` (`.hero-demo`, `.cards`,
  `#how-it-works`, `.trust-strip`), `plans.ejs`, `uslugi.ejs`, `seo.ejs` (2× карточки, `.cta-panel`);
  включается IntersectionObserver в `common.js` (класс `js` на `<html>` ставит `head.ejs`;
  без JS — контент просто виден, деградация безопасна).
- **Анимации** (neobrain `style.css`): градиент H1 `@keyframes gradientShift`, «плавающая»
  демонстрация чата `@keyframes floatY`, мигающий курсор у `.demo-msg.ai::after`, hover-свечение
  карточек/шагов/доверия, анимированный градиент `.btn-cta`.
- **Анимации** (games `style.css`): блик на кнопках `.btn::after` (`shine`), пульс активного
  фильтра `.filter-chip.active` (`chipPulse`), усиленное hover-свечение карточек.
- `@media (prefers-reduced-motion: reduce)` отключает декоративные анимации для пользователей
  с настройкой снижения движения.

### 6.4. Тема по времени суток (замена похожей темы)
- NeoBrain: набор `default / nb-dark / nb-violet` (2 тёмные, похожие) заменён на
  **`auto / dark / light`** (CSS-атрибуты `nb-dark`/`nb-light`, `:root` = `nb-dark`).
- `auto` = по часам клиента: 07:00–20:00 → светлая, иначе тёмная; в `common.js` — тикер каждые
  60 с (переключение день/ночь без перезагрузки, только для `auto`).
- Миграция старых cookie: `default`/`nb-violet` → `auto`, `nb-light` → `light`, `nb-dark` → `dark`;
  cookie `nb_theme_<site>` (365 дней). Games не тронуты (`default/synth/crt`).
- Правило `[data-theme="nb-violet"]` из `style.css` **удалено** (проверка в 6.6 подтверждает).

### 6.5. Файлы (все — в `/opt/ai-helper/neobrain/services/web/src/`, затем rebuild)
`public/neobrain/js/common.js` · `public/neobrain/css/style.css` · `public/games/css/style.css` ·
`views/partials/head.ejs` · `views/partials/foot.ejs` · `views/neobrain/{home,plans,uslugi,seo}.ejs`

### 6.6. Проверка после деплоя (`/tmp/verify_uiux2.sh`)
- контейнер `neobrain-web` Up; страницы `/neobrain`, `/neobrain/plans`, `/neobrain/uslugi`,
  `/neobrain/seo-tools`, `/games`, `/games/catalog` → 200;
- контент-маркеры: `data-reveal` на 4 страницах NeoBrain, `footer-grid` на обоих сайтах,
  `btn-cta` и эмодзи в навигации — найдены;
- CSS neobrain: `js [data-reveal]`, `footer-grid`, `gradientShift`, `floatY`, `btn-cta` — найдены;
  `[data-theme="nb-violet"]` правило — **отсутствует** (удалено корректно);
- CSS games: `footer-grid`, `shine`, `chipPulse` — найдены;
- JS `common.js`: `Авто (день/ночь)`, `isDaytime`, `resolveTheme`, `initReveal`, `data-reveal` — найдены;
- Итог: **PASS=10 FAIL=0**.

---

## 7. UI-UX этап 3: аудит живых страниц и план улучшений (16.08.2026)

Живой аудит (curl по реальным доменам) + чтение шаблонов EJS. Собраны данные по 7 URL:
`neobrain.site/`, `/neobrain/uslugi`, `/neobrain/plans`, `/neobrain/chat`, `/neobrain/seo-tools`,
`5mb2.ru/`, `/games/catalog`. Все страницы отдают 200; этапы 1–2 внедрены корректно
(тема по времени суток, футер, reveal, SEO-меню, фильтр каталога). Ниже — находки этапа 3
с приоритетами (все правки — только EJS/JS/CSS, кроме отмеченных «backend»).

### 7.1. Находки

| # | Приоритет | Где | Находка |
|---|-----------|-----|---------|
| 1 | **P0** | `partials/head.ejs`, `home.ejs`, `partials/foot.ejs`, `plans.ejs` | **CTA «Начать бесплатно» ведёт в разные места**: шапка и футер → `/neobrain/plans`, hero и Free-карточка → `/neobrain/login`. Один и тот же текст — разные действия, воронка размывается |
| 2 | **P0** | `neobrain/home.ejs` | **Слабая структура заголовков**: на главной только 1 `<h2>` («Как это работает»); секции `.cards` и `.trust-strip` без секционных заголовков — хуже для SEO/доступности |
| 3 | **P0** | `games/404.ejs` + fallback-роут | **404 на 5mb2.ru рисуется в neobrain-теме** («На главную» → `/neobrain`) вместо студийной (проверено: `5mb2.ru/catalog` → 404 с брендингом NeoBrain) |
| 4 | **P0** | `games/catalog.ejs` | Нет счётчика игр и заметного «пустого» состояния; фильтр работает, но не показывает количество |
| 5 | **P1** | `neobrain/chat.ejs` | Страница-продажа агента **заканчивается сразу после виджета** — нет блока «как это работает» и CTA на тарифы ниже, упущенная конверсия |
| 6 | **P1** | `neobrain/uslugi.ejs` | Нет **FAQ-блока** (сроки, что входит, «если не выйдет») — возражения не снимаются перед формой заявки |
| 7 | **P2** | `seo.ejs` + backend `api.py` | `/neobrain/seo` и пакетный аудит **требуют вход** (302 → login): внешний трафик теряется; нужен анонимный демо-аудит до N URL → CTA на регистрацию (backend) |
| 8 | — | `plans.ejs` + Робокасса | Кнопки оплаты `data-pay-product` есть, но **Робокасса ещё не активирована** — платёж сейчас не проходит (бизнес-блокер, не UI) |

### 7.2. План внедрения (по приоритету)

**P0 — быстрые фронтенд-фиксы (1 сессия):**
1. **Унифицировать CTA.** Главное действие «Начать бесплатно» → `/neobrain/login` (шапка, футер,
   hero, Free-карточка), отдельная ссылка «Тарифы» остаётся. Правим `head.ejs` (строка 167),
   `foot.ejs` (строка 77), `home.ejs` (строки 9–11), `plans.ejs` (строка 17).
2. **Заголовки главной.** Перед `.cards` добавить `<h2>Что умеет NeoBrain</h2>`, перед
   `.trust-strip` — `<h2>Почему нам доверяют</h2>` (иерархия H1→H2→H3, семантика для поисковиков).
3. **404 по домену.** В fallback-роуте `app.js` определять домен: `5mb2.ru` → `games/404.ejs`
   (site=`games`, ссылки на `/games/catalog` и VK), иначе neobrain-404.
4. **Каталог игр.** Счётчик «N игр» рядом с фильтрами + сообщение при 0 результатов.

**P1 — конверсионные блоки (1–2 сессии):**
5. **`chat.ejs`**: компактный блок «Как это работает» (опишите → увидьте цену → выложите на прод)
   + CTA-панель на `/neobrain/plans` (по образцу `.cta-panel` на `seo.ejs`).
6. **`uslugi.ejs`**: FAQ-аккордеон (`<details>`) перед формой заявки: сроки, что входит, что будет
   в отчёте, «если не выйдет — можно ли вернуть».

**P2 — отдельная задача (backend):**
7. Анонимный демо-аудит до 5 URL без входа → CTA «зарегистрируйтесь для полного отчёта».

**Вне scope UI:** активация Робокассы (ждём мерчанта), DNS на reg.ru, SMTP для заявок.

### 7.3. Статус
P0 (1–4) и P1 (5–6) — **внедрены и задеплоены** (16.08.2026, scp → rebuild `neobrain-web` через
deploy compose, 9 файлов). P2 (7) — отдельная задача (backend); Робокасса (8) — ждём активации мерчанта.

### 7.4. Внедрённые изменения (проверено `/tmp/verify_uiux3.sh`, PASS=11 FAIL=0)
1. **CTA унифицирован** → `/neobrain/login`: шапка `head.ejs` и футер `foot.ejs` (hero и Free-карточка
   уже вели на login). «Тарифы» остались отдельной ссылкой.
2. **Заголовки главной**: перед `.cards` — `<h2 class="section-title">Что умеет NeoBrain</h2>`,
   перед `.trust-strip` — `<h2 class="section-title">Почему нам доверяют</h2>`;
   новое правило `.section-title` в `public/neobrain/css/style.css`.
3. **404 по домену**: fallback-роут `app.js` рендерит `games/404.ejs` для `5mb2.ru` и `/games*`,
   иначе `partials/404`; `games/404.ejs` обобщён («Такой страницы нет» + ссылки на главную и каталог).
4. **Каталог игр**: счётчик «Всего игр: N» (`#catalogCount`, с русской плюрализацией) + пустое
   состояние «Ничего не нашлось…» (`#catalogEmpty`) при 0 результатов фильтра.
5. **`chat.ejs`**: блок «Как это работает» (4 шага, `.how-block`) + CTA-панель «Упираетесь в дневной
   лимит?» (`.cta-panel` → `/neobrain/plans`) под виджетом.
6. **`uslugi.ejs`**: FAQ-аккордеон (5 вопросов, `<details class="faq-item">`) + Schema.org FAQPage
   (JSON-LD) перед формой заявки.

Проверка после деплоя: home/uslugi/chat/catalog/plans → 200 с контент-маркерами; `5mb2.ru` на битой
ссылке → 404 в игровой теме; `neobrain.site` на битой ссылке → 404 в SaaS-теме.

---

## 3. Обновление от 25.08.2026 — корневые игровые маршруты 5mb2.ru

**Найдено (живой проверкой):** на `5mb2.ru` игровые страницы отдавали 404 без префикса `/games`
(`/catalog`, `/releases`, `/blog`, `/about`, `/assets`, `/updates`, `/requisites`, `/game/:slug`),
хотя в `routes/games.js` они объявлены. Причина — в `app.js` для игрового хоста в корень передавался
только `gamesRoutes.handle()` (обработчик ОДНОЙ главной), а не весь роутер студии.

**Исправлено** (коммит-кандидат, деплой `neobrain-web` 2026-08-25):
- `app.js`: для игрового хоста (5mb2.*) монтируется **весь** `gamesRoutes` в корень (`app.use(...)`),
  не-игровые хосты продолжают на SaaS-главную; `/api/*`, `/neobrain/*`, `/games/*` и статика не затронуты.

**Проверка после деплоя (все 200, редиректы 301):**
| URL на 5mb2.ru | HTTP |
|---|---|
| `/`, `/catalog`, `/releases`, `/blog`, `/about`, `/assets`, `/updates`, `/requisites`, `/game/cube-lab` | 200 |
| `/gallery` → `/games/assets`, `/fun` → `/games/catalog` | 301 |
| `/api/*`, `/neobrain/*`, `/health`, `/static/*`, `/sitemap.xml`, `/robots.txt` | как раньше |
| 404 → `games/404` (игровая тема, футер «© 2026 5MB2 GAMES») | 404 |

**Регрессия neobrain.site — отсутствует:** `/`, `/neobrain*`, `/api/*`, `/games/*` → 200; `/catalog` → 404
(SaaS-хост не игровой); 404 → SaaS-тема.
