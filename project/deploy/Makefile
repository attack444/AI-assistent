# =============================================================================
#  Makefile — единая точка входа для разработки и деплоя.
#
#  Быстрые команды (вместо длинных docker compose):
#    make dev        — dev-режим с hot-reload (volume + node --watch)
#    make build      — пересборка образа (прод)
#    make sync       — синхронизация изменённых файлов в контейнер
#    make bump f=x   — bump версии JS-файла в index.html
#    make smoke      — быстрая проверка всех URL + БД
#    make logs       — логи web в реальном времени
#    make psql       — psql в neobrain БД
#    make redis      — redis-cli
#    make shell      — sh в контейнере web
#
#  См. PROJECT_RULES.md раздел 15 (Dev-workflow).
# =============================================================================

COMPOSE_PROD := docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml
COMPOSE_DEV  := $(COMPOSE_PROD) -f docker-compose.override.yml
CONTAINER    := neobrain-web
DB_CONTAINER := ai-helper-db

.PHONY: help dev build sync bump smoke logs psql redis shell restart check clean i18n db-backup

help:  ## Показать список команд
	@echo "Доступные команды:"
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

dev:  ## Запустить dev-режим (hot-reload, volume)
	$(COMPOSE_DEV) up -d $(CONTAINER)
	@echo "✓ Dev-режим. Правишь файлы — контейнер перезапускается за 1-2 сек."

build:  ## Пересобрать образ (прод) — вернуться из dev
	$(COMPOSE_PROD) up -d --build $(CONTAINER)
	@echo "✓ Прод-сборка готова."

sync:  ## Синхронизировать изменённые файлы (без рестарта)
	bash sync-to-container.sh --no-restart

bump:  ## Bump версии JS в index.html: make bump f=wallet-web
	@if [ -z "$(f)" ]; then echo "Использование: make bump f=<имя-файла>"; exit 1; fi
	bash bump.sh $(f)

smoke:  ## Быстрая проверка всех URL и БД
	bash smoke.sh

logs:  ## Логи web в реальном времени
	$(COMPOSE_PROD) logs -f --tail 50 $(CONTAINER)

psql:  ## psql в neobrain БД
	docker exec -it $(DB_CONTAINER) psql -U aihelper -d neobrain

redis:  ## redis-cli
	docker exec -it ai-helper-redis redis-cli

shell:  ## sh в контейнере web
	docker exec -it $(CONTAINER) sh

restart:  ## Рестарт web
	$(COMPOSE_PROD) restart $(CONTAINER)
	@echo "✓ Рестарт."

i18n:  ## Проверить переводы (216 ключей, 193 использования)
	bash i18n-check.sh

db-backup:  ## Быстрый ad-hoc дамп БД в /var/backups/neobrain/
	bash db-backup-quick.sh

check:  ## Проверить синтаксис всех изменённых JS (за 24 часа)
	@echo "=== Проверка JS ==="
	@find /opt/ai-helper/neobrain/services/web/src -type f -name '*.js' -mmin -1440 2>/dev/null | while read f; do \
		node --check "$$f" 2>&1 && echo "  OK: $$f" || echo "  ✗ ERR: $$f"; \
	done

clean:  ## Убрать .bak файлы из проекта (по подтверждению)
	@echo "Будет удалено $$(find /opt/ai-helper/neobrain/services/web/src -name '*.bak.*' -o -name '*.bak' | wc -l) файлов."
	@read -p "Продолжить? [y/N] " ans; if [ "$$ans" = "y" ]; then \
		find /opt/ai-helper/neobrain/services/web/src \( -name '*.bak.*' -o -name '*.bak' \) -delete; \
		echo "✓ Очищено."; \
	else echo "Отменено."; fi

# --- Дополнительные инструменты (добавлено Claude) ---

studio: ## Открыть Prisma Studio (http://localhost:5555)
	@docker rm -f prisma-studio 2>/dev/null || true
	@DB_URL=$$(docker exec neobrain-web printenv DATABASE_URL) && \
	docker run -d --name prisma-studio --network deploy_ai-net \
		-p 127.0.0.1:5555:5555 -e DATABASE_URL="$$DB_URL" \
		-v /opt/ai-helper/neobrain/prisma:/app/prisma -w /app \
		node:22-alpine sh -c "npm install -g prisma@6.19.3 && npx prisma studio --port 5555 --browser none"
	@echo "Prisma Studio запущен на http://localhost:5555 (пробросьте порт в VS Code)"

studio-down: ## Остановить Prisma Studio
	@docker rm -f prisma-studio 2>/dev/null || true
	@echo "Prisma Studio остановлен"
