# Списки URL для переобхода в Яндекс.Вебмастере

Инструмент: **Индексирование → Переобход страниц** (https://webmaster.yandex.ru/site/indexing/reindex/).
Лимит — ограниченное число страниц в сутки, обновляется ежедневно.
Списки актуальны на 30.08.2026, сверены с живым `sitemap.xml`.

## 1. neobrain.site (119 URL в sitemap) — приоритет новые страницы

Сначала отправьте самые важные новые страницы (вчера их не было в sitemap):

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

Остальные ~95 URL курсов — в `https://neobrain.site/sitemap.xml` (отправляйте частями в течение
нескольких дней, т.к. суточный лимит переобхода ограничен).

## 2. 5mb2.ru (16 URL — все страницы sitemap)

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

## Памятка

- На переобход НЕ отправляйте: robots.txt, favicon, sitemap.xml (для них есть свой раздел
  «Файлы Sitemap» — sitemap уже добавлен/будет добавлен).
- Статус «Заявка обработана» ≠ страница в поиске: данные обновляются в течение ~2 недель.
- Перед отправкой проверьте ответ сервера: `curl -o /dev/null -w "%{http_code}" <URL>` — должно быть 200.
