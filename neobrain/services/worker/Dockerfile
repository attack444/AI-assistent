# Образ worker-сервиса. Контекст сборки = корень neobrain/ (нужна общая схема Prisma).
FROM node:22-alpine
WORKDIR /app

# git — нужен для реального автодеплоя проектов (очередь "deploy", git clone).
# docker-cli — воркер запускает сайты клиентов в ИЗОЛИРОВАННЫХ Docker-контейнерах
# (docker.sock хоста монтируется в docker-compose, см. DEPLOY_SANDBOX.md); сам
# воркер не выполняет чужой код напрямую — только просит демон хоста поднять
# nginx:alpine-контейнер с жёсткими лимитами.
RUN apk add --no-cache git docker-cli

COPY services/worker/package.json ./package.json
RUN npm install

COPY prisma ./prisma
RUN npx prisma generate --schema=prisma/schema.prisma

COPY services/worker/src ./src

CMD ["node", "src/index.js"]
