jest.mock("../src/db", () => ({
  workspace: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
  workspaceMember: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn(), upsert: jest.fn() },
  user: { findFirst: jest.fn(), findUnique: jest.fn() },
  workspaceInvite: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
}));
jest.mock("../src/utils/audit", () => ({ recordAsync: jest.fn() }));
jest.mock("../src/utils/workspaceAccess", () => ({
  roleForWorkspace: jest.fn(),
  atLeast: jest.fn((role, need) => role === "owner" || role === "admin" || need === "viewer"),
  listForUser: jest.fn(),
}));

const prisma = require("../src/db");
const access = require("../src/utils/workspaceAccess");
const c = require("../src/controllers/workspaceController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}) => ({ body, params, user: { id: "u1" } });

beforeEach(() => {
  jest.clearAllMocks();
  access.roleForWorkspace.mockResolvedValue("owner");
  access.listForUser.mockResolvedValue([{ id: "w1", name: "Team", type: "team", role: "owner", ownerId: "u1", _count: { members: 2, projects: 1 } }]);
  prisma.workspace.create.mockResolvedValue({ id: "w1", name: "Team", type: "team", ownerId: "u1" });
  prisma.workspace.findUnique.mockResolvedValue({
    id: "w1", name: "Team", type: "team", ownerId: "u1",
    members: [{ userId: "u1", role: "owner", createdAt: new Date(), user: { id: "u1", email: "a@b.ru", displayName: "A" } }],
    _count: { projects: 1 },
  });
  prisma.workspaceMember.update.mockResolvedValue({ id: "m2", userId: "u2", role: "viewer" });
});

test("list maps member/project counts", async () => {
  const r = res();
  await c.list(req(), r);
  expect(r.body.workspaces[0]).toMatchObject({ id: "w1", memberCount: 2, projectCount: 1 });
});

test("create writes a team workspace with owner membership", async () => {
  const r = res();
  await c.create(req({ name: "Team" }), r);
  expect(r.statusCode).toBe(201);
  expect(prisma.workspace.create.mock.calls[0][0].data.members.create.role).toBe("owner");
});

test("get returns 404 without access and maps members with access", async () => {
  access.roleForWorkspace.mockResolvedValueOnce(null);
  let r = res();
  await c.get(req({}, { id: "w1" }), r);
  expect(r.statusCode).toBe(404);

  r = res();
  await c.get(req({}, { id: "w1" }), r);
  expect(r.body.workspace.role).toBe("owner");
  expect(r.body.workspace.members[0].email).toBe("a@b.ru");
});

test("addMember requires manage rights and validates input", async () => {
  access.roleForWorkspace.mockResolvedValueOnce("viewer");
  let r = res();
  await c.addMember(req({ email: "x@y.ru" }, { id: "w1" }), r);
  expect(r.statusCode).toBe(403);

  access.roleForWorkspace.mockResolvedValueOnce("owner");
  prisma.user.findFirst.mockResolvedValue({ id: "u2", email: "x@y.ru", displayName: "X" });
  prisma.workspaceMember.upsert.mockResolvedValue({ role: "editor" });
  r = res();
  await c.addMember(req({ email: "x@y.ru", role: "editor" }, { id: "w1" }), r);
  expect(prisma.workspaceMember.upsert).toHaveBeenCalled();
  expect(r.body.ok).toBe(true);
});

test("updateMember and removeMember guard the owner", async () => {
  prisma.workspaceMember.findUnique.mockResolvedValue({ id: "m2", userId: "u2", role: "editor" });
  let r = res();
  await c.updateMember(req({ role: "viewer" }, { id: "w1", userId: "u2" }), r);
  expect(prisma.workspaceMember.update).toHaveBeenCalled();

  prisma.workspaceMember.findUnique.mockResolvedValueOnce({ id: "m1", userId: "u1", role: "owner" });
  r = res();
  await c.removeMember(req({}, { id: "w1", userId: "u1" }), r);
  expect(r.statusCode).toBe(400);
});

test("createInvite creates a hashed invite and accepts it", async () => {
  prisma.workspaceInvite.create.mockResolvedValue({ id: "i1", role: "viewer", expiresAt: new Date(Date.now() + 86400000) });
  let r = res();
  await c.createInvite(req({ email: "x@y.ru", role: "viewer" }, { id: "w1" }), r);
  expect(r.body.ok).toBe(true);
  expect(r.body.url).toContain("/neobrain/workspace/join?token=");

  prisma.workspaceInvite.findUnique.mockResolvedValue({
    id: "i1", workspaceId: "w1", email: null, role: "viewer",
    acceptedAt: null, usedAt: null, expiresAt: new Date(Date.now() + 86400000),
    workspace: { id: "w1", name: "Team", ownerId: "u1" },
  });
  prisma.user.findUnique.mockResolvedValue({ id: "u2", email: "x@y.ru" });
  prisma.$transaction = jest.fn(async (ops) => Promise.all(ops));
  prisma.workspaceMember.upsert.mockResolvedValue({});
  r = res();
  await c.acceptInvite(req({ token: "raw-token" }, {}), r);
  expect(r.body.ok).toBe(true);
});
