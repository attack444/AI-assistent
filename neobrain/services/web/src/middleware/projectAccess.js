// Единая проверка доступа к проекту для маршрутов /projects/:id и /ide/projects/:id.
// Кладёт req.projectAccess (роль) и req.projectOwnerId (владелец проекта),
// чтобы контроллеры не проверяли ownerId == req.user.id вручную.
const access = require("../utils/workspaceAccess");

async function projectAccessParam(req, res, next, id) {
  if (!req.user) return res.status(401).json({ error: "нужен вход" });
  const project = await access.roleForProject(id, req.user.id).catch(() => null);
  if (!project) return res.status(404).json({ error: "проект не найден" });

  req.projectAccess = project;
  req.projectOwnerId = project.ownerId;

  const write = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  if (write && !access.atLeast(project.role, "editor")) {
    return res.status(403).json({ error: "нет прав на изменение проекта" });
  }
  // Удаление проекта и смена домена — только owner/admin. Память и бэкапы
  // внутри проекта editor может удалять/восстанавливать.
  const cleanPath = req.path.replace(/\/+$/, "");
  const projectDelete = req.method === "DELETE" && cleanPath.endsWith("/" + id);
  const adminOnly = projectDelete || /\/domain(\/|$)/.test(req.path);
  if (adminOnly && !access.atLeast(project.role, "admin")) {
    return res.status(403).json({ error: "нужны права администратора workspace" });
  }
  next();
}

module.exports = { projectAccessParam };
