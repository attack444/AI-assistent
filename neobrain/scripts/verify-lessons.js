// Проверка обновлённого контента уроков NeoBrain Learn.
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const total = await prisma.lesson.count();
  const agg = await prisma.lesson.aggregate({
    _min: { content: true },
    _max: { content: true },
  });
  // Самая короткая длинная строка контента
  const lessons = await prisma.lesson.findMany({
    select: { slug: true, content: true, course: { select: { slug: true } } },
  });
  let minLen = Infinity;
  let minLesson = null;
  let short = 0;
  for (const l of lessons) {
    const len = l.content.trim().length;
    if (len < 150) {
      short++;
      console.log("SHORT:", l.course.slug, l.slug, len);
    }
    if (len < minLen) {
      minLen = len;
      minLesson = l.course.slug + "/" + l.slug;
    }
  }
  console.log("total lessons:", total);
  console.log("min content length:", minLen, "->", minLesson);
  console.log("lessons < 150 chars:", short);

  // Сэмплы: 2 урока, чтобы подтвердить новый контент.
  const samples = [
    { courseSlug: "python-start", lessonSlug: "hello-print" },
    { courseSlug: "production-stores", lessonSlug: "pwa-basics" },
    { courseSlug: "production-expo", lessonSlug: "expo-app-json" },
  ];
  for (const s of samples) {
    const l = await prisma.lesson.findFirst({
      where: { slug: s.lessonSlug, course: { slug: s.courseSlug } },
      select: { slug: true, content: true },
    });
    if (l) {
      console.log(
        "SAMPLE",
        s.courseSlug + "/" + l.slug,
        "len=" + l.content.trim().length,
        "start=" + JSON.stringify(l.content.trim().slice(0, 50))
      );
    } else {
      console.log("SAMPLE NOT FOUND:", s.courseSlug + "/" + s.lessonSlug);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
