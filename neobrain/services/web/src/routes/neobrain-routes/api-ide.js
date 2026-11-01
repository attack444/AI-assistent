// =============================================================================
//  API нового IDE: файловое дерево, чтение/запись файла и URL превью.
//  Логика не дублируется — используются те же проверки владельца и safeJoin,
//  что и в projectFilesController; старые /api/projects/:id/file оставлены
//  только для обратной совместимости внешних клиентов.
// =============================================================================
const { express, prisma, projFilesC, requireAuth, validate, ah } = require("./_shared");
const router = express.Router();

router.get("/ide/projects/:id/tree", requireAuth, ah(projFilesC.listFiles));
router.get("/ide/projects/:id/file", requireAuth, ah(projFilesC.readFile));
router.put("/ide/projects/:id/file", requireAuth, validate(projFilesC.writeSchema), ah(projFilesC.writeFile));

// Превью: для статического проекта — /p/<id>/, для опубликованного — поддомен.
// Генерацию HTML/ассетов делает существующий deployProxy/worker; IDE только
// получает корректный URL для iframe.
router.get("/ide/projects/:id/preview", requireAuth, ah(async (req, res) => {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.user.id },
    select: { id: true, slug: true, published: true, deployUrl: true, status: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  let url = project.deployUrl || `/p/${project.id}/`;
  if (project.published && project.slug) url = `https://${project.slug}.neobrain.site/`;
  res.json({ ok: true, url, published: !!project.published, status: project.status || null, projectId: project.id });
}));

module.exports = router;
