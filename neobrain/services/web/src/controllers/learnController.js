// NeoBrain Learn — курсы программирования (публичные страницы + API).
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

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
    title: course.title,
    user: req.user,
    course,
    site: "neobrain",
  });
}

async function learnHome(req, res) {
  const courses = await prisma.course.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }],
    include: { _count: { select: { lessons: true } } },
  });
  res.render("neobrain/learn", { title: "Обучение", user: req.user, courses, site: "neobrain" });
}

module.exports = { listCourses, coursePage, learnHome };
