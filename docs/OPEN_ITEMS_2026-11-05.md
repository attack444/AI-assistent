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

`npm audit --omit=dev`: **8 high**, в основном транзитивные/мажорные:
Prisma/`@prisma/config`, `body-parser`, `undici`, `brace-expansion`,
`deepmerge-ts`, `js-yaml`, `zod`. Часть закрывается patch-версиями, часть —
только мажорными апгрейдами. Нужен отдельный dependency-релиз с полным Jest
и smoke.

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

Проверено: локально `npm test` **698/698**, `build:all` OK, lint без ошибок;
CI на `456b010` — success. `.env.vk` остаётся ignored и в репозиторий не попал.

Перед первым сканом в **этом** репозитории нужно добавить отдельный
`DEEPSEEK_API_KEY` в `Settings → Secrets and variables → Actions`. Ключ
должен быть с лимитом и не совпадать с production-ключом NeoBrain.

## Следующий порядок

1. Добавить secret в `ocean-2048`, вручную запустить `deepseek-scan`,
   проверить отчёт.
2. VK ledger — отдельный релиз.
3. Dependency-релиз (8 high).
4. Тесты на auth/payments/ZIP — поднимать покрытие к 70%.
