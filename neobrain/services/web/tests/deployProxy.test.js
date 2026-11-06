const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const express = require("express");
const request = require("supertest");

const PROJECT_ID = "demo-project";

describe("deployProxy /p/:id static", () => {
  let root;
  let app;
  let prisma;

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "nb-deploy-proxy-"));
    const dir = path.join(root, PROJECT_ID);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "index.html"), "<h1>demo</h1>");
    await fs.writeFile(path.join(dir, "og-cover.jpg"), "image");

    process.env.SITES_ROOT = root;
    jest.resetModules();
    jest.doMock("../src/db", () => ({
      project: { findUnique: jest.fn() },
    }));
    prisma = require("../src/db");
    prisma.project.findUnique.mockResolvedValue({
      type: "static",
      published: true,
      ownerId: "owner-1",
    });

    app = express();
    app.use("/p", require("../src/deployProxy"));
  });

  afterAll(async () => {
    delete process.env.SITES_ROOT;
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  });

  test("serves index.html and assets through /p/:id/", async () => {
    await request(app).get(`/p/${PROJECT_ID}/`).expect(200).expect("<h1>demo</h1>");
    await request(app).get(`/p/${PROJECT_ID}/og-cover.jpg`).expect(200);
  });

  test("404 for unknown project", async () => {
    prisma.project.findUnique.mockResolvedValueOnce(null);
    await request(app).get("/p/unknown/").expect(404);
  });
});
