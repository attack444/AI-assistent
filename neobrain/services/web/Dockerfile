# Образ web-сервиса. Контекст сборки = корень репозитория neobrain/,
# потому что нужен и prisma/schema.prisma (общая схема), и код сервиса.
FROM node:22-alpine
WORKDIR /app

# git — нужен utils/diff.js (агент в diff-режиме, execFile("git", ...)) и
# чтение файлов проекта для IDE (см. controllers/projectFilesController.js).
RUN apk add --no-cache git python3

# Обновляем npm: npm CLI в node:22-alpine тянет уязвимый tar (CVE-2026-59873),
# npm@latest использует tar>=7.5.19 (исправлен). Только build-time.
RUN npm install -g npm@latest

# 1) Зависимости (кэшируемый слой). Копируем и package-lock.json, чтобы сборка
#    была воспроизводимой (npm ci = точные версии из lock-файла, а не плавающие).
COPY services/web/package.json ./package.json
COPY services/web/package-lock.json ./package-lock.json
RUN npm ci

# 2) Общая схема Prisma + генерация клиента.
COPY prisma ./prisma
RUN npx prisma generate --schema=prisma/schema.prisma

# 3) Код сервиса + seed-скрипты.
COPY services/web/src ./src
COPY scripts ./scripts

EXPOSE 8080
# Миграции применяются командой из docker-compose перед стартом.
CMD ["node", "src/index.js"]
