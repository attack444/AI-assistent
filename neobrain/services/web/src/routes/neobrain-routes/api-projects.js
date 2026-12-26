// =============================================================================
//  API: проекты (CRUD, деплой, публикация, домен, память, ошибки)
//       + файлы проекта (IDE: дерево, чтение, сохранение).
// =============================================================================
const {
  express, prisma, projC, projFilesC, errorC,
  requireAuth, validate, rateLimit, ah,
} = require("./_shared");
const router = express.Router();
const { projectAccessParam } = require("../../middleware/projectAccess");
router.param("id", projectAccessParam);

// --- Проекты: список и создание ---
// =============================================================================
//  Хостинг и деплой сайтов УБРАНЫ из продукта (2026-10-31).
//  NeoBrain — это IDE с ИИ-агентом, SEO и обучением. Публикацию сайтов мы
//  больше не предоставляем: результат работы забирают через ZIP или GitHub.
//  Роуты оставлены, но отвечают 410 с понятным текстом, чтобы старые клиенты
//  не получали загадочный 404.
// =============================================================================
function goneDeploy(req, res) {
  return res.status(410).json({
    error: "Публикация сайтов больше не предоставляется",
    hint: "Заберите проект архивом (кнопка «Скачать ZIP») или через GitHub.",
  });
}
router.get("/projects", requireAuth, ah(projC.list));
router.post("/projects", requireAuth, rateLimit({ windowSec: 3600, max: 20 }), validate(projC.createSchema), ah(projC.create));
router.post("/projects/import-zip", requireAuth, rateLimit({ windowSec: 3600, max: 20 }), ah(projC.importZip));

// --- Деплой ---
router.post("/projects/:id/deploy", requireAuth, goneDeploy);
// ZIP-аплоад готового сайта — альтернатива git-репозиторию (см. запрос:
// "до этого была область для загрузки zip"). csrfCheck (см. api.use в главном)
// читает только заголовок X-CSRF-Token — с multipart/form-data это работает
// как обычно, фронтенд просто не должен трогать Content-Type сам (его ставит
// браузер с правильным boundary для FormData).
router.post("/projects/:id/deploy-zip", requireAuth, goneDeploy);
// Деплой "из коробки чата" — сайт собран прямо в папке проекта (worker,
// режим source:"local"): тот же пайплайн безопасности, без git-клона и ZIP.
router.post("/projects/:id/deploy-local", requireAuth, goneDeploy);

// --- Публикация (draft → published) ---
router.post("/projects/:id/publish", requireAuth, goneDeploy);
router.post("/projects/:id/unpublish", requireAuth, goneDeploy);

// --- Шеринг-ссылка: превью проекта для клиента без входа ---
router.post("/projects/:id/share-link", requireAuth, ah(projC.createShareLink));
router.delete("/projects/:id/share-link", requireAuth, ah(projC.revokeShareLink));

// --- Генерация целого сайта по описанию — ВЫВЕДЕНА ИЗ ПРОДУКТА (2026-11-06) ---
// Основной путь — ИИ-агент в IDE: проект + задача агенту, который правит
// файлы с diff. Старым вызовам отвечаем 410 с понятным текстом.
function goneGenerate(req, res) {
  return res.status(410).json({
    error: "Генерация сайта по описанию больше не предоставляется",
    hint: "Создайте проект и опишите задачу ИИ-агенту в IDE (/neobrain/ide) — он внесёт правки с diff, результат заберёте ZIP или Git bundle.",
  });
}
router.post(
  "/projects/:id/generate",
  requireAuth,
  rateLimit({ windowSec: 60, max: 10 }),
  goneGenerate
);

// --- Статус и метрики проекта ---
// Экспорт работы клиента: скачать проект ZIP-архивом (хостинг убираем,
// поэтому это основной способ забрать результат).
router.get("/projects/:id/export", requireAuth, ah(projC.exportZip));
router.get("/projects/:id/export-git", requireAuth, ah(projC.exportGit));
router.get("/projects/:id/analytics", requireAuth, ah(require("../../controllers/projectAnalyticsController").stats));
router.get("/projects/:id/status", requireAuth, ah(projC.status));
router.get("/projects/:id/metrics", requireAuth, ah(projC.getMetrics));
router.get("/projects/:id/visits", requireAuth, ah(projC.getVisits));
router.get("/projects/:id/deploys", requireAuth, ah(projC.getDeploys));

// --- Домен / память / ошибки / удаление / rollback ---
// Удаление проекта: запись БД + папка SITES_ROOT/<id>, а Sandbox-контейнер
// site-<id> снимает worker (задача action:"delete").
router.post("/projects/:id/rollback", requireAuth, ah(projC.rollback));
router.get("/projects/:id/versions", requireAuth, ah(projC.versions));
// Фаза 2.2: diff последней задачи агента и «Отклонить» (revert).
router.get("/projects/:id/diff", requireAuth, ah(projC.diffProject));
router.post("/projects/:id/revert", requireAuth, ah(projC.revertProject));
router.post("/projects/:id/visual-check", requireAuth, ah(projC.visualCheck));
router.get("/projects/:id/visual/:kind", requireAuth, ah(projC.visualImage));
router.post("/projects/:id/versions/:hash/restore", requireAuth, ah(projC.restoreVersion));
router.get("/projects/:id/domain", requireAuth, ah(projC.getDomain));
router.get("/projects/:id/domain-status", requireAuth, ah(projC.domainStatus));
router.post("/projects/:id/domain/reissue-ssl", requireAuth, ah(projC.reissueSsl));

// Тестовая копия
router.get("/projects/:id/staging", requireAuth, ah(projC.stagingStatus));
router.post("/projects/:id/staging", requireAuth, ah(projC.stagingCreate));
router.post("/projects/:id/staging/promote", requireAuth, ah(projC.stagingPromote));
router.post("/projects/:id/care/apply-safe", requireAuth, ah(projC.applySafeFixes));

// Бэкапы сайта
router.get("/projects/:id/care", requireAuth, ah(async (req, res) => {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, name: true, slug: true, domain: true, published: true, status: true, ownerId: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const { careReport, latestReport, aiPlan, latestAi } = require("../../siteCare");
  const report = req.query.latest === "1" ? await latestReport(project.id) : await careReport(project);
  const ai = req.query.latest === "1" ? await latestAi(project.id) : (req.query.ai === "1" && report ? await aiPlan(project, report) : null);
  res.json({ ok: true, report, ai });
}));
router.get("/projects/:id/usage", requireAuth, ah(projC.usage));
router.get("/projects/:id/backups", requireAuth, ah(projC.backupList));
router.post("/projects/:id/backups", requireAuth, ah(projC.backupCreate));
router.post("/projects/:id/backups/:name/restore", requireAuth, ah(projC.backupRestore));
router.post("/projects/:id/domain", requireAuth, ah(projC.setDomain));
router.get("/projects/:id/memory", requireAuth, ah(projC.listMemory));
router.delete("/projects/:id/memory/:memId", requireAuth, ah(projC.deleteMemory));
router.get("/projects/:id/errors", requireAuth, ah(errorC.listErrors));
router.delete("/projects/:id", requireAuth, ah(projC.remove));

// --- Файлы проекта (IDE: дерево, чтение, сохранение) ---
router.get("/projects/:id/files", requireAuth, ah(projFilesC.listFiles));
router.get("/projects/:id/file", requireAuth, ah(projFilesC.readFile));
router.put("/projects/:id/file", requireAuth, validate(projFilesC.writeSchema), ah(projFilesC.writeFile));




// Загрузка изображений для проектов
const projectUploadC = require("../../controllers/projectUploadController");
router.post("/projects/:id/upload-image", requireAuth, projectUploadC.uploadMiddleware, ah(projectUploadC.handleUpload));

module.exports = router;
