// Резолвит /s/:slug/* — грузит Project, кладёт в res.locals.
// Без миграции: slug из URL, fallback не нужен.
const prisma = require("../db");

async function resolveSite(req, res, next) {
  try {
    const slug = req.params.slug;
    if (!slug) return next();
    const project = await prisma.project.findUnique({ where: { slug } });
    if (!project || !req.user || project.ownerId !== req.user.id) {
      return res.status(404).send("Сайт не найден");
    }
    const sites = await prisma.project.findMany({
      where: { ownerId: req.user.id },
      select: { id: true, name: true, slug: true, published: true },
      orderBy: { createdAt: "desc" },
    });
    res.locals.activeSite = project;
    res.locals.sites = sites;
    res.locals.site = "neobrain";
    res.locals._site = "neobrain";
    next();
  } catch (e) { next(e); }
}

module.exports = { resolveSite };
