const prisma = require("../db");

// Приём ошибок от сгенерированных сайтов (публичный эндпоинт).
async function reportError(req, res) {
  try {
    const { projectId } = req.params;
    const { message, stack, url, userAgent } = req.body;
    
    if (!message) return res.status(400).json({ error: "no message" });

    // Проверяем, что проект существует
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) return res.status(404).json({ error: "project not found" });

    await prisma.projectError.create({
      data: {
        projectId,
        message: String(message).slice(0, 2000),
        stack: stack ? String(stack).slice(0, 5000) : null,
        url: url ? String(url).slice(0, 500) : null,
        userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
      }
    });
    
    res.json({ ok: true });
  } catch (err) {
    console.error("[error-track] error:", err);
    res.status(500).json({ error: "internal" });
  }
}

// Список ошибок для владельца проекта (приватный).
async function listErrors(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true }
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const errors = await prisma.projectError.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  res.json({ errors });
}

module.exports = { reportError, listErrors };
