// NeoBrain Learn — курсы программирования (публичные страницы + API).
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function lessonPayload(lesson, course) {
  return {
    id: lesson.id,
    slug: lesson.slug,
    title: lesson.title,
    content: lesson.content,
    sortOrder: lesson.sortOrder,
    starterFiles: lesson.starterFiles || [],
    checks: lesson.checks || [],
    course: course
      ? { slug: course.slug, title: course.title }
      : undefined,
  };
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
  res.json({ ok: true, courses });
}

async function coursePage(req, res) {
  const course = await prisma.course.findFirst({
    where: { slug: req.params.slug, published: true },
    include: { lessons: { orderBy: { sortOrder: "asc" } } },
  });
  if (!course) return res.status(404).render("partials/404", { title: "404", user: req.user });
  res.render("neobrain/learn-course", {
    title: `${course.title} — обучение NeoBrain`,
    description: course.description || `Курс «${course.title}»: практика в браузере, ИИ-наставник подсказывает и проверяет задания.`,
    user: req.user,
    course,
    site: "neobrain",
  });
}

async function lessonPage(req, res) {
  const course = await prisma.course.findFirst({
    where: { slug: req.params.slug, published: true },
  });
  if (!course) return res.status(404).render("partials/404", { title: "404", user: req.user });
  const lesson = await prisma.lesson.findFirst({
    where: { courseId: course.id, slug: req.params.lessonSlug },
  });
  if (!lesson) return res.status(404).render("partials/404", { title: "404", user: req.user });
  res.render("neobrain/learn-lesson", {
    title: `${lesson.title} — ${course.title}`,
    description: `Урок «${lesson.title}» курса «${course.title}»: практика в редакторе Studio с авто-проверкой задания.`,
    user: req.user,
    course,
    lesson,
    site: "neobrain",
  });
}

async function learnHome(req, res) {
  const courses = await prisma.course.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }],
    include: { _count: { select: { lessons: true } } },
  });
  const config = require("../config");
  res.render("neobrain/learn", {
    title: "Обучение программированию с ИИ — NeoBrain",
    description: "Курсы программирования с ИИ-наставником: практика прямо в браузере, базовые уроки бесплатны.",
    user: req.user,
    courses,
    site: "neobrain",
    educationAmountsRub: config.payments.educationAmountsRub,
  });
}

async function lessonDetail(req, res) {
  const course = await prisma.course.findFirst({
    where: { slug: req.params.courseSlug, published: true },
  });
  if (!course) return res.status(404).json({ ok: false, error: "Курс не найден" });
  const lesson = await prisma.lesson.findFirst({
    where: { courseId: course.id, slug: req.params.lessonSlug },
  });
  if (!lesson) return res.status(404).json({ ok: false, error: "Урок не найден" });
  res.json({ ok: true, lesson: lessonPayload(lesson, course) });
}

module.exports = { listCourses, coursePage, lessonPage, learnHome, lessonDetail };
