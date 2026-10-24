// =============================================================================
//  API: онбординг (status, celebrate-first-site).
// =============================================================================
const { express, prisma, requireAuth, ah } = require("./_shared");
const router = express.Router();

router.get("/onboarding/status", requireAuth, ah(async (req, res) => {
  const [count, firstLive, user] = await Promise.all([
    prisma.project.count({ where: { ownerId: req.user.id } }),
    prisma.project.findFirst({
      where: { ownerId: req.user.id, status: "live" },
      orderBy: { lastDeployedAt: "desc" },
      select: { id: true, name: true, slug: true, published: true, deployUrl: true },
    }),
    prisma.user.findUnique({ where: { id: req.user.id }, select: { firstSiteCelebrated: true } }),
  ]);
  const siteUrl = firstLive && firstLive.slug
    ? `https://${firstLive.slug}.neobrain.site/`
    : null;
  res.json({
    ok: true,
    projectCount: count,
    shouldCelebrate: count > 0 && !!firstLive && !user?.firstSiteCelebrated,
    site: firstLive ? { name: firstLive.name, url: siteUrl, deployUrl: firstLive.deployUrl } : null,
  });
}));

router.post("/onboarding/celebrate-first-site", requireAuth, ah(async (req, res) => {
  await prisma.user.update({
    where: { id: req.user.id },
    data: { firstSiteCelebrated: true },
  });
  res.json({ ok: true });
}));

module.exports = router;
