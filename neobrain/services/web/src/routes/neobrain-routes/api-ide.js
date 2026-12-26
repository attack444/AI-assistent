// =============================================================================
//  API нового IDE: файловое дерево, чтение/запись файла и URL превью.
//  Логика не дублируется — используются те же проверки владельца и safeJoin,
//  что и в projectFilesController; старые /api/projects/:id/file оставлены
//  только для обратной совместимости внешних клиентов.
// =============================================================================
const { express, prisma, projFilesC, requireAuth, validate, ah } = require("./_shared");
const router = express.Router();
const { projectAccessParam } = require("../../middleware/projectAccess");
router.param("id", projectAccessParam);

router.get("/ide/projects/:id/tree", requireAuth, ah(projFilesC.listFiles));
router.get("/ide/projects/:id/file", requireAuth, ah(projFilesC.readFile));
router.put("/ide/projects/:id/file", requireAuth, validate(projFilesC.writeSchema), ah(projFilesC.writeFile));
router.post("/ide/projects/:id/file/rename", requireAuth, validate(projFilesC.renameSchema), ah(projFilesC.renameFile));
router.delete("/ide/projects/:id/file", requireAuth, ah(projFilesC.deleteFile));
router.get("/ide/projects/:id/search", requireAuth, ah(projFilesC.searchFiles));

// Превью всегда локальное: даже опубликованный проект в редакторе должен
// показывать текущие файлы из SITES_ROOT, а не старую версию на поддомене.
// ?preview=1 включает серверную чистку и тему; X-Frame-Options для /p/
// ограничен SAMEORIGIN, чтобы iframe IDE не блокировался.
router.get("/ide/projects/:id/preview", requireAuth, ah(async (req, res) => {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, slug: true, published: true, deployUrl: true, status: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const theme = req.query.theme === "light" ? "light" : "dark";
  const url = `/p/${encodeURIComponent(project.id)}/?preview=1&theme=${theme}`;
  res.json({ ok: true, url, published: !!project.published, status: project.status || null, projectId: project.id });
}));

module.exports = router;
