// Workspace access: personal/team, роли и область проектов.
process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public";

const prisma = require("../src/db");
const access = require("../src/utils/workspaceAccess");

const stamp = Date.now();
const ids = [];

async function user(name) {
  const u = await prisma.user.create({
    data: {
      email: `ws-${name}-${stamp}@test.local`,
      passwordHash: "x",
      displayName: name,
      role: "client",
    },
  });
  ids.push(u.id);
  return u;
}

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

test("personal workspace создаётся лениво и содержит owner", async () => {
  const a = await user("a");
  const ws = await access.ensurePersonalWorkspace(a.id);
  expect(ws.type).toBe("personal");
  expect(await access.roleForWorkspace(ws.id, a.id)).toBe("owner");
  const list = await access.listForUser(a.id);
  expect(list.some((w) => w.id === ws.id && w.role === "owner")).toBe(true);
});

test("команда: owner/admin/editor/viewer и общий проект", async () => {
  const owner = await user("owner");
  const editor = await user("editor");
  const viewer = await user("viewer");
  const team = await prisma.workspace.create({
    data: {
      name: "Team",
      type: "team",
      ownerId: owner.id,
      members: { create: [{ userId: owner.id, role: "owner" }] },
    },
  });
  await prisma.workspaceMember.create({ data: { workspaceId: team.id, userId: editor.id, role: "editor" } });
  await prisma.workspaceMember.create({ data: { workspaceId: team.id, userId: viewer.id, role: "viewer" } });

  expect(await access.roleForWorkspace(team.id, owner.id)).toBe("owner");
  expect(await access.roleForWorkspace(team.id, editor.id)).toBe("editor");
  expect(await access.roleForWorkspace(team.id, viewer.id)).toBe("viewer");
  expect(access.atLeast("viewer", "editor")).toBe(false);
  expect(access.atLeast("editor", "viewer")).toBe(true);

  const project = await prisma.project.create({
    data: { ownerId: owner.id, workspaceId: team.id, name: "Shared" },
  });
  const asEditor = await access.roleForProject(project.id, editor.id);
  expect(asEditor.role).toBe("editor");
  const asViewer = await access.roleForProject(project.id, viewer.id);
  expect(asViewer.role).toBe("viewer");
  const asStranger = await access.roleForProject(project.id, (await user("stranger")).id);
  expect(asStranger).toBeNull();

  const where = await access.projectWhere(editor.id);
  const visible = await prisma.project.findMany({ where });
  expect(visible.some((p) => p.id === project.id)).toBe(true);
});
