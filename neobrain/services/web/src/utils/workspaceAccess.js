// =============================================================================
//  Workspace access: personal/team, roles, project permissions.
//
//  Правила: owner > admin > editor > viewer.
//  - view:   все роли
//  - edit:   editor/admin/owner
//  - manage: admin/owner
//  - billing/agent: owner (биллинг команды — следующий этап)
// =============================================================================
const prisma = require("../db");

const ROLE_LEVEL = { viewer: 1, editor: 2, admin: 3, owner: 4 };

function atLeast(role, min) {
  return (ROLE_LEVEL[role] || 0) >= (ROLE_LEVEL[min] || 99);
}

async function ensurePersonalWorkspace(userId) {
  let ws = await prisma.workspace.findFirst({
    where: { ownerId: userId, type: "personal" },
  });
  if (ws) return ws;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { workspaceName: true } });
  ws = await prisma.workspace.create({
    data: {
      name: user?.workspaceName || "Моё пространство",
      type: "personal",
      ownerId: userId,
      members: { create: { userId, role: "owner" } },
    },
  });
  return ws;
}

async function listForUser(userId) {
  await ensurePersonalWorkspace(userId);
  const rows = await prisma.workspace.findMany({
    where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
    include: { _count: { select: { members: true, projects: true } } },
    orderBy: [{ type: "asc" }, { createdAt: "asc" }],
  });
  const out = [];
  for (const w of rows) {
    const role = w.ownerId === userId
      ? "owner"
      : (await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: w.id, userId } },
        select: { role: true },
      }))?.role;
    if (role) out.push({ ...w, role });
  }
  return out;
}

async function roleForWorkspace(workspaceId, userId) {
  const ws = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: { members: { where: { userId }, select: { role: true } } },
  });
  if (!ws) return null;
  if (ws.ownerId === userId) return "owner";
  return ws.members[0]?.role || null;
}

async function roleForProject(projectId, userId) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, ownerId: true, workspaceId: true, name: true },
  });
  if (!project) return null;
  if (!project.workspaceId) {
    return project.ownerId === userId ? { ...project, role: "owner" } : null;
  }
  const role = await roleForWorkspace(project.workspaceId, userId);
  return role ? { ...project, role } : null;
}

async function projectWhere(userId) {
  await ensurePersonalWorkspace(userId);
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId },
    select: { workspaceId: true },
  });
  const ids = memberships.map((m) => m.workspaceId);
  return {
    OR: [
      // Личные проекты и проекты, где пользователь — owner workspace.
      { ownerId: userId },
      ...(ids.length ? [{ workspaceId: { in: ids } }] : []),
    ],
  };
}

module.exports = {
  ROLE_LEVEL,
  atLeast,
  ensurePersonalWorkspace,
  listForUser,
  roleForWorkspace,
  roleForProject,
  projectWhere,
};
