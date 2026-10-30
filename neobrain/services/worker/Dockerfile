# =============================================================================
#  Worker-сервис NeoBrain — multi-stage сборка (ТЗ п.5).
#  Контекст сборки = корень репозитория neobrain/ (нужна общая схема Prisma).
#
#  Stage build:  полные зависимости + генерация Prisma Client.
#  Stage runtime: собранные node_modules + код; без npm и build-мусора.
# =============================================================================
FROM node:22-alpine AS build
WORKDIR /app

# Обновляем npm: npm CLI в node:22-alpine тянет уязвимый tar (CVE-2026-59873),
# npm@latest использует tar>=7.5.19 (исправлен). Только build-time.
RUN npm install -g npm@latest

COPY services/worker/package.json ./package.json
COPY services/worker/package-lock.json ./package-lock.json
RUN npm ci

COPY prisma ./prisma
# binaries.prisma.sh периодически обрывает TLS из Docker-сетей. Зеркало
# npmmirror отдаёт те же engine-файлы; повторяем генерацию на случай сбоя.
ENV PRISMA_ENGINES_MIRROR=https://npmmirror.com/mirrors/prisma
RUN for i in 1 2 3 4 5; do npx prisma generate --schema=prisma/schema.prisma && break || (echo "prisma generate retry $i" && sleep 5); done

# --- Runtime ----------------------------------------------------------------
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# git — для реального автодеплоя проектов (очередь "deploy", git clone).
# docker-cli — воркер запускает сайты клиентов в ИЗОЛИРОВАННЫХ Docker-контейнерах
# (docker.sock хоста монтируется в docker-compose, см. DEPLOY_SANDBOX.md); сам
# воркер не выполняет чужой код напрямую — только просит демон хоста поднять
# nginx:alpine-контейнер с жёсткими лимитами.
RUN apk add --no-cache git docker-cli

COPY --from=build /app/node_modules ./node_modules
COPY prisma ./prisma
COPY services/worker/src ./src

CMD ["node", "src/index.js"]
