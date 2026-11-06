// NeoBrain Learn — курсы программирования (публичные страницы + API).
const { z } = require("zod");
const prisma = require("../db");
const llm = require("../llm");
const { runChecks } = require("../learnChecks");
const { runLearnPython } = require("../queue");
const learnGamification = require("../learnGamification");
const { recordEvent } = require("../utils/analytics");
const { markdownToHtml } = require("../utils/markdown");

const TRACKS = {
  projects: { title: "Реальные проекты", hint: "Соберите готовые кейсы по шагам — вы уже подготовлены базовыми уроками" },
  production: {
    title: "Путь в продакшен",
    hint: "Capacitor и Expo в практике, деплой через NeoBrain — до App Store / Google Play",
  },
  foundations: { title: "Основы программирования", hint: "Python, логика, алгоритмы" },
  web: { title: "Веб-разработка", hint: "HTML, CSS, JavaScript, интерфейсы" },
  backend: { title: "Бэкенд", hint: "Серверы, API, данные" },
  patterns: { title: "Паттерны и практики", hint: "Чистый код, типовые решения" },
  architecture: { title: "Архитектура", hint: "Структура систем, масштабирование" },
  devops: { title: "Git и DevOps", hint: "Версии, CI/CD, деплой" },
};

const LEVEL_LABELS = {
  beginner: "Новичок",
  intermediate: "Средний",
  advanced: "Продвинутый",
};

const fileSchema = z.object({
  path: z.string().min(1).max(200),
  content: z.string().max(100000),
});

const checkSchema = z.object({
  courseSlug: z.string().min(1).max(100),
  lessonSlug: z.string().min(1).max(100),
  files: z.array(fileSchema).min(1).max(20),
});

const mentorSchema = z.object({
  courseSlug: z.string().min(1).max(100),
  lessonSlug: z.string().min(1).max(100),
  message: z.string().min(2).max(2000),
  files: z.array(fileSchema).max(20).optional(),
  checkResults: z
    .array(z.object({ ok: z.boolean(), message: z.string().max(500) }))
    .max(30)
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(12)
    .optional(),
});

const MENTOR_SYSTEM = `Ты — доброжелательный ИИ-наставник NeoBrain Learn. Стиль как в Mimo:
короткие шаги, один фокус на ответ, простые слова, примеры из задания ученика.
Объясняй по-русски. Не выдавай готовое решение целиком — направляй подсказками и
вопросами, чтобы ученик сам дописал код. Если ученик ошибился — объясни почему и
что попробовать. Если задание выполнено — похвали и коротко резюмируй, что усвоили.`;

const MENTOR_SYSTEM_PROJECT = `Ты — ИИ-наставник на РЕАЛЬНОМ проекте NeoBrain Learn. Ученик уже прошёл базовые уроки
и готов писать код — не отпугивай объёмом, дай чувство «я могу это собрать».

Как отвечать:
1. Объясняй ПОЧЕМУ так пишут в индустрии (правило, паттерн, а не «так сказали»).
2. Отделяй «что запомнить» (например: append vs write в файлах) от «что можно гуглить».
3. Подскажи, на что смотреть в СВОЕМ коде ученика — конкретно по файлам.
4. Если ученик не знает с чего начать — дай 2–3 микро-шаги, не целое решение.
5. Успокой: ошибки нормальны, проект по шагам — так работают джуны в команде.
6. Не выдавай полный готовый файл — только фрагменты 1–3 строк как пример идеи.`;

const MENTOR_SYSTEM_PRODUCTION = `Ты — наставник на ПУТИ В ПРОДАКШЕН NeoBrain Learn. Ученик хочет дойти до реальных
приложений в App Store / Google Play и полноценных сайтов — поддерживай мотивацию, но
будь честен: это марафон, не один урок.

Как отвечать:
1. Связывай шаг с реальными продуктами (сайт NeoBrain, игры 5mb2, PWA, Capacitor, Expo).
2. Объясни порядок: веб в браузере → PWA → Capacitor (обёртка веба) ИЛИ Expo/RN (нативный UI) → сторы.
3. Capacitor: webDir, cap sync, TestFlight / Play internal — веб-код почти не меняется.
4. Expo: View/Text, навигация, app.json, eas build/submit — облачная сборка без своего Mac на старте.
5. NeoBrain deploy: выложить лендинг/todo на платформу → portfolio + хостинг для Capacitor.
6. MVP важнее «идеального приложения» — одна работающая фича в v1.
7. Юридика и privacy policy — не бюрократия, а часть релиза.
8. Не обещай «за день в сторе» — опиши реальные этапы.
9. Подскажи, какие проекты из каталога NeoBrain Learn уже portfolio-ready.`;

function buildMentorSystem(pair) {
  const lesson = pair.lesson;
  const isProject = lesson.kind === "project" || pair.course.track === "projects";
  const isProduction = pair.course.track === "production";
  let base = MENTOR_SYSTEM;
  if (isProduction) base = MENTOR_SYSTEM_PRODUCTION;
  else if (isProject) base = MENTOR_SYSTEM_PROJECT;
  const guide = String(lesson.mentorGuide || "").trim();
  if (guide) return `${base}\n\nПедагогическая подсказка для этого шага (используй, не копируй ученику дословно):\n${guide}`;
  return base;
}

function lessonPayload(lesson, course) {
  const isProject = lesson.kind === "project" || course?.track === "projects";
  const isProduction = course?.track === "production";
  return {
    id: lesson.id,
    slug: lesson.slug,
    title: lesson.title,
    content: lesson.content,
    kind: lesson.kind || "lesson",
    isProject,
    isProduction,
    mentorGuide: lesson.mentorGuide || "",
    sortOrder: lesson.sortOrder,
    starterFiles: lesson.starterFiles || [],
    checks: lesson.checks || [],
    course: course
      ? { slug: course.slug, title: course.title, track: course.track, level: course.level }
      : undefined,
  };
}

async function findLessonPair(courseSlug, lessonSlug) {
  const course = await prisma.course.findFirst({
    where: { slug: courseSlug, published: true },
  });
  if (!course) return null;
  const lesson = await prisma.lesson.findFirst({
    where: { courseId: course.id, slug: lessonSlug },
  });
  if (!lesson) return null;
  return { course, lesson };
}

async function markPassed(userId, lessonId) {
  await prisma.lessonProgress.upsert({
    where: { userId_lessonId: { userId, lessonId } },
    update: { passed: true, passedAt: new Date() },
    create: { userId, lessonId, passed: true, passedAt: new Date() },
  });
}

async function listCourses(_req, res) {
  const courses = await prisma.course.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    include: {
      lessons: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, slug: true, title: true, sortOrder: true },
      },
    },
  });
  res.json({ ok: true, courses, tracks: TRACKS });
}

async function coursePage(req, res) {
  const course = await prisma.course.findFirst({
    where: { slug: req.params.slug, published: true },
    include: { lessons: { orderBy: { sortOrder: "asc" } } },
  });
  if (!course) return res.status(404).render("partials/404", { title: "404", user: req.user });

  let passedIds = new Set();
  if (req.user) {
    const rows = await prisma.lessonProgress.findMany({
      where: { userId: req.user.id, passed: true, lessonId: { in: course.lessons.map((l) => l.id) } },
      select: { lessonId: true },
    });
    passedIds = new Set(rows.map((r) => r.lessonId));
  }

  res.render("neobrain/learn-course", {
    title: `${course.title} — обучение NeoBrain`,
    description:
      course.description || `Курс «${course.title}»: практика в браузере, ИИ-наставник подсказывает и проверяет задания.`,
    user: req.user,
    course,
    passedIds: [...passedIds],
    trackMeta: TRACKS[course.track] || null,
    levelLabel: LEVEL_LABELS[course.level] || course.level,
    site: "neobrain",
  });
}

async function lessonPage(req, res) {
  const pair = await findLessonPair(req.params.slug, req.params.lessonSlug);
  if (!pair) return res.status(404).render("partials/404", { title: "404", user: req.user });
  const { course, lesson } = pair;

  let passed = false;
  let learnProfile = null;
  if (req.user) {
    const row = await prisma.lessonProgress.findUnique({
      where: { userId_lessonId: { userId: req.user.id, lessonId: lesson.id } },
    });
    passed = row?.passed || false;
    learnProfile = await learnGamification.recordVisit(req.user.id, course.slug, lesson.slug);
  }

  const siblings = await prisma.lesson.findMany({
    where: { courseId: course.id },
    orderBy: { sortOrder: "asc" },
    select: { slug: true, title: true, sortOrder: true },
  });
  const idx = siblings.findIndex((s) => s.slug === lesson.slug);
  const prevLesson = idx > 0 ? siblings[idx - 1] : null;
  const nextLesson = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;

  const fullLessonTitle = `${lesson.title} — ${course.title}`;
  res.render("neobrain/learn-lesson", {
    title: fullLessonTitle.length > 65 ? lesson.title : fullLessonTitle,
    description: `Урок «${lesson.title}» курса «${course.title}»: практика в редакторе с авто-проверкой и ИИ-наставником.`,
    user: req.user,
    course,
    lesson,
    passed,
    prevLesson,
    nextLesson,
    lessonJson: JSON.stringify(lessonPayload(lesson, course)),
    lessonContentHtml: markdownToHtml(lesson.content || ""),
    learnProfile,
    site: "neobrain",
  });
}

async function learnHome(req, res) {
  const courses = await prisma.course.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }],
    include: {
      lessons: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, slug: true, title: true },
      },
      _count: { select: { lessons: true } },
    },
  });

  let passedByLesson = {};
  let learnProfile = null;
  if (req.user) {
    // Отметка для честного quick start на Dashboard: справка/обучение открыты.
    prisma.user.update({ where: { id: req.user.id }, data: { helpVisitedAt: new Date() } }).catch(() => {});
    const rows = await prisma.lessonProgress.findMany({
      where: { userId: req.user.id, passed: true },
      select: { lessonId: true },
    });
    passedByLesson = Object.fromEntries(rows.map((r) => [r.lessonId, true]));
    const profile = await learnGamification.getOrCreateProfile(req.user.id);
    learnProfile = learnGamification.profilePayload(profile);
  }

  const byTrack = {};
  for (const c of courses) {
    const track = c.track || "web";
    if (!byTrack[track]) byTrack[track] = [];
    const lessonIds = c.lessons.map((l) => l.id);
    const done = lessonIds.filter((id) => passedByLesson[id]).length;
    // Прогресс нужен и в плоском courses (карточки learn-v2), и в byTrack.
    c.progressDone = done;
    c.progressTotal = lessonIds.length;
    byTrack[track].push(c);
  }

  const config = require("../config");
  res.render("neobrain/learn-v2", {
    title: "Обучение программированию с ИИ — практика в браузере | NeoBrain",
    description:
      "Курсы программирования с ИИ-наставником: практика прямо в браузере, от новичка до продвинутого. Проекты, проверка кода и путь до App Store и Google Play.",
    user: req.user,
    courses,
    byTrack,
    tracks: TRACKS,
    levelLabels: LEVEL_LABELS,
    learnProfile,
    site: "neobrain",
    _site: "neobrain",
    _layout: req.user ? "app" : undefined,
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/learn",
    educationAmountsRub: config.payments.educationAmountsRub,
  });
}

async function lessonDetail(req, res) {
  const pair = await findLessonPair(req.params.courseSlug, req.params.lessonSlug);
  if (!pair) return res.status(404).json({ ok: false, error: "Урок не найден" });
  res.json({ ok: true, lesson: lessonPayload(pair.lesson, pair.course) });
}

async function checkLesson(req, res) {
  const { courseSlug, lessonSlug, files } = req.body;
  const pair = await findLessonPair(courseSlug, lessonSlug);
  if (!pair) return res.status(404).json({ ok: false, error: "Урок не найден" });

  const checks = pair.lesson.checks || [];
  // Python-код исполняется только в worker (docker --network none). Локального
  // fallback в web больше нет: при недоступной очереди проверка честно падает.
  const result = await runChecks(checks, files, { pythonRunner: runLearnPython });

  let gamification = null;
  if (result.passed && req.user) {
    gamification = await learnGamification.awardOnPass(req.user.id, pair.lesson.id);
  }
  if (result.passed) recordEvent(req, res, "lesson_completed", { courseSlug, lessonSlug });

  res.json({
    ok: true,
    passed: result.passed,
    results: result.results,
    lessonId: pair.lesson.id,
    gamification,
  });
}

async function askMentor(req, res) {
  const { courseSlug, lessonSlug, message, files, checkResults, history } = req.body;
  const pair = await findLessonPair(courseSlug, lessonSlug);
  if (!pair) return res.status(404).json({ ok: false, error: "Урок не найден" });

  const fileSummary = (files || [])
    .slice(0, 8)
    .map((f) => `--- ${f.path} ---\n${String(f.content || "").slice(0, 2500)}`)
    .join("\n\n");

  const checksSummary = (checkResults || [])
    .filter((r) => !r.ok)
    .map((r) => r.message)
    .join("; ");

  const context = [
    `Курс: ${pair.course.title} (${pair.course.level}, трек ${pair.course.track})`,
    `Урок: ${pair.lesson.title}`,
    `Задание:\n${String(pair.lesson.content || "").slice(0, 3000)}`,
    fileSummary ? `Код ученика:\n${fileSummary}` : "",
    checksSummary ? `Не прошли проверки: ${checksSummary}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const messages = [
    { role: "system", content: `${buildMentorSystem(pair)}\n\nКонтекст урока:\n${context}` },
  ];
  for (const h of history || []) {
    messages.push({ role: h.role, content: h.content });
  }
  messages.push({ role: "user", content: message });

  let response;
  try {
    const result = await llm.complete({
      taskType: "learn_mentor",
      messages,
      userId: req.user?.id,
    });
    response = result.text;
  } catch (err) {
    response =
      "Сейчас не могу ответить — попробуйте через минуту. Пока перечитайте задание и проверьте код по шагам из урока.";
  }

  res.json({ ok: true, response });
  recordEvent(req, res, "mentor_asked", { courseSlug, lessonSlug });
}

async function myProgress(req, res) {
  const rows = await prisma.lessonProgress.findMany({
    where: { userId: req.user.id, passed: true },
    select: { lessonId: true, passedAt: true },
  });
  const profile = await learnGamification.getOrCreateProfile(req.user.id);
  res.json({
    ok: true,
    passedLessonIds: rows.map((r) => r.lessonId),
    items: rows,
    profile: learnGamification.profilePayload(profile),
  });
}

async function myProfile(req, res) {
  const profile = await learnGamification.getOrCreateProfile(req.user.id);
  res.json({ ok: true, profile: learnGamification.profilePayload(profile) });
}

module.exports = {
  TRACKS,
  LEVEL_LABELS,
  listCourses,
  coursePage,
  lessonPage,
  learnHome,
  lessonDetail,
  checkSchema,
  mentorSchema,
  checkLesson,
  askMentor,
  myProgress,
  myProfile,
};
