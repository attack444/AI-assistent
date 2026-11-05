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
const authGameC = require("../controllers/authGameController");
const yandexGameC = require("../controllers/yandexGameOauthController");
const gamePaymentC = require("../controllers/gamePaymentController");
const gameWalletC = require("../controllers/gameWalletController");
const achievementsC = require("../controllers/achievementsController");
const gamePlayC = require("../controllers/gamePlayController");
const vkGrantsC = require("../controllers/vkGrantsController");
const { loadGameUser, requireGameAuth } = require("../middleware/authGame");
const { csrfCheck } = require("../middleware/security");
const { validate } = require("../middleware/validate");
const { rateLimit } = require("../middleware/quota");

// Делает res.locals.site доступным во ВСЕХ инклюдах (включая foot.ejs, куда
// раньше site никогда не передавался — из-за этого подвал всегда писал
// «© NeoBrain» даже на страницах игровой студии).
// Прикрепляем req.gameUser из куки nb_game_session — на всех /games-страницах.
// Отдельно от req.user (neobrain): игрок и клиент SaaS — разные аккаунты.
router.use(loadGameUser);

// Делает res.locals.site и res.locals.gameUser доступными во ВСЕХ инклюдах
// (head.ejs, foot.ejs и т.д.). gameUser нужен шапке, чтобы показать «Войти»
// или имя игрока с кнопкой «Выйти».
router.use((req, res, next) => {
  res.locals.site = "games";
  res.locals.gameUser = req.gameUser;
  next();
});

// Главная: избранные игры + свежая лента.
// ah() — без него упавший await (напр. БД на секунду недоступна) валил бы
// ВЕСЬ web-процесс для всех пользователей разом, см. комментарий в index.js.
router.get(
  "/",
  ah(async (req, res) => {
    // B2: топ игроков «Океана 2048» — соцдоказательство на главной.
    // leaderboardFor вернёт null, если игроков ещё нет — шаблон скроет блок.
    const [featured, items, stats, oceanLeaderboard] = await Promise.all([
      games.featured(10),
      games.feed(8),
      games.stats(),
      games.leaderboardFor("ocean-2048", 5),
    ]);
    res.render("games/home", {
      title: "Бесплатные браузерные игры онлайн — 5MB2 GAMES",
      description: "Бесплатные браузерные игры 5MB2: играй онлайн без скачивания и регистрации. Инди-студия публикует свои браузерные игры, доступные также в VK, OK и мобильных сторах.",
      user: req.user, featured, items, stats,
      oceanLeaderboard,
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
    const { game, releases, leaderboard } = await games.gamePage(req.params.slug);
    if (!game) return res.status(404).render("games/404", { title: "Игра не найдена", user: req.user });
    res.render("games/game", {
      title: `${game.title} — 5MB2 GAMES`,
      description: game.tagline || game.description?.replace(/<[^>]+>/g, "").slice(0, 160) || `${game.title} — игра студии 5MB2.`,
      ogImage: game.coverUrl || undefined,
      user: req.user, game, releases, leaderboard,
    });
  })
);

// Релизы и патчи.
router.get(
  "/releases",
  ah(async (req, res) => {
    const [releases, patches] = await Promise.all([games.byKind("release", 50), games.byKind("patch", 50)]);
    res.render("games/releases", {
      title: "Релизы и патчи — 5MB2 GAMES",
      description: "Релизы и патчи игр студии 5MB2: что вышло, что обновили, версии и изменения.",
      user: req.user, releases, patches,
    });
  })
);

// Блог/новости. Волна 7: лента с перелинковкой на отдельные статьи и курсы.
router.get(
  "/blog",
  ah(async (req, res) => {
    const news = await games.articles(50);
    res.render("games/blog", {
      title: "Блог студии — 5MB2 GAMES",
      description: "Новости и блог инди-студии 5MB2: анонсы, дневники разработки и истории создания игр.",
      user: req.user, news,
    });
  })
);

// Волна 7: отдельная страница статьи — свой URL, title/description/canonical
// и перелинковка с курсами NeoBrain Learn. Раньше весь блог был одной
// страницей без отдельных адресов, и индексировать каждую новость было нечего.
router.get(
  "/blog/:slug",
  ah(async (req, res) => {
    const article = await games.articleBySlug(req.params.slug);
    if (!article) return res.status(404).render("games/404", { title: "Статья не найдена", user: req.user });
    const plain = (article.body || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const description = plain.slice(0, 160);
    const { linkedCourse, relatedGame } = await games.articleContext(article);
    res.render("games/blog-post", {
      title: `${article.title} — 5MB2 GAMES`,
      description: description || "Новость студии 5MB2 GAMES.",
      ogImage: article.coverUrl || undefined,
      user: req.user,
      article,
      relatedGame,
      linkedCourse,
    });
  })
);

// Продажа ассетов и исходников отложена — фокус на браузерных играх и
// обратной связи от игроков (см. обсуждение архитектуры). Старые адреса —
// 301 на каталог, чтобы закладки не упирались в 404. Если фича вернётся —
// просто восстановим рендер games/assets и ссылки в шаблонах.
router.get("/gallery", (req, res) => res.redirect(301, "/games/catalog"));
router.get("/assets",  (req, res) => res.redirect(301, "/games/catalog"));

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
// Политика конфиденциальности 5mb2: описывает cookie, аналитику, анонимный
// playerKey, отсутствие аккаунтов и задел под будущие донаты.
router.get(
  "/oferta",
  (req, res) => res.render("games/legal-oferta", {
    title: "Публичная оферта",
    description: "Договор купли-продажи 5MB2 кредитов",
    user: req.user, legal: config.legal, site: "games",
  })
);

// Политика конфиденциальности 5mb2
router.get(
  "/privacy",
  (req, res) => res.render("games/legal-privacy", {
    title: "Политика конфиденциальности — 5MB2 GAMES",
    description: "Как 5MB2 GAMES обращается с данными игроков: cookie, аналитика, анонимные рекорды.",
    user: req.user, legal: config.legal, site: "games",
  })
);

// Пользовательское соглашение 5mb2: правила использования сайта и игр.
router.get(
  "/terms",
  (req, res) => res.render("games/legal-terms", {
    title: "Пользовательское соглашение — 5MB2 GAMES",
    description: "Правила использования сайта 5mb2.ru и браузерных игр 5MB2.",
    user: req.user, legal: config.legal, site: "games",
  })
);

// Правила использования 5MB2 кредитов: что такое ₡, как пополнить и потратить,
// почему нельзя вернуть в рублях, что при удалении аккаунта.
router.get(
  "/credits",
  (req, res) => res.render("games/legal-credits", {
    title: "Правила 5MB2 кредитов — 5MB2 GAMES",
    description: "Как работают внутренние баллы 5MB2 кредитов (₡): пополнение, обмен на игровую валюту, срок действия.",
    user: req.user, legal: config.legal, site: "games",
  })
);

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

// =============================================================================
//  /games-api — API игрового контура 5mb2 (auth, рекорды, будущие платежи).
//  csrfCheck глобально: как в neobrain.api, все POST под CSRF-токеном.
// =============================================================================
// VK grants: подпись launch params заменяет CSRF (запрос идёт из iframe VK).
const vkApi = express.Router();
vkApi.post("/vk/grants/list", rateLimit({ windowSec: 60, max: 60 }), vkGrantsC.requireVkUser, ah(vkGrantsC.list));
vkApi.post("/vk/grants/claim", rateLimit({ windowSec: 60, max: 30 }), vkGrantsC.requireVkUser, ah(vkGrantsC.claim));

const api = express.Router();
api.use(loadGameUser);  // req.gameUser для /auth/me
api.use(csrfCheck);     // защита от CSRF на всех POST/PUT/DELETE

// Регистрация игрока (email/пароль). Rate-limit — против подбора.
api.post(
  "/auth/register",
  rateLimit({ windowSec: 60, max: 10 }),
  validate(authGameC.registerSchema),
  ah(authGameC.register)
);

// Вход игрока.
api.post(
  "/auth/login",
  rateLimit({ windowSec: 60, max: 10 }),
  validate(authGameC.loginSchema),
  ah(authGameC.login)
);

// Выход.
api.post("/auth/logout", ah(authGameC.logout));

// Текущий игрок (для game.js и кабинета). 401 если гость.
api.get("/auth/me", ah(authGameC.me));

// Вход через Яндекс ID: фронт делает GET → получает { url } → редиректит.
// Сам обмен code на сессию — в /games/oauth/yandex/callback (ниже).
api.get("/auth/yandex/auth-url", ah(yandexGameC.authUrl));

// Перенос анонимных рекордов в аккаунт. Вызывается один раз при первом
// сабмите после логина, чтобы старые партии не потерялись.
api.post(
  "/auth/adopt-anonymous",
  rateLimit({ windowSec: 60, max: 20 }),
  validate(authGameC.adoptAnonymousSchema),
  ah(authGameC.adoptAnonymous)
);

// ===== Платежи Robokassa и начисления жемчуга =====

// Создать чек на донат. Требует входа (иначе некуда начислять жемчуг).
api.post(
  "/payments/robokassa/create",
  requireGameAuth,
  rateLimit({ windowSec: 60, max: 10 }),
  ah(gamePaymentC.createCheckout)
);

// Невыданные начисления жемчуга для текущего игрока.
api.get("/me/grants", ah(gamePaymentC.listGrants));

// Игра подтверждает, что забрала жемчуг (чтобы не начислить дважды).
api.post("/me/grants/consume", ah(gamePaymentC.consumeGrants));

// ===== Приём партий (история + статистика) =====
// Игра шлёт при Game Over/Win, только если игрок залогинен.
api.post(
  "/plays",
  requireGameAuth,
  rateLimit({ windowSec: 60, max: 30 }),
  ah(gamePlayC.record)
);

// ===== Кошелёк 5MB2 кредитов (₡) =====

// Баланс кредитов + история + список доступных пакетов пополнения.
api.get("/me/wallet", ah(gameWalletC.getBalance));

// Создать чек на пополнение. Body: { packId } или { customAmount }.
api.post(
  "/wallet/checkout",
  requireGameAuth,
  rateLimit({ windowSec: 60, max: 10 }),
  ah(gameWalletC.createCheckout)
);

// Обмен кредитов на жемчуг в игре (курс 1₡ = 10🦪).
api.post(
  "/wallet/exchange",
  requireGameAuth,
  rateLimit({ windowSec: 60, max: 20 }),
  ah(gameWalletC.exchangeToPearls)
);

// Реферальная программа: ссылка + статистика.
api.get("/me/referral", ah(gameWalletC.getReferral));
api.get("/me/achievements", ah(achievementsC.getMe));

// =============================================================================
//  Страницы auth на самом 5mb2:
// =============================================================================
// OAuth-колбэк Яндекса для игрового контура. GET от oauth.yandex.ru с code+state.
// Под CSRF не нужен (кросс-доменный редирект), защита — через Redis-state.
router.get("/oauth/yandex/callback", ah(yandexGameC.callback));

// Страницы возврата после оплаты Robokassa. Result URL (вебхук для начисления)
// общий с neobrain — /api/payments/robokassa/result (см. paymentController).
// Сюда игрок попадает только после успешной/неудачной оплаты в браузере.
router.get("/payment/success", (req, res) => {
  res.render("games/payment-result", {
    title: "Оплата прошла успешно — 5MB2 GAMES",
    ok: true,
    user: req.user, gameUser: req.gameUser,
  });
});
router.get("/payment/fail", (req, res) => {
  res.render("games/payment-result", {
    title: "Оплата не выполнена — 5MB2 GAMES",
    ok: false,
    user: req.user, gameUser: req.gameUser,
  });
});

router.get("/login", (req, res) => {
  if (req.gameUser) return res.redirect("/games/cabinet");

  // Реферальная программа: ?ref=КОД → cookie nb_game_ref (7 дней).
  // При регистрации authGameController.register обработает cookie:
  // начислит бонусы пригласившему (+100₡) и новому (+50₡).
  const ref = String(req.query.ref || "").trim().toLowerCase();
  if (ref && ref.length >= 4 && ref.length <= 32) {
    res.cookie("nb_game_ref", ref, {
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 дней
      sameSite: "lax",
      path: "/",
      httpOnly: false, // читается только сервером, но пусть будет прозрачно
    });
  }

  res.render("games/login", {
    title: "Вход в аккаунт игрока — 5MB2 GAMES",
    description: "Войдите в аккаунт 5MB2, чтобы сохранять рекорды и получать достижения.",
    user: req.user, gameUser: req.gameUser,
  });
});

router.get("/register", (req, res) => {
  if (req.gameUser) return res.redirect("/games/cabinet");
  res.render("games/register", {
    title: "Регистрация игрока — 5MB2 GAMES",
    description: "Создайте аккаунт 5MB2, чтобы сохранять рекорды под своим именем.",
    user: req.user, gameUser: req.gameUser,
  });
});

// Кабинет игрока: рекорды, топ, история. Пока — минимальная версия,
// развивать будем по мере надобности (см. обсуждение архитектуры).
router.get("/cabinet", requireGameAuth, ah(async (req, res) => {
  const prisma = require("../db");
  const [scores, wallet, transactions, plays, playsCount, playsAgg] = await Promise.all([
    prisma.gameScore.findMany({
      where: { playerKey: `gameUser:${req.gameUser.id}` },
      orderBy: [{ updatedAt: "desc" }],
      take: 50,
    }),
    gameWalletC.ensureWallet(req.gameUser.id),
    prisma.gameWalletTransaction.findMany({
      where: { gameUserId: req.gameUser.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, kind: true, amountCoins: true, balanceAfter: true, meta: true, createdAt: true },
    }),
    prisma.gamePlay.findMany({
      where: { gameUserId: req.gameUser.id },
      orderBy: { playedAt: "desc" },
      take: 20,
    }),
    prisma.gamePlay.count({ where: { gameUserId: req.gameUser.id } }),
    prisma.gamePlay.aggregate({
      where: { gameUserId: req.gameUser.id },
      _sum: { score: true },
      _max: { score: true },
    }),
  ]);
  const totalScore = playsAgg._sum.score || 0;
  const avgScore = playsCount > 0 ? Math.round(totalScore / playsCount) : 0;
  const bestScore = playsAgg._max.score || 0;
  const allAch = await prisma.gameAchievement.findMany({ orderBy: { order: "asc" } });
  const userAch = await prisma.gameUserAchievement.findMany({ where: { gameUserId: req.gameUser.id } });
  const unlockedCodes = new Set(userAch.map(u => u.achievementCode));
  const achievements = allAch.map(a => ({ ...a, unlocked: unlockedCodes.has(a.code) }));

  res.render("games/cabinet", { achievements,
    title: "Личный кабинет — 5MB2 GAMES",
    description: "Ваши рекорды, кредиты и статистика в играх 5MB2.",
    user: req.user, gameUser: req.gameUser,
    scores, wallet, transactions, plays,
    coinPacks: gameWalletC.COIN_PACKS,
    stats: { playsCount, avgScore, bestScore },
  });
}));

module.exports = { pages: router, api, vkApi };
