# =============================================================================
#  Образ песочницы для изолированного исполнения сгенерированного кода.
#  Содержит Node + Chromium (для headless-проверки). Запускается воркером как
#  эфемерный контейнер БЕЗ сети, non-root, с лимитами (см. DockerRuntime).
# =============================================================================
FROM node:22-bookworm-slim

# Chromium для verify.headless (ставим системный, чтобы не тянуть через puppeteer).
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium fonts-liberation ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV CHROME_PATH=/usr/bin/chromium

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY src ./src

# Непривилегированный пользователь.
RUN useradd -m sandbox && mkdir -p /workspace && chown sandbox:sandbox /workspace
USER sandbox

EXPOSE 8099
CMD ["node", "src/server.js"]
