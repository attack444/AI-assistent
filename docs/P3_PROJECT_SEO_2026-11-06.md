# P3 — версии проекта, GitHub и автоматические SEO-проверки

Дата: 2026-11-06  
Статус: выпущено на прод.

## 1. История проекта в IDE

Добавлена кнопка «⟲ История» и модальное окно с двумя разделами.

### Версии

- список последних 30 коммитов: hash, сообщение, дата, текущая версия;
- выбор версии → diff относительно текущего HEAD;
- «Восстановить версию» с подтверждением;
- «Отменить последнюю правку» показывается только когда последний коммит
  создан агентом (`Agent:`).

API (уже существовавшие, теперь доступны из UI):

```
GET  /api/projects/:id/versions
GET  /api/projects/:id/diff?from=<hash>
POST /api/projects/:id/revert
POST /api/projects/:id/versions/:hash/restore
```

### Резервные копии

- список бэкапов с датой и размером;
- «Создать копию»;
- «Восстановить» с подтверждением.

```
GET  /api/projects/:id/backups
POST /api/projects/:id/backups
POST /api/projects/:id/backups/:name/restore
```

### Где открыть

- IDE → кнопка «История»;
- карточка проекта → меню ⋯ → «История»;
- прямой адрес: `/neobrain/ide?project=<id>&history=1`.

### Проверки

- 1366: модальное окно 940 px, 0 overflow;
- 390: 358 px, 0 overflow, вертикальная раскладка;
- история: 1 версия, `revert` скрыт — корректно;
- бэкапы: создание и список работают;
- 0 console errors.

Скриншоты:
[ide-history-1366.png](client-audit-2026-11-06/shots/ide-history-1366.png)  
[ide-history-390.png](client-audit-2026-11-06/shots/ide-history-390.png)

## 2. GitHub

На `/neobrain/integrations` добавлен блок GitHub:

- статус подключения;
- OAuth-кнопка, если настроен OAuth;
- подключение Personal Access Token;
- отключение;
- выбор проекта и существующего репозитория или создание нового;
- «Сохранить в GitHub» с результатом-ссылкой.

**Важно:** GitHub теперь используется только как экспорт/бэкап кода.
Из `pushProject` убран деплой:

- больше нет `addJob("deploy")`;
- проект не переводится в `deploying`;
- commit message и тексты не обещают хостинг/публикацию;
- OAuth-колбэк возвращает на `/neobrain/integrations`.

Скриншоты:
[integrations-github-1366.png](client-audit-2026-11-06/shots/integrations-github-1366.png)  
[integrations-github-390.png](client-audit-2026-11-06/shots/integrations-github-390.png)

## 3. SEO: ручной контур убран

Решение: **ручного SEO нет**, оставляем только автоматические проверки.

- `/neobrain/uslugi` и `/neobrain/uslugi/:slug` → **301** на `/neobrain/seo-tools`;
- из sitemap убраны 5 URL услуг;
- пункт меню «SEO с ИИ» → «SEO-проверки» (`/neobrain/seo-tools`);
- «Заказы» → **«Проверки»**;
- страница проверки: «Проверка …», «Все проверки»;
- таблица: «Проверка», «Стоимость»;
- на главной убрана форма заявки «получить аудит»; вместо неё — прямой
  переход в автоматический SEO-аудит;
- CTA «SEO под ключ» удалён;
- форма `/api/leads` больше не используется SEO-страницами (backend оставлен
  для истории/админки).

Проверки прода:

```text
/uslugi        → 301 /neobrain/seo-tools
/uslugi/audit  → 301 /neobrain/seo-tools
sitemap: 129 URL, 0 не-200, 0 title > 65
```

## 4. Тесты и прод

- Jest: **408/408**;
- CI: success;
- production release: `60a7a08d`;
- 4 сервиса `1/1`, `/health` 200.

## 5. Что осталось

- LCP главной (cookie-баннер) и long task 338 мс — согласовано отложить;
- billing/balance — следующий приоритет;
- ~~SEO-страницы с автоматическими проверками можно дополнительно почистить
  от legacy-шаблонов `uslugi*.ejs`~~ — **сделано 2026-11-06**: шаблоны
  `uslugi.ejs`/`uslugi-service.ejs` и `lead-mini.js` удалены, ссылки в
  админке/скриптах/доках поправлены, e2e переведены на редиректы
  (см. `e2e/tests/redirects.spec.ts`).
