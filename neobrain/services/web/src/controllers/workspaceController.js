// =============================================================================
//  Workspace API: список, создание команды, участники, роли и ссылки-инвайты.
// =============================================================================
const { z } = require("zod");
const crypto = require("crypto");
const prisma = require("../db");
const audit = require("../utils/audit");
const access = require("../utils/workspaceAccess");

const createSchema = z.object({
  name: z.string().trim().min(2, "минимум 2 символа").max(80, "максимум 80"),
});

const addMemberSchema = z.object({
  email: z.string().trim().email("нужен email"),
  role: z.enum(["admin", "editor", "viewer"]).default("editor"),
});

const updateMemberSchema = z.object({
  role: z.enum(["admin", "editor", "viewer"]),
});

const inviteSchema = z.object({
  email: z.string().trim().email().optional().or(z.literal("")),
  role: z.enum(["admin", "editor", "viewer"]).default("editor"),
});

function inviteHash(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

async function requireManage(workspaceId, userId) {
  const role = await access.roleForWorkspace(workspaceId, userId);
  return access.atLeast(role, "admin") ? role : null;
}

async function list(req, res) {
  const workspaces = await access.listForUser(req.user.id);
  res.json({
    ok: true,
    workspaces: workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      type: w.type,
      role: w.role,
      ownerId: w.ownerId,
      memberCount: w._count?.members || 0,
      projectCount: w._count?.projects || 0,
    })),
  });
}

async function create(req, res) {
  const ws = await prisma.workspace.create({
    data: {
      name: req.body.name,
      type: "team",
      ownerId: req.user.id,
      members: { create: { userId: req.user.id, role: "owner" } },
    },
  });
  audit.recordAsync(req, {
    kind: "security",
    action: "workspace_created",
    actorType: "user",
    actorId: req.user.id,
    details: { workspaceId: ws.id },
  });
  res.status(201).json({ ok: true, workspace: { id: ws.id, name: ws.name, type: ws.type, role: "owner" } });
}

async function get(req, res) {
  const role = await access.roleForWorkspace(req.params.id, req.user.id);
  if (!role) return res.status(404).json({ error: "workspace не найден" });
  const ws = await prisma.workspace.findUnique({
    where: { id: req.params.id },
    include: {
      members: {
        include: { user: { select: { id: true, email: true, displayName: true } } },
        orderBy: { createdAt: "asc" },
      },
      _count: { select: { projects: true } },
    },
  });
  res.json({
    ok: true,
    workspace: {
      id: ws.id,
      name: ws.name,
      type: ws.type,
      role,
      ownerId: ws.ownerId,
      projectCount: ws._count.projects,
      members: ws.members.map((m) => ({
        userId: m.userId,
        role: m.role,
        email: m.user.email,
        displayName: m.user.displayName,
        createdAt: m.createdAt,
      })),
    },
  });
}

async function addMember(req, res) {
  const role = await requireManage(req.params.id, req.user.id);
  if (!role) return res.status(403).json({ error: "нет прав управлять участниками" });
  const user = await prisma.user.findFirst({
    where: { email: { equals: req.body.email, mode: "insensitive" } },
    select: { id: true, email: true, displayName: true },
  });
  if (!user) return res.status(404).json({ error: "пользователь с таким email не найден" });
  if (user.id === req.user.id) return res.status(400).json({ error: "вы уже участник" });

  if (role === "admin" && req.body.role === "admin") {
    return res.status(403).json({ error: "только владелец может назначать администраторов" });
  }
  const member = await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: req.params.id, userId: user.id } },
    create: { workspaceId: req.params.id, userId: user.id, role: req.body.role },
    update: { role: req.body.role },
  });
  audit.recordAsync(req, {
    kind: "security",
    action: "workspace_member_added",
    actorType: "user",
    actorId: req.user.id,
    details: { workspaceId: req.params.id, userId: user.id, role: member.role },
  });
  res.json({ ok: true, member: { userId: user.id, role: member.role, email: user.email, displayName: user.displayName } });
}

async function updateMember(req, res) {
  const role = await requireManage(req.params.id, req.user.id);
  if (!role) return res.status(403).json({ error: "нет прав" });
  const target = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: req.params.id, userId: req.params.userId } },
  });
  if (!target) return res.status(404).json({ error: "участник не найден" });
  if (target.role === "owner") return res.status(400).json({ error: "роль владельца не меняется" });
  if (role === "admin" && (target.role === "admin" || req.body.role === "admin")) {
    return res.status(403).json({ error: "администраторов меняет только владелец" });
  }
  const updated = await prisma.workspaceMember.update({
    where: { id: target.id },
    data: { role: req.body.role },
  });
  audit.recordAsync(req, {
    kind: "security",
    action: "workspace_member_role",
    actorType: "user",
    actorId: req.user.id,
    details: { workspaceId: req.params.id, userId: target.userId, role: updated.role },
  });
  res.json({ ok: true, member: { userId: updated.userId, role: updated.role } });
}

async function removeMember(req, res) {
  const role = await requireManage(req.params.id, req.user.id);
  if (!role) return res.status(403).json({ error: "нет прав" });
  const target = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: req.params.id, userId: req.params.userId } },
  });
  if (!target) return res.status(404).json({ error: "участник не найден" });
  if (target.role === "owner") return res.status(400).json({ error: "владельца удалить нельзя" });
  if (role === "admin" && target.role === "admin") {
    return res.status(403).json({ error: "администратора удаляет только владелец" });
  }
  await prisma.workspaceMember.delete({ where: { id: target.id } });
  audit.recordAsync(req, {
    kind: "security",
    action: "workspace_member_removed",
    actorType: "user",
    actorId: req.user.id,
    details: { workspaceId: req.params.id, userId: target.userId },
  });
  res.json({ ok: true });
}

async function createInvite(req, res) {
  const role = await requireManage(req.params.id, req.user.id);
  if (!role) return res.status(403).json({ error: "нет прав" });
  if (role === "admin" && req.body.role === "admin") {
    return res.status(403).json({ error: "только владелец может приглашать администраторов" });
  }
  const token = crypto.randomBytes(24).toString("hex");
  const email = String(req.body.email || "").trim().toLowerCase() || null;
  const invite = await prisma.workspaceInvite.create({
    data: {
      workspaceId: req.params.id,
      email,
      role: req.body.role,
      tokenHash: inviteHash(token),
      expiresAt: new Date(Date.now() + 7 * 86400000),
      createdById: req.user.id,
    },
  });
  audit.recordAsync(req, {
    kind: "security",
    action: "workspace_invite_created",
    actorType: "user",
    actorId: req.user.id,
    details: { workspaceId: req.params.id, inviteId: invite.id, role: invite.role },
  });
  res.status(201).json({
    ok: true,
    inviteId: invite.id,
    role: invite.role,
    expiresAt: invite.expiresAt,
    url: `/neobrain/workspace/join?token=${token}`,
  });
}

async function acceptInvite(req, res) {
  const token = String(req.body.token || "");
  if (!token) return res.status(400).json({ error: "нет токена" });
  const invite = await prisma.workspaceInvite.findUnique({
    where: { tokenHash: inviteHash(token) },
    include: { workspace: { select: { id: true, name: true, ownerId: true } } },
  });
  if (!invite || invite.usedAt || invite.expiresAt < new Date()) {
    return res.status(400).json({ error: "приглашение истекло или уже использовано" });
  }
  if (invite.email && String(req.user.email || "").toLowerCase() !== invite.email) {
    return res.status(403).json({ error: "приглашение выдано на другой email" });
  }
  if (invite.workspace.ownerId === req.user.id) {
    await prisma.workspaceInvite.update({ where: { id: invite.id }, data: { usedAt: new Date() } });
    return res.json({ ok: true, workspace: { id: invite.workspace.id, name: invite.workspace.name } });
  }
  await prisma.$transaction([
    prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: req.user.id } },
      create: { workspaceId: invite.workspaceId, userId: req.user.id, role: invite.role },
      update: {},
    }),
    prisma.workspaceInvite.update({ where: { id: invite.id }, data: { usedAt: new Date() } }),
  ]);
  audit.recordAsync(req, {
    kind: "security",
    action: "workspace_invite_accepted",
    actorType: "user",
    actorId: req.user.id,
    details: { workspaceId: invite.workspaceId, role: invite.role },
  });
  res.json({ ok: true, workspace: { id: invite.workspace.id, name: invite.workspace.name } });
}

module.exports = {
  createSchema, addMemberSchema, updateMemberSchema, inviteSchema,
  list, create, get, addMember, updateMember, removeMember, createInvite, acceptInvite,
};
