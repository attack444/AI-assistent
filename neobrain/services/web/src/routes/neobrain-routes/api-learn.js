// =============================================================================
//  API: Learn (курсы, проверка, ИИ-наставник, прогресс, профиль).
// =============================================================================
const { express, learnC, requireAuth, validate, rateLimit, ah } = require("./_shared");
const router = express.Router();

// Публичный каталог + практика.
router.get("/learn/courses", ah(learnC.listCourses));
router.get("/learn/courses/:courseSlug/lessons/:lessonSlug", ah(learnC.lessonDetail));
router.post(
  "/learn/check",
  rateLimit({ windowSec: 60, max: 40 }),
  validate(learnC.checkSchema),
  ah(learnC.checkLesson)
);
router.post(
  "/learn/mentor",
  rateLimit({ windowSec: 3600, max: 40 }),
  validate(learnC.mentorSchema),
  ah(learnC.askMentor)
);

// Прогресс и профиль (только авторизованный).
router.get("/learn/progress", requireAuth, ah(learnC.myProgress));
router.get("/learn/profile", requireAuth, ah(learnC.myProfile));

module.exports = router;
