# Матрица «функция → API → страница → статус» — 2026-11-06

Режим: **read-only аудит**. Прод-данные не трогали.  
Окружение: локальный сервер `127.0.0.1:3100`, тестовая БД, отдельный тестовый
аккаунт и один тестовый проект.  
Скриншоты/данные: [audit-local-2026-11-06/](audit-local-2026-11-06/).

## 1. Как проверяли

- 19 авторизованных страниц на 1440 px + ключевые на 390 px;
- обход 35 GET-маршрутов: **все 200**, 500/404 нет;
- `runtime.json`: консоль, ответы ≥400, overflow, размеры кнопок;
- статическая карта: `pages.js`, 165 API endpoints, 89 EJS-шаблонов;
- сверка с исходными макетами и `app-v2.css`.

Локальный LLM-gateway не поднят, поэтому реальный вызов агента/цены не
проверялся — это внешняя зависимость, не UI-баг.

## 2. Сводка

> **P0 исправлен 2026-11-06:** dark — default, light/тёмная тема приведены
> к единому контракту, IDE light больше не чёрный. Отчёт:
> [P0_THEME_2026-11-06.md](P0_THEME_2026-11-06.md).

- **19/19** страниц открываются, **0** 404/500; 35 GET-маршрутов — все 200;
- горизонтального overflow нет;
- **P0 (было):** light-тема разъезжалась. При `data-theme=nb-dark`:
  `body` оставался `rgb(245,245,247)`, topbar — `rgb(255,255,255)`,
  а `.app-shell`/`.app-content` уже `rgb(17,18,21)`. В IDE на light-теме
  редактор/превью/терминал становятся чёрными прямоугольниками;
- **P1 (исправлено):** приватные SEO-страницы (`/seo/sites`, `/seo/orders`,
  `/seo/content`) переведены на app-shell; отчёт —
  [P1_SEO_APP_SHELL_2026-11-06.md](P1_SEO_APP_SHELL_2026-11-06.md);
- **P1:** у проектов есть backend, но нет UI для версий/diff/revert, бэкапов,
  staging, домена/SSL, деплоя, аналитики, ошибок, care/visual-check, usage;
- **P1:** GitHub OAuth/репозитории/пуш есть в API, но в интерфейсе нет ни
  одной кнопки;
- **P1:** мобильный IDE показывает только превью; дерево файлов и
  ИИ-помощник недоступны; tap-target <40 px — 10 элементов;
- **P2:** публичный маркетинг — старый светлый `style.css`, не в палитре
  `#8067f2`;
- **P2:** нет контекстных подсказок и микро-фидбека 👍/👎.

## 3. Матрица

Статусы: ✅ работает · 🟡 частично/legacy · 🔴 нет UI · ⚪ внешняя зависимость.

### Auth / доступ

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Регистрация/вход/выход/me | `/api/auth/*` | `/neobrain/login` | ✅ | — |
| TOTP 2FA setup/enable/disable | `/api/auth/2fa/*` | `/profile` | 🟡 UI есть, hardware не проверялся | P2 |
| WebAuthn (ключ/Face ID) | `/api/auth/webauthn/*` | `/login`, `/profile` | 🟡 UI есть, hardware не проверялся | P2 |
| Восстановление пароля | `/api/auth/forgot-password` | `/forgot-password` | 🟡 SMTP локально нет | P3 |
| VK / Yandex вход | `/api/vk/*`, `/api/yandex/*` | `/login` | ⚪ внешние провайдеры | P3 |
| Подтверждение email | — | — | 🔴 нет | P2 |

### Dashboard / onboarding

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Обзор, баланс, быстрый старт | `/api/onboarding/status`, `/api/reports/*` | `/neobrain/dashboard` | ✅ | — |
| График расходов | `/api/reports/me` | dashboard | ✅ | — |
| Первый проект/поздравление | `/api/onboarding/celebrate-first-site` | dashboard | 🟡 endpoint есть, UI-событие не проверено | P2 |

### ИИ-агенты

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Каталог агентов | `/api/agent/templates` | `/agents` | ✅ | — |
| Новая задача, модель, режим | `/api/agent/quote` | `/agent` | 🟡 quote локально 500 (gateway), UI работает | P1 |
| Запуск/стрим | `/api/agent/run`, `/run/stream` | `/agent`, IDE | ⚪ не проверено без gateway | P1 |
| История/события/отмена | `/api/agent/tasks/*` | IDE terminal | 🟡 нет отдельной истории задач | P2 |
| Сжатие контекста | `/api/agent/compress` | — | 🔴 нет UI | P3 |

### Проекты

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Список/создание/шаблоны | `/api/projects` | `/projects` | ✅ | — |
| Импорт Git / ZIP | `/api/projects`, `/import-zip` | `/projects` | ✅ | — |
| Открыть IDE | `/neobrain/ide?project=` | `/projects` | ✅ | — |
| ZIP / Git bundle | `/export`, `/export-git` | row menu | ✅ | — |
| Память / откат / удаление | `/memory`, `/rollback`, `DELETE` | row menu | ✅ | — |
| Версии / diff / revert / restore | `/versions`, `/diff`, `/revert`, `/restore` | — | 🔴 нет UI | P1 |
| Deploy / publish / unpublish / status / deploys | `/deploy`, `/publish`, `/status`, `/deploys` | — | 🔴 нет UI | P1 |
| Домен / SSL | `/domain`, `/domain-status`, `/reissue-ssl` | — | 🔴 нет UI | P1 |
| Staging | `/staging`, `/staging/promote` | — | 🔴 нет UI | P1 |
| Бэкапы | `/backups`, `/backups/:name/restore` | — | 🔴 нет UI | P1 |
| Аналитика / визиты / метрики | `/analytics`, `/visits`, `/metrics` | — | 🔴 нет UI | P2 |
| Ошибки проекта | `/errors` | — | 🔴 нет UI | P2 |
| Care / safe fixes / visual check | `/care`, `/visual-check` | — | 🔴 нет UI | P2 |
| Usage / лимиты | `/usage` | — | 🔴 нет UI | P2 |

### IDE

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Дерево/файлы/редактор | `/api/ide/projects/*` | `/ide` | ✅ | — |
| Превью/терминал | same | `/ide` | ✅ | — |
| ИИ-помощник (split-view) | `/api/agent/tasks` | `/ide` | ✅ | — |
| Light-тема | — | `/ide` | 🔴 чёрные панели, низкий контраст | **P0** |
| Мобильный IDE | — | `/ide` 390 | 🔴 только превью, нет дерева/помощника | P1 |

### SEO

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| SEO-инструменты | `/api/seo/*` | `/seo` | ✅ app-shell | — |
| Сайты / заказы / контент | `/api/seo/sites|orders` | `/seo/sites`, `/seo/orders`, `/seo/content` | ✅ app-shell (P1) | — |
| Аудит/quick-check/meta | `/api/seo/audit`, `/quick-check`, `/meta` | `/seo`, `/seo-tools` | ✅/🟡 | P2 |
| GSC/Яндекс интеграции | `/api/seo/integrations/*` | `/seo/site/:id` | 🟡 UI есть, внешние | P2 |
| PDF-отчёты | `/api/seo/reports/*` | `/reports` | 🟡 UI не проверен | P2 |

### Billing / подписка

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Баланс/история/расход | `/api/reports/me`, payments | `/balance` | ✅ | — |
| Checkout | `/api/payments/checkout` | `/balance` | 🟡 внешний Robokassa | P2 |
| Подписка/план | `/api/subscription/me` | `/plans` | 🟡 статус в UI неполный | P2 |

### Интеграции / GitHub

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| API-ключи | `/api/integrations/keys` | `/integrations` | ✅ | — |
| GitHub OAuth/репо/пуш | `/api/github/*` | — | 🔴 нет UI | **P1** |
| Публичный аудит/fix | `/api/integrations/*` | `/integrations` | ✅ | — |

### Команда / поддержка / профиль

| Функция | API | Страница | Статус | Приоритет |
|---|---|---|---|---|
| Workspace/участники/инвайты | `/api/workspaces/*` | `/workspace` | ✅ | — |
| Support chat/FAQ/help | `/api/support/*`, `/api/faq` | виджет, `/help` | ✅ | — |
| Профиль/пароль/2FA/сессии | `/api/auth/*` | `/profile` | ✅ | — |
| Контекстные tooltips | — | — | 🔴 нет | P2 |
| Микро-фидбек 👍/👎 | — | — | 🔴 нет | P2 |

### Публичный сайт

| Функция | Страница | Статус | Приоритет |
|---|---|---|---|
| Home/plans/SEO landing/help | `/`, `/plans`, `/seo-tools`, `/help` | 🟡 светлый legacy `style.css` | P2 |
| Единая палитра `#8067f2` | — | 🟡 не начата | P2 |

## 4. Что делать первым

1. **P0 — light-тема**: починить editor/preview/terminal и фон body/app-shell;
   после этого проверить dashboard/IDE/projects на 1440/390.
2. ~~**P1 — SEO-страницы**: перевести `/seo/sites`, `/seo/orders`,
   `/seo/content` на app-shell~~ — **сделано**.
3. **P1 — проекты**: добавить UI для версий/diff/revert, бэкапов, staging,
   домена, деплоя. Это не косметика — backend-функции уже работают, но
   недоступны пользователю.
4. **P1 — GitHub**: блок подключения/репозиториев/пуша в `/integrations`
   или отдельная страница.
5. **P1 — мобильный IDE**: дерево/файлы/помощник в drawer, tap-target.
6. **P2 — маркетинг**: постепенно tokenize светлые страницы под `#8067f2`.
7. **P2 — tooltips/фидбек**: после стабилизации P0/P1.

Каждый пункт — отдельное предложение с before/after и согласованием.
