# Образ web-сервиса. Контекст сборки = корень репозитория neobrain/.
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app

# 1) Зависимости web (кэшируемый слой).
COPY services/web/package.json ./package.json
RUN npm install

# 2) Общая схема Prisma + генерация клиента.
COPY prisma ./prisma
RUN npx prisma generate --schema=prisma/schema.prisma

# 3) Код сервиса + собранный React SPA.
COPY services/web/src ./src
COPY --from=frontend-build /app/frontend/dist ./src/public/app

EXPOSE 8080
CMD ["node", "src/index.js"]
