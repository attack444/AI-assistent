# Открытые работы — 2026-11-05

Статус после серии security-фиксов и двух DSH-сканов. Это не «P1 закрыт»:
ниже явно разделено, что сделано, что осталось и почему.

## Уже сделано

- Закрыты critical/high из отчётов DSH:
  - публичный `8080` и `X-Forwarded-For`;
  - `.git` RCE через ZIP/редактор/агент;
  - symlink-чтение чужих файлов через `/p/:id/`;
  - free-tier model bypass и бюджет 5 ₽/20 шагов;
  - Python-fallback в `/learn/check`;
  - GitHub-пуш с `.env`/публичным репозиторием;
  - SSRF через IPv4-mapped IPv6/NAT64/6to4;
  - IDOR памяти проекта;
  - гонка `consumeGrants`;
  - dotfiles/SVG на поддоменах;
  - TOTP reuse, analytics rate-limit, redaction `.env` в `run_command`.
- CI: syntax + coverage + Jest; deploy через `dev → main`.
- Ежедневный DSH-скан этого репозитория работает; отчёт в artifact.

## Осталось — высокий приоритет

### 1. VK ledger (единственный незакрытый high)

Сейчас `vkPaymentsController` пишет купленные жемчужины в **клиентский VK
Storage** (`ocean2048_grants`), а минифицированный
`public/games/ocean-2048/js/platform-sdk.js` читает и очищает этот ключ.
Клиент может записать туда произвольный JSON.

План отдельного релиза:
1. Prisma-модель `VkGrant` (`vkUserId`, `orderId`, `pearls`, `consumed`,
   `createdAt`) + миграция.
2. `vkPaymentsController` пишет только в БД; `writeGrants` в VK Storage
   оставить как legacy-совместимость на переходный период.
3. API `GET/POST /api/vk/grants` с проверкой VK launch params (`sign`).
4. Клиент: `getVkGrants()` → серверный API; `clearVkGrants()` → `consume`.
5. Тесты: повторный orderId, чужой `vk_user_id`, повторный consume.

Почему не в этом релизе: меняется контракт мини-приложения и минифицированный
SDK; нужен отдельный прогон покупок в VK.

### 2. `run_command` и секреты

Redaction значений из `.env` уже есть, но это не жёсткая граница: команда
может кодировать/копировать файл. Правильное решение — монтировать в
sandbox только разрешённые файлы (без `.env`, ключей, `.git`) или отдельный
volume с allowlist. Требует осторожного теста сборок и `npm` в песочнице.

### 3. Зависимости

`npm audit --omit=dev`: **0 high**, 0 critical, 11 moderate, 4 low (было 8 high).
Закрыто через `body-parser@2.4.0`, `undici@7.30.1`, `zod@4.6.7`,
`deepmerge-ts@8.0.0`, а также overrides для `brace-expansion`/`js-yaml`.
Остались dev/moderate; нужен отдельный dependency-релиз для полного 0.

### 4. Покрытие

Контроллеры — **39,26%** при цели 70%. Приоритет: auth, payments, ZIP,
workspace access, agent. CI-порог 35% пока не поднимать до появления тестов.

## Осталось — medium/low

- CSRF double-submit без подписи (риск cookie tossing).
- Session token хранится в БД открытым; нужен SHA-256 + миграция/инвалидация.
- Нет подтверждения email; реферальный бонус 100 ₽ начисляется сразу.
- Минимальная длина пароля 6; поднять до 10–12 + HIBP.
- Sitemap/canonical частично собираются из Host; нужен allowlist.
- `api/track-error`/showcase — лимиты уже добавлены, но нужен cap на источник.
- `run_command` destructive-команды без подтверждения.
- TOTP reuse закрыт для login; для setup/disable стоит проверить отдельно.
- CRLF-шум в рабочем дереве; отдельная нормализация `.gitattributes`.

## Репозиторий игры Ocean 2048

Отдельный публичный репозиторий: `attack444/ocean-2048`.
**Источник истины — локальная папка `D:\Рабочая\pirat`**, ветка
`feat/vk-yandex-sdk`; remote `main` был старее на 10 коммитов + 88 локальных
файлов.

Что сделано:
- локальные актуальные файлы закоммичены (`fa20fc0`) и опубликованы;
- remote `main` переведён на локальное состояние `456b010` (fast-forward,
  старый remote-main остался в истории как merge-parent);
- обновлены Capacitor Android/iOS/core/cli до **7.6.10** — закрыт
  **critical** advisory о загрузке remote content через internal HTTP proxy;
- `esbuild` 0.28.2;
- CI: `npm run lint`, `npm test`, `npm run build:all`,
  `npm audit --omit=dev --audit-level=high`;
- добавлен ежедневный `deepseek-scan` (04:00 МСК), read-only, artifact;
- Dependabot; README с инструкцией.

Первый скан игры (run 42009612324, `456b010`) — **success**, 0 critical /
4 high / 8 medium / 4 low. Закрыто в `969b8ab`:

- H1: DOM XSS из импортированного сейва/`localStorage` — нормализация
  `state`, `levelStars`, `bestScores`, `saves`, tile.value; `textContent`;
- H3: native больше не отправляет аналитику (store-декларации «no data»);
- H4: release workflow — `contents: read`, write только в release job,
  checkout без сохранённых credentials;
- M1/M2: service worker precache 7 модулей и scoped cache prefix;
- M4/M6: share без `vk_*`/`sign`, dev-инструменты отключены в native.

Повторный скан (run 42012046221, `969b8ab`) — **success**, 0 critical /
2 high / 5 medium / 8 low. H1 оказался неполным: `inventory` и
`challenges` сохранялись в `sanitizeState()` без нормализации. Закрыто в
`55b58e4`:

- `sanitizeInventory()` + `sanitizeChallenges()`;
- повторная санитизация после облачного merge;
- регрессионный тест на строковый `tile.value`.

Проверено: **699/699** тестов, `build:all` OK, lint без ошибок;
CI на `55b58e4` — success. `.env.vk` остаётся ignored и в репозиторий не попал.

### Сайтовая сборка и privacy

- добавлен `build:site` (37 модулей, `platform: site`);
- `public/games/ocean-2048` синхронизирован, SW **v25**;
- на сайте проверены `build.json`, `sw.js`, `main.js`, `art.js`,
  `shark-scene.js` — все 200;
- CI сайта проверяет `platform: site`, число модулей и SW-версию;
- deploy.sh теперь допускает только CRLF-шум и чистит generated-каталог игры;
- privacy-policy RU/EN обновлены под web/portals/native;
- добавлен переключатель «Анонимная аналитика» (opt-out);
- store-доки уточняют: native — no data, web/portals — отдельная политика.

**VK ledger реализован:**

- Prisma `VkGrant` (`orderId` unique) + миграция;
- VK webhook пишет серверный грант, VK Storage legacy-канал выключен;
- `POST /games-api/vk/grants/list|claim` проверяет подпись launch params;
- клиент `platform-sdk` больше не читает/не очищает VK Storage;
- старые накопленные Storage-гранты не мигрируются автоматически:
  `VK_LEGACY_STORAGE_MIGRATE=1` только осознанно (клиентский Storage
  нельзя считать доказательством оплаты).

Проверено: 699 тестов игры, 242 теста NeoBrain; Prisma schema valid.

**Rollout VK:** свой URL `/static/vk/ocean-2048/` обновлён. Если VK-приложение
использует VK hosting (`*.pages.vk-apps.ru`), там ещё старая сборка — её надо
обновить `npx @vkontakte/vk-miniapps-deploy` или переключить URL на свой сервер.
До этого новые покупки в старом VK-клиенте не будут начисляться (legacy
Storage отключён). Временный флаг `VK_LEGACY_STORAGE=1` возвращает старый путь,
но открывает уязвимость — только на время обновления.

## Следующий порядок

1. Тесты на auth/payments/ZIP — поднимать покрытие к 70%.
2. Прогнать ежедневный скан после релиза VK ledger.
3. Game dev-dependencies: **0 high**, 6 moderate (production — 0).
4. NeoBrain moderate/low audit — отдельный релиз.
5. VK hosting rollout и тестовая покупка.
