// =============================================================================
//  Наполнение БД демо-данными: админ, клиент, проекты, релизы игр, немного
//  логов расхода токенов (чтобы дашборд был не пустой).
//  ЗАПУСК:  cd services/web && npm run seed   (или node ../../scripts/seed.js)
// =============================================================================
const path = require("path");
function reqPkg(name) {
  try {
    return require(name);
  } catch {
    return require(path.join(__dirname, "../services/web/node_modules", name));
  }
}
const { PrismaClient } = reqPkg("@prisma/client");
const bcrypt = reqPkg("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  const pass = await bcrypt.hash("password123", 10);

  // Админ (видит дашборд) и клиент (пользуется SaaS).
  const admin = await prisma.user.upsert({
    where: { email: "admin@neobrain.local" },
    update: {},
    create: { email: "admin@neobrain.local", passwordHash: pass, displayName: "Админ", role: "admin", balanceRub: 1000 },
  });
  const client = await prisma.user.upsert({
    where: { email: "client@neobrain.local" },
    update: {},
    create: { email: "client@neobrain.local", passwordHash: pass, displayName: "Клиент", role: "client", balanceRub: 500 },
  });

  // Проекты клиента.
  const p1 = await prisma.project.create({ data: { ownerId: client.id, name: "Лендинг курса", repoUrl: "https://github.com/example/landing", domain: "course.example" } });
  const p2 = await prisma.project.create({ data: { ownerId: client.id, name: "Магазин", repoUrl: "https://github.com/example/shop", domain: "shop.example" } });

  // --- Каталог игр студии 5MB2 (фирменный тёмно-зелёный стиль) ---
  const now = new Date();
  const games = [
    { slug: "pixel-quest", title: "Pixel Quest", tagline: "Ретро-платформер: собери монеты, добеги до флага", status: "released", featured: true, accent: "#76b900",
      description: "<p>Ретро-платформер про храброго пикселя: беги, прыгай по платформам, собирай монеты и не свались в пропасть. Первый уровень уже играбелен прямо в браузере — новые уровни в разработке.</p>",
      playUrl: "/static/games/play/pixel-quest/index.html" },
    { slug: "neon-racer", title: "Neon Racer", tagline: "Синтвейв-гонки по неоновым трассам", status: "soon", featured: true, accent: "#b6f000",
      description: "<p>Аркадные гонки с процедурными трассами и драйвовым саундтреком. Скоро.</p>" },
    { slug: "cube-lab", title: "Cube Lab", tagline: "Головоломки с кубами и физикой", status: "dev", featured: false, accent: "#38bdf8",
      description: "<p>Медитативные головоломки: двигай кубы, ломай физику, находи выход.</p>" },
  ];
  for (const g of games) {
    await prisma.game.upsert({ where: { slug: g.slug }, update: g, create: g });
  }

  // --- Релизы/патчи/новости (опубликованные) ---
  const releases = [
    { gameSlug: "pixel-quest", kind: "release", title: "Pixel Quest — первый уровень вышел!", version: "0.1.0", body: "Наша первая игра играбельна прямо в браузере: беги, прыгай, собирай монеты, добеги до флага. Новые уровни — в разработке." },
    { gameSlug: "neon-racer", kind: "announce", title: "Анонс Neon Racer", body: "Скоро — неоновые гонки с синтвейв-саундтреком." },
    { gameSlug: "cube-lab", kind: "news", title: "Девлог: физика кубов", body: "Небольшой рассказ, как мы делали «сочную» физику кубов." },
  ];
  for (const r of releases) {
    await prisma.gameRelease.create({ data: { ...r, published: true, publishedAt: now } });
  }

  // --- Страница «О студии» (CMS) ---
  await prisma.pageStatic.upsert({
    where: { site_slug: { site: "games", slug: "about" } },
    update: {},
    create: {
      site: "games",
      slug: "about",
      title: "О студии 5MB2",
      html: "<p class='lead'>5MB2 — небольшая инди-студия. Делаем короткие выразительные игры и честные патчи.</p>" +
        "<h2>Как мы работаем</h2><p>Идея → прототип → релиз → патчи по фидбеку игроков.</p>" +
        "<h2>Контакты</h2><p>hello@5mb2.ru · VK: 5mb2online</p>",
    },
  });

  // --- Курсы NeoBrain Learn ---
  const webCourse = await prisma.course.upsert({
    where: { slug: "web-basics" },
    update: {},
    create: {
      slug: "web-basics",
      title: "Веб с нуля",
      description: "HTML, CSS, JavaScript и деплой первого сайта в Studio.",
      level: "beginner",
      sortOrder: 1,
      published: true,
    },
  });
  const lessons = [
    {
      slug: "html-intro",
      title: "Что такое HTML",
      sortOrder: 1,
      content: `# HTML — структура страницы

Создай простую страницу с заголовком, абзацем и ссылкой.

**Задание:**
1. Добавь \`<title>\` с названием страницы
2. Внутри \`<body>\` — \`<h1>\`, \`<p>\` и \`<a href="...">\`
3. Нажми «Проверить» в Studio`,
      starterFiles: [
        {
          path: "index.html",
          content: `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Моя первая страница</title>
</head>
<body>
  <!-- Добавь h1, p и ссылку -->
</body>
</html>
`,
        },
      ],
      checks: [
        { type: "file_contains", path: "index.html", value: "<h1" },
        { type: "file_contains", path: "index.html", value: "<p" },
        { type: "file_contains", path: "index.html", value: "<a " },
        { type: "file_contains", path: "index.html", value: "<title>" },
      ],
    },
    {
      slug: "css-layout",
      title: "Вёрстка и CSS",
      sortOrder: 2,
      content: `# CSS — стили и отступы

Подключи отдельный файл стилей и оформи блок.

**Задание:**
1. Создай \`style.css\` с цветом текста или фона
2. Подключи его в \`index.html\` через \`<link rel="stylesheet">\`
3. Добавь класс на блок и стилизуй его`,
      starterFiles: [
        {
          path: "index.html",
          content: `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Мой сайт</title>
  <!-- подключи style.css -->
</head>
<body>
  <main class="card">
    <h1>Привет, мир</h1>
    <p>Это моя вёрстка.</p>
  </main>
</body>
</html>
`,
        },
        {
          path: "style.css",
          content: `/* Добавь стили для .card */
`,
        },
      ],
      checks: [
        { type: "file_exists", path: "style.css" },
        { type: "file_contains", path: "index.html", value: 'rel="stylesheet"' },
        { type: "file_contains", path: "index.html", value: "style.css" },
        { type: "file_matches", path: "style.css", pattern: "\\.(card|color|background|margin|padding)" },
      ],
    },
    {
      slug: "js-basics",
      title: "JavaScript основы",
      sortOrder: 3,
      content: `# JavaScript — интерактив

Добавь кнопку и скрипт, который меняет текст на странице.

**Задание:**
1. Кнопка с \`id="btn"\`
2. Файл \`main.js\`, подключённый перед \`</body>\`
3. По клику меняй текст в элементе с \`id="msg"\``,
      starterFiles: [
        {
          path: "index.html",
          content: `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>JS урок</title>
</head>
<body>
  <p id="msg">Нажми кнопку</p>
  <button type="button" id="btn">Клик</button>
  <!-- подключи main.js -->
</body>
</html>
`,
        },
        {
          path: "main.js",
          content: `// Найди #btn и #msg, добавь обработчик клика
`,
        },
      ],
      checks: [
        { type: "file_exists", path: "main.js" },
        { type: "file_contains", path: "index.html", value: "main.js" },
        { type: "file_contains", path: "index.html", value: 'id="btn"' },
        { type: "file_matches", path: "main.js", pattern: "(addEventListener|onclick|querySelector)" },
      ],
    },
  ];
  for (const l of lessons) {
    await prisma.lesson.upsert({
      where: { courseId_slug: { courseId: webCourse.id, slug: l.slug } },
      update: l,
      create: { ...l, courseId: webCourse.id },
    });
  }

  // Немного логов расхода токенов за последние дни (для графиков дашборда).
  const models = ["deepseek-chat", "claude-3-5-sonnet"];
  for (let d = 0; d < 7; d++) {
    for (let i = 0; i < 6; i++) {
      const model = models[Math.floor(Math.random() * models.length)];
      const promptTokens = 500 + Math.floor(Math.random() * 8000);
      const outputTokens = 200 + Math.floor(Math.random() * 2000);
      const costRub = model === "claude-3-5-sonnet" ? 3 + Math.random() * 6 : 0.2 + Math.random() * 1.2;
      await prisma.tokenLog.create({
        data: {
          userId: client.id,
          projectId: Math.random() > 0.5 ? p1.id : p2.id,
          taskType: Math.random() > 0.5 ? "agent" : "seo-audit",
          model,
          promptTokens,
          outputTokens,
          costRub: Math.round(costRub * 100) / 100,
          cached: Math.random() > 0.8,
          createdAt: new Date(Date.now() - d * 24 * 60 * 60 * 1000),
        },
      });
    }
  }

  console.log("Seed готов:");
  console.log("  admin@neobrain.local / password123 (роль admin)");
  console.log("  client@neobrain.local / password123 (роль client)");
}

main().finally(() => prisma.$disconnect());
