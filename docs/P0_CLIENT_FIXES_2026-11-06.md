# P0 — исправления по клиентскому аудиту

Дата: 2026-11-06  
Режим: локальная проверка на тестовой БД, затем прод.

## 1. Что исправлено

### 1.1. Справка для гостя

- `help.ejs` и `help-article.ejs` теперь всегда используют `_layout: 'app'`;
- `help.ejs` подключает app-footer;
- исчезла причина, по которой `.nb-help-*` рендерились без `app-v2.css`;
- гигантский SVG поиска больше не растягивается.

**Было:** [help-1440.png](client-audit-2026-11-06/shots/help-1440.png)  
**Стало:** [p0-help-1440.png](client-audit-2026-11-06/shots/p0-help-1440.png)  
**Мобильный:** [p0-help-390.png](client-audit-2026-11-06/shots/p0-help-390.png)

### 1.2. Ложное «100 ₽ на баланс»

Убрано из:

- `home.ejs`;
- `pages.js` — meta главной и тарифов;
- `onboardingMail.js` — welcome и nudge;
- meta-описаний.

Решение: **не начислять 100 ₽**, оставить честные **3 бесплатные попытки**.
Если позже решим реально давать 100 ₽ — это отдельное изменение биллинга и
текстов, не в этом P0.

### 1.3. Формула цены

`plans.ejs`: «токены × 50 %» → **«токены × 1.5 (наценка +50 %)»**.

### 1.4. «3 запроса без регистрации»

`agent.ejs`: убрано «без регистрации»; теперь **3 попытки после входа**.

### 1.5. Мёртвый переключатель темы на публичке

- на публичных marketing-страницах (home, plans, agent, learn, blog
  landing и т.п.) переключатель **скрыт**;
  *(upd. P3, 2026-11-06: uslugi больше нет — страница удалена, 301 на seo-tools;)*
- в app-shell (help, blog/examples/faq, кабинет) остаются **Auto / Dark / Light**;
- Auto по-прежнему днём light, ночью dark; Dark — дефолт.

### 1.6. Возврат цели после входа

- `requireAuth` добавляет `?next=<originalUrl>`;
- `auth.js` принимает безопасный `/neobrain/*` с query и возвращает туда;
- проверено: `/neobrain/ide?new=1` → login → **тот же IDE с query**.

## 2. Проверки

- Jest: **406/406**;
- `node --check`: `middleware/auth.js`, `public/neobrain/js/auth.js`;
- `/help` 360/390/768/1440: app-shell, 0 больших SVG, 0 ошибок, нет overflow;
- marketing pages: 0 theme-dot; app pages: 3 theme-dot;
- `/neobrain/ide` гость → `/neobrain/login?next=%2Fneobrain%2Fide`;
- после входа → `/neobrain/ide`; с query → `/neobrain/ide?new=1`;
- копирайт: 0 вхождений «100 ₽ на баланс», «× 50 %», «3 запроса без регистрации»;
- meta главной/тарифов/агента обновлены.

## 3. Прод

- release `ba8164ea`, deploy success;
- 4 сервиса `1/1`, `/health` 200;
- `/help` 200: app-shell, 0 больших SVG, 0 console errors, 1440/390 без overflow;
- `/help` и `/help/first-project` — app-shell;
- `/neobrain/plans` — 0 theme-dot, светлая;
- `/neobrain/ide` гость → `302 /neobrain/login?next=%2Fneobrain%2Fide`;
- home: нет «100 ₽ на баланс», есть «3 бесплатные попытки»;
- agent: нет «без регистрации», есть «3 попытки после входа»;
- plans: нет «× 50 %», есть «× 1.5».

## 4. Что не входит в P0

- единая оболочка blog/examples/faq/help;
- 75 дублей H1;
- examples 404;
- интеграции/отчёты/команда в меню;
- LCP и tap-targets.

Это следующие этапы из [CLIENT_AUDIT_2026-11-06.md](CLIENT_AUDIT_2026-11-06.md).
