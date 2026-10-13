# =============================================================================
#  LLM-шлюз NeoBrain — multi-stage сборка (ТЗ п.5). Лёгкий образ без npm.
# =============================================================================
FROM node:22-alpine AS build
WORKDIR /app
# Обновляем npm: npm CLI в node:22-alpine тянет уязвимый tar (CVE-2026-59873),
# npm@latest использует tar>=7.5.19 (исправлен). Только build-time.
RUN npm install -g npm@latest
# Сначала только манифесты — чтобы слой с зависимостями кэшировался.
COPY package.json ./
COPY package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

# --- Runtime ----------------------------------------------------------------
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/src ./src
EXPOSE 8090
CMD ["node", "src/index.js"]
