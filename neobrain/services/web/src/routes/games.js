// =============================================================================
//  Роуты студии игр 5mb2. Контент — из БД (каталог игр + релизы + страницы),
//  поэтому новые игры/патчи/новости добавляются из админ-CMS без правки кода.
//  Страницы: / (главная), /catalog, /game/:slug, /releases, /blog, /gallery,
//            /about
// =============================================================================
const express = require("express");
const router = express.Router();
const config = require("../config");
const games = require("../controllers/gamesController");
const ah = require("../utils/asyncHandler");

// Делает res.locals.site доступным во ВСЕХ инклюдах (включая foot.ejs, куда
// раньше site никогда не передавался — из-за этого подвал всегда писал
// «© NeoBrain» даже на страницах игровой студии).
router.use((req, res, next) => {
  res.locals.site = "games";
  next();
});

// Главная: избранные игры + свежая лента.
// ah() — без него упавший await (напр. БД на секунду недоступна) валил бы
// ВЕСЬ web-процесс для всех пользователей разом, см. комментарий в index.js.
router.get(
  "/",
  ah(async (req, res) => {
    const [featured, items] = await Promise.all([games.featured(3), games.feed(8)]);
    res.render("games/home", {
      title: "5MB2 GAMES — инди-студия",
      description: "5MB2 GAMES — инди-студия: играй в браузерные игры бесплатно, следи за релизами и патчами.",
      user: req.user, featured, items,
    });
  })
);

// Каталог всех игр.
router.get(
  "/catalog",
  ah(async (req, res) => {
    res.render("games/catalog", {
      title: "Каталог игр — 5MB2 GAMES",
      description: "Каталог игр студии 5MB2: платформеры, гонки, головоломки. Играй прямо в браузере.",
      user: req.user, games: await games.catalog(),
    });
  })
);

// Страница конкретной игры: карточка игры + её патчи/релизы.
router.get(
  "/game/:slug",
  ah(async (req, res) => {
    const { game, releases } = await games.gamePage(req.params.slug);
    if (!game) return res.status(404).render("games/404", { title: "Игра не найдена", user: req.user });
    res.render("games/game", {
      title: `${game.title} — 5MB2 GAMES`,
      description: game.tagline || game.description?.replace(/<[^>]+>/g, "").slice(0, 160) || `${game.title} — игра студии 5MB2.`,
      ogImage: game.coverUrl || undefined,
      user: req.user, game, releases,
    });
  })
);

// Релизы и патчи.
router.get(
  "/releases",
  ah(async (req, res) => {
    const [releases, patches] = await Promise.all([games.byKind("release", 50), games.byKind("patch", 50)]);
    res.render("games/releases", { title: "Релизы и патчи", user: req.user, releases, patches });
  })
);

// Блог/новости.
router.get(
  "/blog",
  ah(async (req, res) => {
    res.render("games/blog", { title: "Блог", user: req.user, news: await games.byKind("news", 50) });
  })
);

// Галерея CSS-анимаций заменена на что-то с реальной пользой: продажа
// исходников/ассетов вышедших игр (см. запрос "толку от галереи нет,
// добавить продажу ассетов/исходников"). Старый адрес — 301, не 404.
router.get("/gallery", (req, res) => res.redirect(301, "/games/assets"));
router.get(
  "/assets",
  ah(async (req, res) => {
    res.render("games/assets", {
      title: "Ассеты и исходники — 5MB2 GAMES",
      description: "Купите исходный код или ассеты игр студии 5MB2 — добавьте свою графику и звук, выпустите свою версию.",
      user: req.user,
      games: await games.released(),
      assetSourcePriceRub: config.payments.assetSourcePriceRub,
    });
  })
);

// «Приколюшки» убрали (низкая ценность — кликер/конфетти без геймплея,
// см. запрос про что-то "посерьёзнее и масштабнее"). 301 — не 404, чтобы
// старые ссылки/закладки не упирались в пустоту.
router.get("/fun", (req, res) => res.redirect(301, "/games/catalog"));

// «О студии» — статическая страница из БД (CMS). Если не заполнена — дефолт.
router.get(
  "/about",
  ah(async (req, res) => {
    const page = await games.staticPage("about");
    res.render("games/about", {
      title: page?.title || "О студии — 5MB2 GAMES",
      description: "5MB2 GAMES — маленькая инди-студия. Контакты, отзывы игроков и то, что мы делаем.",
      user: req.user, page,
    });
  })
);

// --- Колокольчик уведомлений в шапке ---
// Раньше открывался маленьким JS-дропдауном — по фидбеку "уведомления — это
// страница или окно, а не мишура" переделано в обычную страницу: колокольчик
// теперь простая ссылка <a href="/games/updates">, работает даже без JS.
// /api/updates остаётся только для счётчика-бейджа (необязательное украшение).
router.get(
  "/updates",
  ah(async (req, res) => {
    res.render("games/updates", {
      title: "Обновления — 5MB2 GAMES",
      description: "Все релизы, патчи и новости студии 5MB2 в одном месте.",
      user: req.user,
      updates: await games.recentUpdates(50),
    });
  })
);
// Страница «Реквизиты» — отдельная, в стиле 5mb2 (games), а не neobrain.
router.get(
  "/requisites",
  (req, res) => res.render("games/legal-requisites", {
    title: "Реквизиты продавца — 5MB2 GAMES",
    description: "Реквизиты продавца (самозанятый) 5MB2 GAMES: ИНН, адрес, банковские реквизиты для выплат.",
    user: req.user, legal: config.legal,
  })
);

router.get(
  "/api/updates",
  ah(async (req, res) => {
    res.json({ ok: true, updates: await games.recentUpdates(10) });
  })
);

module.exports = router;
