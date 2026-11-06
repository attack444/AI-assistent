# P1 — SEO-страницы на app-shell

Дата: 2026-11-06  
Статус: **реализовано и проверено локально на тестовой БД**.

## 1. Что было

`/neobrain/seo/sites`, `/neobrain/seo/orders`, `/neobrain/seo/content` были
на старом светлом layout: без сайдбара и топбара, с `hero`, `card`, `btn`,
`--line/--ink/--input-bg` из legacy `style.css`. Внутри app это выглядело как
другой сайт.

До:
- [seo-sites.png](audit-local-2026-11-06/shots/seo-sites.png)
- [seo-orders.png](audit-local-2026-11-06/shots/seo-orders.png)

## 2. Что изменено

Только три EJS-шаблона; маршруты, контроллеры, запросы и API не менялись.

- `_layout: 'app'`, `currentPath: '/neobrain/seo'`;
- заголовки — `.nb-page-head` / `.nb-page-sub`;
- карточки — `.nb-card`, `.nb-card-head`, `.nb-card-body`;
- формы — `.nb-form-row`, `.nb-field`, `.nb-input`, `.nb-select`;
- таблица — `.nb-table`;
- кнопки — `.nb-btn`, `.nb-btn--ghost`, `.nb-btn--sm`;
- статусы — `.nb-badge`;
- пустые состояния — `.nb-table-empty`;
- сохранены все IDs, data-атрибуты и JS-сценарии.

В `seo-content.ejs` запрос сметы переведён с `fetch` на `nbFetch`, чтобы
POST `/api/seo/quote` шёл с CSRF-токеном, как остальные изменяющие запросы.
Логика расчёта, оплаты и результата не менялась.

Новый CSS не добавлялся.

## 3. Проверка после

- 3 страницы: **200**, `app-shell: true`, 0 console/pageerror, 0 ответов ≥400;
- 360 / 390 / 768 / 1440: горизонтального overflow нет;
- dark и light: корректные фон/карточки/таблица, 0 ошибок;
- сайты: пустое состояние и карточка сайта;
- заказы: пустое состояние и таблица с тестовой строкой;
- контент: пустое состояние и форма из 7 полей/2 селектов после подтверждения
  тестового сайта;
- Jest: **406/406**.

После:
- [seo-sites-data-nb-dark.png](audit-local-2026-11-06/shots/seo-sites-data-nb-dark.png)
- [seo-sites-data-nb-light.png](audit-local-2026-11-06/shots/seo-sites-data-nb-light.png)
- [seo-orders-data-nb-dark.png](audit-local-2026-11-06/shots/seo-orders-data-nb-dark.png)
- [seo-content-form-nb-dark.png](audit-local-2026-11-06/shots/seo-content-form-nb-dark.png)
- [seo-sites-mobile.png](audit-local-2026-11-06/shots/seo-sites-mobile.png)

## 4. Ограничения

- это миграция **layout**, а не редизайн данных;
- глобальный footer app-layout остаётся как у остальных app-страниц;
- мобильный drawer сайдбара — существующий `app-shell.js`, не менялся.
