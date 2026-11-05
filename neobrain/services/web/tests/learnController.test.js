jest.mock("../src/db", () => ({
  course: { findFirst: jest.fn(), findMany: jest.fn() },
  lesson: { findFirst: jest.fn(), findMany: jest.fn() },
  lessonProgress: { findMany: jest.fn(), findUnique: jest.fn(), upsert: jest.fn() },
}));
jest.mock("../src/llm", () => ({ complete: jest.fn() }));
jest.mock("../src/learnChecks", () => ({ runChecks: jest.fn() }));
jest.mock("../src/queue", () => ({ runLearnPython: jest.fn() }));
jest.mock("../src/learnGamification", () => ({
  awardOnPass: jest.fn(),
  recordVisit: jest.fn(),
  getOrCreateProfile: jest.fn(),
  profilePayload: jest.fn((p) => p),
}));
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/utils/markdown", () => ({ markdownToHtml: jest.fn((x) => x) }));
jest.mock("../src/config", () => ({ payments: { educationAmountsRub: [100] } }));

const prisma = require("../src/db");
const llm = require("../src/llm");
const checks = require("../src/learnChecks");
const gamification = require("../src/learnGamification");
const c = require("../src/controllers/learnController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    render(view, data) { this.view = view; this.data = data; return this; },
  };
}
const req = (body = {}, params = {}) => ({ body, params, user: { id: "u1" } });
const course = {
  id: "c1", slug: "web", title: "Web", description: "d", level: "beginner",
  track: "web", lessons: [{ id: "l1", slug: "intro", title: "Intro", checks: [] }],
};
const lesson = {
  id: "l1", slug: "intro", title: "Intro", content: "text",
  checks: [{ type: "contains", value: "x" }],
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.course.findFirst.mockResolvedValue(course);
  prisma.lesson.findFirst.mockResolvedValue(lesson);
  prisma.lesson.findMany.mockResolvedValue([{ slug: "intro", title: "Intro", sortOrder: 1 }]);
  prisma.lessonProgress.findMany.mockResolvedValue([{ lessonId: "l1", passedAt: new Date() }]);
  prisma.lessonProgress.findUnique.mockResolvedValue({ passed: true });
  checks.runChecks.mockResolvedValue({ passed: true, results: [{ ok: true }] });
  gamification.awardOnPass.mockResolvedValue({ xp: 10 });
  gamification.recordVisit.mockResolvedValue({ xp: 10 });
  gamification.getOrCreateProfile.mockResolvedValue({ xp: 10, level: 1 });
  llm.complete.mockResolvedValue({ text: "Подсказка" });
});

test("listCourses returns published courses", async () => {
  prisma.course.findMany.mockResolvedValue([course]);
  const r = res();
  await c.listCourses({}, r);
  expect(r.body.ok).toBe(true);
  expect(r.body.courses).toHaveLength(1);
});

test("coursePage renders 404 and a course", async () => {
  prisma.course.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.coursePage(req({}, { slug: "nope" }), r);
  expect(r.view).toBe("partials/404");

  prisma.course.findFirst.mockResolvedValueOnce(course);
  r = res();
  await c.coursePage(req({}, { slug: "web" }), r);
  expect(r.view).toBe("neobrain/learn-course");
});

test("lessonPage renders 404 and a lesson", async () => {
  prisma.course.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.lessonPage(req({}, { slug: "web", lessonSlug: "intro" }), r);
  expect(r.view).toBe("partials/404");

  prisma.course.findFirst.mockResolvedValueOnce(course);
  r = res();
  await c.lessonPage(req({}, { slug: "web", lessonSlug: "intro" }), r);
  expect(r.view).toBe("neobrain/learn-lesson");
  expect(r.data.passed).toBe(true);
});

test("lessonDetail and checkLesson return progress", async () => {
  let r = res();
  await c.lessonDetail(req({}, { courseSlug: "web", lessonSlug: "intro" }), r);
  expect(r.body.ok).toBe(true);

  r = res();
  await c.checkLesson(req({ courseSlug: "web", lessonSlug: "intro", files: [] }), r);
  expect(r.body.passed).toBe(true);
  expect(gamification.awardOnPass).toHaveBeenCalled();

  prisma.course.findFirst.mockResolvedValueOnce(null);
  r = res();
  await c.checkLesson(req({ courseSlug: "nope", lessonSlug: "x", files: [] }), r);
  expect(r.statusCode).toBe(404);
});

test("askMentor returns LLM text and falls back on failure", async () => {
  let r = res();
  await c.askMentor(req({ courseSlug: "web", lessonSlug: "intro", message: "help" }), r);
  expect(r.body.response).toBe("Подсказка");

  llm.complete.mockRejectedValueOnce(new Error("down"));
  r = res();
  await c.askMentor(req({ courseSlug: "web", lessonSlug: "intro", message: "help" }), r);
  expect(r.body.response).toContain("не могу ответить");
});

test("myProgress and myProfile expose gamification", async () => {
  let r = res();
  await c.myProgress(req(), r);
  expect(r.body.passedLessonIds).toEqual(["l1"]);

  r = res();
  await c.myProfile(req(), r);
  expect(r.body.profile.level).toBe(1);
});
