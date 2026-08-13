// =============================================================================
//  NeoBrain Learn — полный каталог курсов (от новичка до продвинутого).
//  ЗАПУСК: cd neobrain/services/web && node ../../scripts/seed-learn-curriculum.js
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
const prisma = new PrismaClient();

const CURRICULUM = require("./data/learn-curriculum.json");

async function upsertCourse(courseData) {
  const { lessons, ...courseFields } = courseData;
  const course = await prisma.course.upsert({
    where: { slug: courseFields.slug },
    update: {
      title: courseFields.title,
      description: courseFields.description,
      level: courseFields.level,
      track: courseFields.track,
      sortOrder: courseFields.sortOrder,
      published: true,
    },
    create: { ...courseFields, published: true },
  });

  for (const l of lessons) {
    await prisma.lesson.upsert({
      where: { courseId_slug: { courseId: course.id, slug: l.slug } },
      update: {
        title: l.title,
        content: l.content,
        sortOrder: l.sortOrder,
        starterFiles: l.starterFiles,
        checks: l.checks,
        kind: l.kind || "lesson",
        mentorGuide: l.mentorGuide || "",
      },
      create: {
        ...l,
        courseId: course.id,
        kind: l.kind || "lesson",
        mentorGuide: l.mentorGuide || "",
      },
    });
  }
  return course;
}

async function main() {
  let totalLessons = 0;
  for (const c of CURRICULUM) {
    const course = await upsertCourse(c);
    totalLessons += c.lessons.length;
    console.log(`  ✓ ${course.slug} — ${c.lessons.length} уроков`);
  }
  console.log(`NeoBrain Learn: ${CURRICULUM.length} курсов, ${totalLessons} уроков`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
