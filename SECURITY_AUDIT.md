# 🔒 NeoBrain — Аудит безопасности и качества

**Дата:** 2026-10-26  
**Статус:** В работе  
**Обновлено:** раунд 2 (глубокий аудит)

## 📊 Сводка

| Уровень | Кол-во |
|---------|--------|
| 🔴 P0 — Блокеры | 17 |
| 🟡 P1 — Критично | 14 |
| 🟢 P2 — Желательно | 8 |
| **Итого** | **39** |

## 🔴 P0 — Блокеры

1. **Б1.** 3 конфликтующих `.ide-layout` (chat.ejs:8, style.css:1474, HTML 4 ребёнка)
2. **Б2.** `.ide-sidebar` — fixed vs grid-child
3. **Б3.** `NODE_ENV=development` в проде
4. **Б4.** `adm-zip` 7 CVE (ZIP-bomb, symlink, SUID, DoS)
5. **Б4a.** `body-parser` DoS
6. **Б4b.** `brace-expansion` 3 CVE DoS
7. **Б4c.** `deepmerge-ts` stack exhaustion
8. **С3.** XSS — 49 `<%-` без экранирования (games/game.ejs:138,159; games/blog.ejs:15)
9. **С13.** IDOR — 1 потенциальный (analytics/track) + 10 непроверенных
10. **С14.** `SESSION_SECRET` ПУСТОЙ — хардкод `dev-insecure-secret`
11. **С16.** SSRF через `repoUrl` (нужна проверка worker fetchPublic)
12. **С17.** `learnChecks.js` — OK, но проверить `unshare -rn` в Docker
13. **С19.** CSP `unsafe-inline` в `script-src`
14. **С20.** Docker root — `cap_drop: null`, `read_only: false`, `uid=0`
15. **С22.** CORS `*` на `/api/track/stats` без auth
16. **С27.** Open Redirect через `?next=` (pages.js:202)
17. **С31.** Robokassa callback — НЕ проверен
18. **С32.** Password hashing — НЕ проверен

## 🟡 P1 — Критично

- С1. CSS — 1248 `!important`
- С2. Дубли CSS (`.ide-preview-empty` 3 раза)
- С4. Возможные хардкод-секреты (vk.js, robokassa.js)
- С5. Мобильный IDE без Проводника
- С6. a11y — 0 `aria-label` на 41 кнопке
- С7. `_backups_public` 21 МБ
- С8. `project/sites/5mb2` 258 МБ (старый WP)
- С9. CSRF — 43 из 47 мутирующих роутов
- С10. `secure: false` на cookie
- С11. Нет rate limit на `/api/projects/*`, `/api/payments/*`
- С12. Утечка токенов в `console.error`
- С28. `/api/track/stats` — без auth
- С29. `/api/analytics/track` — накрутка pageviews
- С30. Redis-bomb через `sessionId`
- С33. `unshare` может не работать в Docker

## 🟢 P2 — Желательно

- Н1. Порт 8080 торчит в `0.0.0.0`
- Н2. JS 180 КБ без минификации
- Н3. `.min.css` не используется
- Н4. Мёртвые `.bak` файлы
- Н5. `.git` 414 МБ (venv в истории)
- Н6. Старые бэкапы в `neobrain/`
- С34. MD5 в `llm.js:42` (cache, не критично)

## ✅ Хорошие находки

- С21. Заголовки безопасности: HSTS, X-Frame-Options, X-Content-Type-Options, CSP
- С35. `safePath.js` — отличная защита от path traversal и symlink escape
- `projectController.js` deploy/publish/unpublish — с ownerId
- `seoController.js` — ownerId есть
- `admin.js` — `requireRole("admin")` везде

## 📋 Порядок исправления

1. С14 — SESSION_SECRET (5 мин)
2. С27 — Open Redirect whitelist (10 мин)
3. Б4-Б4c — npm audit fix (15 мин)
4. Б3 — NODE_ENV=production (2 мин)
5. С31/С32 — проверить Robokassa + password hash (30 мин)
6. С20 — Docker hardening (30 мин)
7. Б1/Б2/С2 — IDE CSS (2-3 часа)
8. С3 — XSS (1-2 часа)
9. С28/С29/С30 — analytics fixes (1 час)
10. Н5 — git gc (30 мин)

## 🎯 Definition of Done

Перед запуском закрыть ВСЕ P0 + критичные P1 (С3, С9, С11, С27, С28, С29, С30).
