# Деплой на VPS — когда будете готовы

Команды ниже **не нужно выполнять сейчас**. Сохраните для момента, когда DNS и домены настроены.

## 1. Обновить код

```bash
cd /opt/ai-helper
git fetch origin
git checkout cursor/business-platform-10c9   # или main после merge PR #27–#28
git pull
```

## 2. Панель (как сейчас)

```bash
bash project/deploy/update.sh
```

## 3. NeoBrain + игровая студия

```bash
chmod +x project/deploy/setup-neobrain.sh
bash project/deploy/setup-neobrain.sh
```

В `project/.env` (чтобы Studio подтягивала уроки из NeoBrain):

```env
NEOBRAIN_INTERNAL_URL=http://neobrain-web:8080
```

Перезапуск API панели:

```bash
cd project/deploy
docker compose -f docker-compose.prod.yml up -d app
```

Проверка Learn:

```bash
curl -s http://127.0.0.1:8080/api/learn/courses | head -c 200
curl -s "http://127.0.0.1:8502/public/learn/courses" | head -c 200
```

Studio: `https://ВАШ_IP/studio?course=web-basics&lesson=html-intro`

Проверка:

```bash
curl -s http://127.0.0.1:8080/health
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/games/
```

## 4. Модель Ollama 3b (экономия токенов)

```bash
docker exec ai-helper-ollama ollama pull qwen2.5:3b
```

В `.env` панели:

```env
FREE_LLM_MODEL=qwen2.5:3b
FAST_LLM_MODEL=qwen2.5:3b
```

## 5. Nginx — три сайта

```bash
sudo cp /opt/ai-helper/project/deploy/nginx-platform.conf.template \
  /etc/nginx/sites-available/ai-platform
# Отредактируй PANEL_HOST, домены, SSL
sudo ln -sf /etc/nginx/sites-available/ai-platform /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## 6. MCP для Cursor (на VPS или локально)

```bash
pip install -r /opt/ai-helper/project/requirements-mcp.txt
```

См. `docs/MCP_SETUP.md`.

## 7. Авто-SEO (cron, раз в сутки)

```bash
# тест
python3 /opt/ai-helper/project/deploy/seo-auto-audit.py

# cron
(crontab -l 2>/dev/null; echo "30 6 * * * python3 /opt/ai-helper/project/deploy/seo-auto-audit.py >> /var/log/seo-auto-audit.log 2>&1") | crontab -
```

## 8. Переключение 5mb2.ru с WordPress на студию

После проверки NeoBrain games на `:8080`:

1. Убедитесь, что nginx для `5mb2.ru` проксирует на `127.0.0.1:8080` (шаблон выше).
2. Старый WordPress можно остановить (освободит RAM):

```bash
docker compose -f project/deploy/docker-compose.prod.yml stop php mysql
```

3. Контент SEO-агентства — переносится в продукт NeoBrain SaaS (`neobrain.ru`), не на 5mb2.

## 9. Studio, Learn и GitHub

1. Откройте `https://ВАШ_IP/studio` (или домен панели).
2. Войдите / зарегистрируйтесь.
3. **Обучение** — боковая панель: курс «Веб с нуля», «Загрузить шаблон», «Проверить».
4. Или сразу: `/studio?course=web-basics&lesson=html-intro`
5. GitHub → вставьте Personal Access Token (repo scope) в настройках Studio.

## 10. SEO-услуги (лендинг NeoBrain) и заявки

- Публичная страница услуг с ценами: `https://neobrain.ru/neobrain/uslugi` (или `/neobrain/uslugi` на IP).
- Заявки сохраняются в БД `neobrain` (таблица `leads`), видны админу: `/neobrain/admin/leads`.
- Личная история расходов клиента: `/neobrain/reports` (свои `TokenLog`, не общий дашборд).

## 11. Ручные задачи (из STATUS.md)

- DNS: NS → registrar
- ЮKassa: полный API-ключ
- SMTP, реквизиты НПД
