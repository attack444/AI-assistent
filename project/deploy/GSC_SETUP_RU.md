# Google Search Console — настройка (пошагово)

Код на сервере уже готов: поддержка мета-тега `google-site-verification` добавлена в
[config.js](../../neobrain/services/web/src/config.js), [app.js](../../neobrain/services/web/src/app.js) и [head.ejs](../../neobrain/services/web/src/views/partials/head.ejs),
переменные `GOOGLE_VERIFY_NEOBRAIN` и `GOOGLE_VERIFY_GAMES` уже есть в `.env` (пустые).
Осталось вписать коды из аккаунта Google — ниже инструкция.

## Шаг 1. Добавить ресурсы в GSC

1. Откройте https://search.google.com/search-console (вход в аккаунт Google владельца).
2. «Добавить ресурс» → тип **«URL-префикс»**.
3. Добавьте два ресурса:
   - `https://neobrain.site/` (со слешем — у NeoBrain корень делает 301 на `/neobrain`)
   - `https://5mb2.ru/`

## Шаг 2. Получить HTML-коды и вписать в .env

1. В GSC для каждого ресурса выберите способ подтверждения **«Тег HTML»**.
2. Google покажет строку вида:
   `<meta name="google-site-verification" content="XXXXXXXXXXXXXXXXXXXXXXXXXXXX" />`
3. Скопируйте значение `content` (без кавычек) и впишите на сервере:
   - в `/opt/ai-helper/project/.env`:
     ```
     GOOGLE_VERIFY_NEOBRAIN=<код для neobrain.site>
     GOOGLE_VERIFY_GAMES=<код для 5mb2.ru>
     ```
4. Пересоберите контейнер:
   ```bash
   cd /opt/ai-helper/project && docker compose -f deploy/docker-compose.prod.yml \
     -f deploy/docker-compose.neobrain.yml --env-file .env up -d --build neobrain-web
   sleep 8 && rm -rf /var/cache/nginx/neobrain && systemctl reload nginx
   ```
5. Проверьте, что мета-тег появился:
   ```bash
   curl -sL https://neobrain.site/neobrain | grep google-site-verification
   curl -sL https://5mb2.ru/ | grep google-site-verification
   ```
6. Нажмите **«Подтвердить»** в GSC.

Альтернатива вместо мета-тега — способ **«DNS»**: добавить в REG.RU TXT-запись
`google-site-verification=XXXX…` на `@` домена (подобно A-записям, которые вы уже добавляли).

## Шаг 3. Добавить sitemap

В GSC слева: **«Файлы Sitemap»** → укажите:
- для neobrain.site: `sitemap.xml`
- для 5mb2.ru: `sitemap.xml`

Оба файла уже работают (HTTP 200) и содержат hreflang ru + актуальные URL.
`sitemap_index.xml` тоже доступен (200) на обоих доменах.

## Шаг 4. Проверка после настройки

```bash
for d in neobrain.site 5mb2.ru; do
  echo "== $d =="
  curl -sS "https://$d/robots.txt" | grep -E "Sitemap|Clean-param"
  curl -sS -o /dev/null -w "sitemap.xml: %{http_code}\n" "https://$d/sitemap.xml"
  curl -sS -o /dev/null -w "sitemap_index.xml: %{http_code}\n" "https://$d/sitemap_index.xml"
  curl -sS "https://$d/" | grep -o '<meta name="yandex-verification"[^>]*>'
  curl -sS "https://$d/" | grep -o '<meta name="google-site-verification"[^>]*>'
done
```

## Примечание про регион

Google не требует отдельной настройки региона (в отличие от Яндекса). Для Яндекса
регион «Россия» уже задан в Вебмастере; при необходимости его можно проверить в
webmaster.yandex.ru → «Регион».

## Что уже сделано

- [x] Код рендерит `google-site-verification` (config.google + res.locals.googleVerify + head.ejs)
- [x] Переменные в `.env` (пустые, готовы под коды)
- [x] Контейнер пересобран, сайты работают (graceful degradation при пустом env)
- [x] robots.txt + sitemap.xml + sitemap_index.xml отдают 200 на обоих доменах
- [ ] (ваше действие) Вписать коды GSC в .env и подтвердить ресурсы
