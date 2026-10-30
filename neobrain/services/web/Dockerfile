# =============================================================================
#  Web-сервис NeoBrain — multi-stage сборка (ТЗ п.5).
#  Контекст сборки = корень репозитория neobrain/ (нужна общая схема Prisma).
#
#  Stage build:  полные зависимости (npm ci) + генерация Prisma Client.
#  Stage runtime: только собранные node_modules + код. Без npm и build-мусора,
#  меньше поверхность атаки и место на диске.
#
#  ВАЖНО: compose-command выполняет `npx prisma migrate deploy` ВНУТРИ контейнера,
#  поэтому в runtime-образе сохранены и prisma CLI, и /app/prisma/schema.prisma.
# =============================================================================
FROM node:22-alpine AS build
WORKDIR /app

# Обновляем npm: npm CLI в node:22-alpine тянет уязвимый tar (CVE-2026-59873),
# npm@latest использует tar>=7.5.19 (исправлен). Только build-time.
RUN npm install -g npm@latest

# 1) Зависимости (кэшируемый слой). Копируем и package-lock.json, чтобы сборка
#    была воспроизводимой (npm ci = точные версии из lock-файла).
COPY services/web/package.json ./package.json
COPY services/web/package-lock.json ./package-lock.json
RUN npm ci

# 2) Общая схема Prisma + генерация клиента (в node_modules/@prisma/client).
COPY prisma ./prisma
# binaries.prisma.sh периодически обрывает TLS из Docker-сетей. Зеркало
# npmmirror отдаёт те же engine-файлы; повторяем генерацию на случай сбоя.
ENV PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma
RUN for i in 1 2 3 4 5; do npx prisma generate --schema=prisma/schema.prisma && break || (echo "prisma generate retry $i" && sleep 5); done

# --- Runtime ----------------------------------------------------------------
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# git — нужен utils/diff.js (агент в diff-режиме, execFile("git", ...)) и чтение
# файлов проекта для IDE (controllers/projectFilesController.js).
RUN apk add --no-cache git python3 docker-cli

# Готовые node_modules из build-стадии (включая prisma CLI для migrate deploy).
COPY --from=build /app/node_modules ./node_modules
COPY prisma ./prisma
COPY services/web/src ./src
COPY scripts ./scripts

RUN chown -R node:node /app
USER node
EXPOSE 8080
# Миграции применяются командой из docker-compose перед стартом.
CMD ["node", "src/index.js"]
