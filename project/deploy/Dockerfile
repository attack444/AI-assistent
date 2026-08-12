FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    git curl default-mysql-client ca-certificates gnupg && \
    mkdir -p -m 755 /etc/apt/keyrings && \
    curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg && \
    chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list && \
    apt-get update && apt-get install -y --no-install-recommends gh && \
    rm -rf /var/lib/apt/lists/*

# Node.js — нужен ТОЛЬКО для code_validator (реальный ESLint для JS/JSX перед
# сохранением файла ИИ-агентом, см. code_validator.py). Сам процесс Python.
RUN curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && \
    apt-get install -y --no-install-recommends nodejs && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY code_validator/package.json code_validator/package-lock.json code_validator/
RUN cd code_validator && npm ci --omit=dev

COPY . .

ENV PYTHONUNBUFFERED=1
ENV PYTHONIOENCODING=utf-8
ENV AI_HELPER_API_HOST=0.0.0.0
ENV AI_HELPER_API_PORT=8502
ENV SITES_ROOT=/opt/sites

EXPOSE 8501 8502

# Streamlit (legacy) + API. Next.js panel runs in separate `web` service.
CMD ["sh", "-c", "python api.py & python -m streamlit run app.py --server.port=8501 --server.address=0.0.0.0 --server.headless=true"]
