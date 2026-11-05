// API workspace: приглашение участника, общий проект, роли editor/viewer.
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-secret-32-characters-minimum-len";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public";
process.env.REDIS_URL = process.env.TEST_REDIS_URL || "redis://127.0.0.1:6379/15";
process.env.LLM_GATEWAY_URL = "http://gateway.mock";

const request = require("supertest");
const AdmZip = require("adm-zip");
const prisma = require("../src/db");
const redis = require("../src/redis");
const app = require("../src/app");

const stamp = Date.now();
const made = [];

async function csrf(agent) {
  const res = await agent.get("/neobrain/login");
  const c = (res.headers["set-cookie"] || []).find((x) => x.startsWith("csrf="));
  return c ? c.split(";")[0].split("=")[1] : "";
}

async function register(email) {
  const agent = request.agent(app);
  const token = await csrf(agent);
  const res = await agent.post("/api/auth/register").set("X-CSRF-Token", token).send({
    email, password: "password123", displayName: email.split("@")[0], consent: true,
  });
  expect(res.status).toBe(200);
  made.push((await prisma.user.findUnique({ where: { email } })).id);
  return { agent, token };
}

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
  await redis.quit();
});

test("owner добавляет editor/viewer, проект виден по ролям", async () => {
  const owner = await register(`ws-owner-${stamp}@test.local`);
  const editor = await register(`ws-editor-${stamp}@test.local`);
  const viewer = await register(`ws-viewer-${stamp}@test.local`);
  const invitee = await register(`ws-invitee-${stamp}@test.local`);

  const ws = await owner.agent.post("/api/workspaces").set("X-CSRF-Token", owner.token)
    .send({ name: "Команда" });
  expect(ws.status).toBe(201);
  const wsId = ws.body.workspace.id;

  const addE = await owner.agent.post(`/api/workspaces/${wsId}/members`).set("X-CSRF-Token", owner.token)
    .send({ email: `ws-editor-${stamp}@test.local`, role: "editor" });
  expect(addE.status).toBe(200);
  const addV = await owner.agent.post(`/api/workspaces/${wsId}/members`).set("X-CSRF-Token", owner.token)
    .send({ email: `ws-viewer-${stamp}@test.local`, role: "viewer" });
  expect(addV.status).toBe(200);

  const created = await owner.agent.post("/api/projects").set("X-CSRF-Token", owner.token)
    .send({ name: "Shared Project", workspaceId: wsId });
  expect(created.status).toBe(200);
  const projectId = created.body.project.id;

  const personal = await owner.agent.post("/api/projects").set("X-CSRF-Token", owner.token)
    .send({ name: "Personal Project" });
  expect(personal.status).toBe(200);
  const personalList = await owner.agent.get("/api/projects");
  expect(personalList.body.projects.some((p) => p.id === personal.body.project.id)).toBe(true);

  const zip = new AdmZip();
  zip.addFile("index.html", Buffer.from("<h1>imported</h1>"));
  const imported = await editor.agent.post("/api/projects/import-zip").set("X-CSRF-Token", editor.token)
    .field("workspaceId", wsId)
    .attach("file", zip.toBuffer(), "import.zip");
  expect(imported.status).toBe(201);
  expect(imported.body.project.workspaceId).toBe(wsId);
  const importedFile = await editor.agent.get(`/api/projects/${imported.body.project.id}/file?path=index.html`);
  expect(importedFile.status).toBe(200);
  expect(importedFile.body.content).toContain("imported");
  const bundle = await editor.agent.get(`/api/projects/${imported.body.project.id}/export-git`);
  expect(bundle.status).toBe(200);
  expect(bundle.headers["content-type"]).toMatch(/octet-stream|bundle/);

  const badZip = new AdmZip();
  badZip.addFile(".git/config", Buffer.from("[core]\n\tfsmonitor = calc.exe\n"));
  const badImport = await editor.agent.post("/api/projects/import-zip").set("X-CSRF-Token", editor.token)
    .field("workspaceId", wsId)
    .attach("file", badZip.toBuffer(), "bad.zip");
  expect(badImport.status).toBe(400);
  expect(badImport.body.error).toMatch(/\.git/i);

  const listE = await editor.agent.get("/api/projects");
  expect(listE.status).toBe(200);
  expect(listE.body.projects.some((p) => p.id === projectId)).toBe(true);

  const writeE = await editor.agent.put(`/api/projects/${projectId}/file`).set("X-CSRF-Token", editor.token)
    .send({ path: "shared.txt", content: "hello" });
  expect(writeE.status).toBe(200);

  const ownerId = (await prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true } })).ownerId;
  const taskE = await editor.agent.post("/api/agent/tasks").set("X-CSRF-Token", editor.token)
    .send({ instruction: "team task", project_context: projectId });
  expect(taskE.status).toBe(201);
  expect(taskE.body.task.billingUserId).toBe(ownerId);
  const taskV = await viewer.agent.post("/api/agent/tasks").set("X-CSRF-Token", viewer.token)
    .send({ instruction: "viewer task", project_context: projectId });
  expect(taskV.status).toBe(403);

  const readV = await viewer.agent.get(`/api/projects/${projectId}/file?path=shared.txt`);
  expect(readV.status).toBe(200);
  expect(readV.body.content).toBe("hello");
  const writeV = await viewer.agent.put(`/api/projects/${projectId}/file`).set("X-CSRF-Token", viewer.token)
    .send({ path: "shared.txt", content: "hack" });
  expect(writeV.status).toBe(403);

  const listV = await viewer.agent.get("/api/projects");
  expect(listV.body.projects.some((p) => p.id === projectId)).toBe(true);

  const exportE = await editor.agent.get(`/api/projects/${projectId}/export`);
  expect(exportE.status).toBe(200);
  const deleteE = await editor.agent.delete(`/api/projects/${projectId}`);
  expect(deleteE.status).toBe(403);

  const invite = await owner.agent.post(`/api/workspaces/${wsId}/invites`).set("X-CSRF-Token", owner.token)
    .send({ role: "editor" });
  expect(invite.status).toBe(201);
  const token = new URL(invite.body.url, "https://neobrain.site").searchParams.get("token");
  const accept = await invitee.agent.post("/api/workspaces/invites/accept").set("X-CSRF-Token", invitee.token)
    .send({ token });
  expect(accept.status).toBe(200);
  const listI = await invitee.agent.get("/api/projects");
  expect(listI.body.projects.some((p) => p.id === projectId)).toBe(true);
  const acceptAgain = await invitee.agent.post("/api/workspaces/invites/accept").set("X-CSRF-Token", invitee.token)
    .send({ token });
  expect(acceptAgain.status).toBe(400);
});
