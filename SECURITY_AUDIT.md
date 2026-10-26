# 🔒 NeoBrain — Аудит безопасности и качества

**Дата:** 2026-10-26
**Статус:** В работе (требуется исправление перед запуском)

## 📊 Сводка

| Уровень | Кол-во | Готовность к проду |
|---------|--------|---------------------|
| 🔴 P0 — Блокеры | 15 | ❌ НЕЛЬЗЯ запускать |
| 🟡 P1 — Критично | 12 | ⚠️ Требует исправления |
| 🟢 P2 — Желательно | 8 | ✅ После P0/P1 |

**Топ-3 угрозы:**
1. `SESSION_SECRET = "dev-insecure-secret"` — подделка любой сессии
2. IDOR в 5+ местах — доступ к чужим проектам
3. SSRF через `repoUrl` — утечка cloud-метаданных

## 🔴 P0 — Блокеры

### [ ] Б1. Верстка IDE — 3 конфликтующих `.ide-layout`
- `chat.ejs:8` — `grid-template-columns: 400px 280px 1fr` (3 колонки)
- `style.css:1474` — `grid-template-columns: 260px 1fr 420px` (3 колонки)
- HTML — 4 ребёнка: `.ide-sidebar` (fixed) + `.ide-main` + `.ide-explorer` + `.ide-preview`

**Результат:** IDE криво отображается.
**Решение:** Один источник правды, переписать раскладку.

### [ ] Б2. `.ide-sidebar` — конфликт fixed vs grid-child
**Решение:** Убрать из grid, оставить чистый drawer.

### [ ] Б3. `NODE_ENV=development` в проде
- Express показывает stack traces
- EJS не кэшируется
- `secure: false` на cookie
**Решение:** Вернуть `NODE_ENV=production`.

### [ ] Б4. `adm-zip` — 7 CVE
- ZIP-bomb (DoS)
- Symlink attack (перезапись файлов)
- SUID/SGID escalation
- Unhandled error crashes Node.js

**Связь:** `POST /api/projects/:id/deploy-zip`
**Решение:** `npm audit fix`.

### [ ] Б4a. `body-parser` DoS
### [ ] Б4b. `brace-expansion` 3 CVE DoS
### [ ] Б4c. `deepmerge-ts` stack exhaustion

### [ ] С3. XSS — 49 `<%-` без экранирования
**Файлы:**
- `games/game.ejs:138,159`
- `games/blog.ejs:15`

**Решение:** `<%= %>` или `sanitize-html`.

### [ ] С13. IDOR — минимум 5 мест
| Файл | Строка |
|------|--------|
| `projectAnalyticsController.js` | 34, 145 |
| `projectController.js` | 100, 120, 138 |
| `seoController.js` | 37 |

**Итого:** 11 из 35 запросов без ownerId.
**Решение:** Добавить `ownerId: req.user.id`.

### [ ] С14. `SESSION_SECRET` пустой
**Файл:** `config.js:25`
**В контейнере:** `length: 0` → хардкод `"dev-insecure-secret"`.
**Атака:** подделка cookie любого пользователя.
**Решение:** Задать через `openssl rand -hex 32`, убрать fallback.

### [ ] С16. SSRF через `repoUrl`
**Файл:** `projectController.js:20`
**Атака:** `git clone http://169.254.169.254/latest/meta-data/`
**Решение:** Whitelist доменов + блок private IP.

### [ ] С17. `learnChecks.js` — sandbox OK ✅
Использует `ulimit`, `unshare`, `timeout`. Проверить `unshare -rn true` = 0.

### [ ] С19. CSP `'unsafe-inline'` в `script-src`
**Решение:** Вынести инлайн-скрипты.

### [ ] С20. Docker — root в контейнере
- `uid=0(root)`
- `cap_drop: null`
- `read_only: false`
- `docker.sock` — НЕТ ✅

**Решение:** `USER node`, `cap_drop: [ALL]`, `read_only: true`.

### [ ] С22. CORS `Access-Control-Allow-Origin: *`
**Файлы:** `app.js:318-326`, `showcaseController.js:73,81`
**Решение:** Проверить и ограничить.

## 🟡 P1 — Критично

### [ ] С1. CSS — 1248 `!important` (норма < 50)
### [ ] С2. Дубли CSS (`.ide-preview-empty` 3 раза)
### [ ] С4. Захардкоженные секреты (`vk.js:54`, `robokassa.js:29,39`)
### [ ] С5. Мобильный IDE без Проводника
### [ ] С6. a11y — 0 `aria-label` на 41 кнопке
### [ ] С7. `_backups_public` — 21 МБ мусора
### [ ] С8. `project/sites/5mb2` — 258 МБ (старый WP)
### [ ] С9. CSRF — 43 из 47 роутов без явного `csrfCheck`
### [ ] С10. `secure: false` на cookie
### [ ] С11. Нет rate limit на `/api/projects/*`, `/api/payments/*`
### [ ] С12. Утечка токенов в `console.error` (VK, Yandex)

## 🟢 P2 — Желательно

### [ ] Н1. Порт 8080 торчит в `0.0.0.0`
### [ ] Н2. JS 180 КБ без минификации
### [ ] Н3. `.min.css` не используется
### [ ] Н4. Мёртвые `.bak` файлы
### [ ] Н5. `.git` 414 МБ (venv в истории)
### [ ] Н6. Старые бэкапы в `neobrain/`

### [x] С21. Заголовки безопасности — ХОРОШО ✅
- `x-content-type-options: nosniff`
- `x-frame-options: DENY`
- `strict-transport-security: max-age=31536000`
- `content-security-policy`

## 📋 Порядок исправления

1. С14 — SESSION_SECRET (5 мин)
2. Б4/Б4a/Б4b/Б4c — npm audit fix (15 мин)
3. Б3 — NODE_ENV=production (2 мин)
4. С13 — IDOR ×5 (30 мин)
5. С16 — repoUrl whitelist (20 мин)
6. С20 — Docker hardening (30 мин)
7. Б1/Б2/С2 — IDE CSS (2-3 часа)
8. С3 — XSS (1-2 часа)
9. Н5 — git gc (30 мин)
10. Остальное

## 🎯 Definition of Done

Перед запуском должны быть закрыты ВСЕ P0 + критичные P1 (С3, С9, С11).
