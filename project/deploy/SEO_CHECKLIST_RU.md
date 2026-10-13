# SEO после деплоя темы 1.8.0

## На VPS

```bash
cd /opt/ai-helper
git pull origin cursor/complete-ai-helper-17f9
bash project/deploy/sync-5mb2-theme.sh
bash project/deploy/create-ai-site.sh
```

Проверки:

```bash
curl -sS https://5mb2.ru/robots.txt
curl -sS https://5mb2.ru/ | grep -E 'description|ld\+json|SEO-продвижение' | head
curl -sS https://5mb2.ru/cabinet/ | grep -i 'noindex'
curl -sS -o /dev/null -w '%{http_code}\n' https://5mb2.ru/sitemap_index.xml
```

## В Вебмастерах (бесплатно)

Сайты обслуживает Node.js (seoFilesController.js), динамические `sitemap.xml`,
`sitemap_index.xml` и `robots.txt` доступны на обоих доменах и НЕ кешируются
nginx (neobrain-site.conf, location `~ ^/(robots\.txt|sitemap(_index)?\.xml)$`).
Каноническая карта — `sitemap.xml`; `sitemap_index.xml` — обёртка для обратной
совместимости (в неё ссылается Вебмастер).

### Яндекс.Вебмастер (webmaster.yandex.ru)
Инструкция сверена с актуальной документацией (yandex.ru/support/webmaster,
2026-08). Раздел «Зеркала» упразднён: Яндекс сам группирует адреса сайта в
«Главный и неглавные адреса», в поиске участвует только главный адрес.

1. **neobrain.site** — добавить, подтвердить через DNS (TXT-запись
   `yandex-verification:1e58779d59cc0fce` уже стоит) ИЛИ мета-тегом
   `1e58779d59cc0fce` (уже в `<head>`).
2. **5mb2.ru** — добавить, подтвердить мета-тегом
   `30ae2c77f32bcc83` (уже в `<head>`).
3. **Файлы Sitemap** — «Индексирование → Файлы Sitemap»
   (webmaster.yandex.ru/site/indexing/sitemap/): вписать
   `https://neobrain.site/sitemap.xml` и `https://5mb2.ru/sitemap.xml`,
   нажать **Добавить**. Статусы: OK / Редирект / Ошибка /
   Не проиндексирован / ^ (запрещён в robots.txt). Кнопка обновления —
   до 10 раз на хост (следующая попытка через 30 дней).
4. **Главный адрес (вместо «Зеркал»)** — «Мои сайты»: первый адрес в
   группе = главный (только он в поиске). У обоих доменов nginx уже делает
   301 `www` → без `www`, поэтому главным станет адрес без www. Если Яндекс
   предложит другой главный адрес — использовать инструмент «Переезд сайта».
5. **Регион** — «Представление в поиске → Региональность», блок «Вебмастер»,
   значок настроек: выбрать регион (для обоих — «Россия») и указать страницу
   с контактами. Модерация — от нескольких дней до двух недель.
   Для 5mb2.ru (игры, геонезависимо) регион не обязателен.
6. **Анализ robots.txt** — «Инструменты → Анализ robots.txt»
   (webmaster.yandex.ru/site/tools/robotstxt/): проверка запускается
   автоматически; блок «Доступ к страницам» показывает, обойдёт ли робот
   конкретный URL. Версии файла за 6 месяцев.
7. **Переобход страниц** — «Индексирование → Переобход страниц»: вставить
   URL главных и важных страниц (списки ниже) → **Отправить**. Статусы:
   В очереди / Заявка обработана / Ошибка. robots.txt, favicon и sitemap
   отправлять НЕ нужно (робот сам переобходит их).
8. **Проверка страницы** — «Индексирование → Проверка страницы»: код ответа,
   контент для робота, статус в поиске, мобильная адаптация.
9. **Права доступа** — «Настройки → Права доступа»: выдать роль
   (Владелец / Редактирование / Просмотр / Частичный доступ) второму аккаунту.
10. **Уведомления** — значок колокольчика внизу меню →
    webmaster.yandex.ru/notifications/ → **Настроить**: почта / сервис /
    Telegram / push; общие настройки для всех сайтов + отдельные для сайта
    (важно: уведомления о неглавном адресе не приходят).

#### Списки для переобхода (актуальные, из sitemap)

> Готовые списки для копирования — в отдельном файле: `URLS_NA_PEREOBHOD.md` (в этой же папке).

**neobrain.site** (119 URL — главные + все курсы). Приоритет — страницы, добавленные в
последних итерациях (`/agent`, `/deploy`, `/plans`, `/blog` + статьи) — их отправлять
в первую очередь:
```
https://neobrain.site/neobrain
https://neobrain.site/neobrain/agent
https://neobrain.site/neobrain/deploy
https://neobrain.site/neobrain/uslugi
https://neobrain.site/neobrain/examples
https://neobrain.site/neobrain/about
https://neobrain.site/neobrain/seo-tools
https://neobrain.site/neobrain/guides/first-apk
https://neobrain.site/neobrain/plans
https://neobrain.site/neobrain/chat
https://neobrain.site/neobrain/learn
https://neobrain.site/neobrain/blog
https://neobrain.site/neobrain/blog/kak-sdelat-sayt-vizitku-na-neobrain
https://neobrain.site/neobrain/blog/deply-sayta-iz-github-bez-nastroyki-servera
https://neobrain.site/neobrain/blog/besplatnyy-seo-audit-sayta-chto-proveryat
https://neobrain.site/neobrain/blog/oborot-sayt-v-prilozhenie-capacitor
https://neobrain.site/neobrain/blog/expovs-capacitor-chto-vybrat
https://neobrain.site/neobrain/blog/kak-dobavit-favicon-na-sayt
https://neobrain.site/neobrain/faq
https://neobrain.site/neobrain/login
https://neobrain.site/neobrain/oferta
https://neobrain.site/neobrain/privacy
https://neobrain.site/neobrain/refund
https://neobrain.site/neobrain/requisites
```
Остальные 95 URL курсов — см. `https://neobrain.site/sitemap.xml`.

**5mb2.ru** (16 URL):
```
https://5mb2.ru/
https://5mb2.ru/games/catalog
https://5mb2.ru/games/releases
https://5mb2.ru/games/blog
https://5mb2.ru/games/updates
https://5mb2.ru/games/assets
https://5mb2.ru/games/about
https://5mb2.ru/games/game/ocean-2048
https://5mb2.ru/games/game/pixel-quest
https://5mb2.ru/games/game/neon-racer
https://5mb2.ru/games/game/cube-lab
https://5mb2.ru/games/blog/devlog-fizika-kubov
https://5mb2.ru/games/blog/kak-rozhdaetsya-2048-na-dne-okeana
https://5mb2.ru/games/blog/neon-racer-beskonechnye-trasy
https://5mb2.ru/games/blog/pixel-quest-pervyy-apdeyt-lovushki
https://5mb2.ru/games/blog/cube-lab-fizika-kubov-balans
```

### Google Search Console
1. Открыть https://search.google.com/search-console → «Добавить ресурс» → тип **URL-префикс**.
2. Для каждого домена: `https://neobrain.site/` и `https://5mb2.ru/` (со слешем — так
   sitemap совпадёт с каноном, т.к. `/` у NeoBrain делает 301 на `/neobrain`).
3. Способ подтверждения — **«Тег HTML»**: GSC выдаст код вида
   `<meta name="google-site-verification" content="XXXX…">`. Скопировать `XXXX…`
   и вписать в `/opt/ai-helper/project/.env`:
   - `GOOGLE_VERIFY_NEOBRAIN=<код для neobrain.site>`
   - `GOOGLE_VERIFY_GAMES=<код для 5mb2.ru>`
   Затем пересобрать контейнер (`neobrain-web`) — мета-тег `google-site-verification`
   появится в `<head>` нужного домена (код уже задеплоен, см. config.google).
4. Нажать «Подтвердить» в GSC.
   **Альтернатива (уже развёрнута) — «Файл Google»**: GSC выдаст файл вида
   `googleXXXXXXXX.html`. Положить его содержимое в
   `/var/www/verification/<имя файла>` на VPS (nginx уже раздаёт его на обоих
   доменах из `location = /googleXXXXXXXX.html` в sites-enabled/neobrain-site.conf
   и sites-enabled/5mb2.ru — проверить: `curl https://<домен>/<файл>` должен дать 200).
   DNS-способ: TXT-запись `google-site-verification=XXXX…` на `@` (в REG.RU, как A-записи).
5. Указать sitemap `https://<домен>/sitemap.xml` (раздел «Файлы Sitemap»).

Проверка после настройки:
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

## Что сделано в теме

- Title/description под SEO-агентство (вместо старого «цифровые решения»)
- JSON-LD: Organization, FAQ, Service, Article, BreadcrumbList
- noindex `/cabinet/`, `/spasibo/`
- robots.txt: закрыты кабинет и спасибо
- alt у карточек услуг, крошки, related posts
- AI Helper: meta/OG/schema
- Динамические `sitemap.xml` (119 URL neobrain / 16 URL 5mb2) +
  `sitemap_index.xml` + `robots.txt` с блоком Yandex и Clean-param
- hreflang ru + `xmlns:xhtml` в sitemap обоих доменов
- Мета-тег верификации Яндекс.Вебмастера из env (разные коды для доменов)
- Google Search Console: механизм мета-тега из env (config.google) +
  раздача файла верификации `google84d5c87e9d7b7000.html` на обоих доменах
  (nginx `location =`, /var/www/verification) — HTTP 200
- 301-редиректы дублей главной: `/` → `/neobrain`, `/neobrain/` → `/neobrain`
  (SaaS); `/games` → `/` (игры) — единый канон, совпадает с sitemap
- www → non-www 301 на обоих доменах (nginx)
- nginx не кеширует robots/sitemap — правки видны сразу
- Списки для переобхода актуализированы по живому sitemap:
  neobrain.site 119 URL (добавлены `/agent`, `/deploy`, `/plans`, `/blog` + 6 статей),
  5mb2.ru 16 URL — готовы для вставки в Яндекс.Вебмастер
  («Индексирование → Переобход страниц»)
